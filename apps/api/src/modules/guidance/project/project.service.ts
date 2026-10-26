import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import type {
  AssignGuidanceProjectInput,
  GrantGuidanceProjectCycleInput,
  RecordGuidanceDefenseInput,
  ReviewGuidanceProjectInput,
  SubmitGuidanceProjectInput,
} from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { buildSubmitBlock, canEditBrief, designSubmitBlock, usesCycle, type ProjectStage } from './project-rules';
import { GUIDANCE_PROJECT_REPOSITORY, type GuidanceProjectRepository, type Notices, type ProjectContext } from './project.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('غير موجود'),
  NOT_ACTIVE: () => new ConflictException('الاشتراك غير نشط — المشروع النهائي يُعمل عليه وخطة الطالب معتمدة'),
  EXPIRED: () => new ConflictException('انتهت مدة اشتراكك — مشروعك وتسليماتك محفوظة'),
  BAD_RUBRIC: () => new BadRequestException('الـRubric ليس من إصدار مسار الطالب'),
  LOCKED: () => new ConflictException('سلّم الطالب على هذا الوصف — لا يُعدَّل بعد أول تسليم'),
  NO_PROJECT: () => new ConflictException('لم يُسنَد مشروعك النهائي بعد'),
  NOT_OPEN: () => new ConflictException('هذه الخطوة غير متاحة في حالة مشروعك الحالية'),
  PENDING_REVIEW: () => new ConflictException('تسليمك السابق ينتظر مراجعة المرشد'),
  PASSED: () => new ConflictException('قُبل تنفيذ هذا المشروع بالفعل'),
  APPEAL_OPEN: () => new ConflictException('اعتراضك على المراجعة الأخيرة قيد البتّ — انتظر نتيجته قبل تسليم جديد'),
  BAD_EVIDENCE: () => new UnprocessableEntityException('نوع الدليل غير مقبول في هذا المشروع'),
  BAD_FILE: () => new UnprocessableEntityException('الدليل غير صالح: أعد رفع الملف أو اختر نتيجة لاب ناجحة راجعها مرشدك في الاشتراك نفسه'),
  NO_CYCLES: () => new ConflictException('استُنفدت دورات إعادة التسليم في باقتك — تواصل مع مرشدك'),
  NOT_REVIEWABLE: () => new ConflictException('هذا التسليم لا ينتظر مراجعة'),
  NOT_DEFENSE: () => new ConflictException('يُسجَّل الدفاع بعد قبول تنفيذ المشروع'),
  BAD_SESSION: () => new UnprocessableEntityException('اختر جلسة مكتملة مع الطالب بعد تسليمه المشروع'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

/**
 * المشروع النهائي والدفاع (§20، ملحق ب). المرشد المعيَّن يسند المشروع ويراجعه، والطالب
 * يسلّم — وإعادة التسليم بعد الأول من رصيد باقته. الأدمن يقرأ ويمنح دورة إضافية بسبب.
 */
@Injectable()
export class GuidanceProjectService {
  private readonly logger = new Logger(GuidanceProjectService.name);

  constructor(
    @Inject(GUIDANCE_PROJECT_REPOSITORY) private readonly repo: GuidanceProjectRepository,
    private readonly notifications: NotificationsService,
  ) {}

  private async broadcast(notices: Notices) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  private actions(ctx: ProjectContext) {
    const project = ctx.project;
    const live = ctx.enrollmentStatus === 'ACTIVE' && !(ctx.endsAt && ctx.endsAt <= new Date());
    if (!project) return { live, canSubmitDesign: false, canSubmitBuild: false, nextUsesCycle: false, noCycles: false, appealOpen: false, canAppeal: false };
    const builds = project.submissions.filter((s) => s.kind === 'PROJECT');
    const latestBuild = builds[0];
    const appealOpen = project.submissions.some((s) => s.review?.appeal?.status === 'OPEN');
    const nextUsesCycle = usesCycle(builds.length + 1);
    const noCycles = nextUsesCycle && (ctx.cycles?.available ?? 0) < 1;
    return {
      live,
      canSubmitDesign: live && designSubmitBlock(project) === null,
      canSubmitBuild: live && !appealOpen && !noCycles && buildSubmitBlock(project) === null,
      nextUsesCycle,
      noCycles: noCycles && project.status === 'CHANGES_REQUESTED',
      appealOpen,
      canAppeal:
        project.status === 'CHANGES_REQUESTED' && latestBuild?.review?.decision === 'CHANGES_REQUESTED' && latestBuild.review.appeal === null,
    };
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async studentProject(userId: string, enrollmentId: string) {
    const ctx = await this.repo.context(enrollmentId);
    if (!ctx || ctx.userId !== userId) throw new NotFoundException('الاشتراك غير موجود');
    return {
      enrollmentId: ctx.enrollmentId,
      trackTitle: ctx.trackTitle,
      enrollmentStatus: ctx.enrollmentStatus,
      hasMentor: Boolean(ctx.mentorUserId),
      cycles: ctx.cycles,
      // ملاحظات الفريق الداخلية لا تغادر الخادم إلى الطالب.
      project: ctx.project
        ? {
            ...ctx.project,
            submissions: ctx.project.submissions.map((s) => ({ ...s, review: s.review ? { ...s.review, internalNotes: undefined } : null })),
          }
        : null,
      actions: this.actions(ctx),
    };
  }

  async submit(userId: string, enrollmentId: string, stage: ProjectStage, input: SubmitGuidanceProjectInput) {
    const result = await this.repo.submit({ userId, enrollmentId, stage, ...input, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { submissionId: result.submissionId, usedCycle: result.usedCycle };
  }

  // ─────────────────────────────── المرشد ───────────────────────────────

  async mentorProject(user: AuthUser, enrollmentId: string) {
    const ctx = await this.repo.context(enrollmentId);
    const allowed = ctx && (user.role === ROLES.ADMIN || ctx.mentorUserId === user.id);
    if (!ctx || !allowed) throw new NotFoundException('الاشتراك غير موجود');
    const { userId: _userId, mentorUserId: _mentorUserId, ...view } = ctx;
    return {
      ...view,
      canAssign: ctx.enrollmentStatus === 'ACTIVE' && (!ctx.project || canEditBrief(ctx.project.status, ctx.project.submissions.length)),
    };
  }

  async assign(mentorUserId: string, enrollmentId: string, project: AssignGuidanceProjectInput) {
    const result = await this.repo.assign({ mentorUserId, enrollmentId, project });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { projectId: result.projectId, created: result.created };
  }

  async review(mentorUserId: string, submissionId: string, review: ReviewGuidanceProjectInput) {
    const result = await this.repo.review({ mentorUserId, submissionId, review, now: new Date() });
    if (!result.ok) {
      if (result.reason === 'BAD_SCORES') throw new BadRequestException(result.error);
      if (result.reason === 'CANNOT_PASS') throw new UnprocessableEntityException(result.error);
      return refuse(result.reason);
    }
    await this.broadcast(result.notices);
    return { status: result.status };
  }

  async defense(mentorUserId: string, projectId: string, defense: RecordGuidanceDefenseInput) {
    const result = await this.repo.defense({ mentorUserId, projectId, defense, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { passed: result.passed };
  }

  // ─────────────────────────────── الأدمن ───────────────────────────────

  async grantCycle(actorId: string, projectId: string, input: GrantGuidanceProjectCycleInput) {
    const result = await this.repo.grantCycle({ actorId, projectId, reason: input.reason });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }
}
