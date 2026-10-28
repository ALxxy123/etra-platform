import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { GuidanceAccessService } from '../core/guidance-access.service';
import type { AuthUser } from '@etra/types';
import { ROLES } from '@etra/constants';
import type {
  AppealGuidanceReviewInput,
  GrantGuidanceAttemptInput,
  GuidanceAppealStatus,
  ResolveGuidanceAppealInput,
  ReviewGuidanceMilestoneInput,
  SubmitGuidanceMilestoneInput,
} from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { canStart, skillLevel, submitBlock } from './progress-rules';
import {
  GUIDANCE_PROGRESS_REPOSITORY,
  type GuidanceProgressRepository,
  type MilestoneDetail,
  type Notices,
  type ProgressOverview,
} from './progress.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('غير موجود'),
  NOT_ACTIVE: () => new ConflictException('اشتراكك غير نشط — لا يُعمل على المراحل الآن'),
  EXPIRED: () => new ConflictException('انتهت مدة اشتراكك — تقاريرك وأدلتك محفوظة'),
  NOT_AVAILABLE: () => new ConflictException('المرحلة غير متاحة للبدء الآن'),
  NOT_OPEN: () => new ConflictException('ابدأ المرحلة قبل تسليمها'),
  PENDING_REVIEW: () => new ConflictException('تسليمك السابق ينتظر مراجعة المرشد'),
  PASSED: () => new ConflictException('اجتزت هذه المرحلة بالفعل'),
  NO_ATTEMPTS: () => new ConflictException('استُنفدت محاولات هذه المرحلة — يحدّد مرشدك معك الخطوة التالية'),
  APPEAL_OPEN: () => new ConflictException('اعتراضك على المراجعة الأخيرة قيد البتّ — انتظر نتيجته قبل تسليم جديد'),
  BAD_EVIDENCE: () => new UnprocessableEntityException('نوع الدليل غير مقبول في هذه المرحلة'),
  BAD_FILE: () => new UnprocessableEntityException('الدليل غير صالح: أعد رفع الملف أو اختر نتيجة لاب ناجحة راجعها مرشدك في الاشتراك نفسه'),
  NOT_REVIEWABLE: () => new ConflictException('هذا التسليم لا ينتظر مراجعة'),
  NOT_NEEDED: () => new ConflictException('تُمنح المحاولة الإضافية بعد استنفاد المحاولات وطلب تعديل قائم'),
  NOT_APPEALABLE: () => new ConflictException('يُعترض مرة واحدة على آخر مراجعة طلبت تعديلاً'),
  OPEN_EXISTS: () => new ConflictException('لك اعتراض مفتوح على هذه المراجعة'),
  RESOLVED: () => new ConflictException('بُتّ في هذا الاعتراض بالفعل'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

const withLevels = (overview: ProgressOverview) =>
  overview.skills.map((skill) => ({ ...skill, level: skillLevel(skill.evidence.map((e) => e.level)) }));

const summary = (overview: ProgressOverview) => ({
  enrollmentId: overview.enrollmentId,
  status: overview.status,
  startsAt: overview.startsAt,
  endsAt: overview.endsAt,
  trackTitle: overview.trackTitle,
  milestones: overview.milestones,
  skills: withLevels(overview),
  passed: overview.milestones.filter((m) => m.status === 'PASSED').length,
});

/**
 * مراحل الطالب (§17–§19، AC-06/07): البدء والتسليم والمراجعة بالـRubric، والمحاولة
 * الإضافية بقرار المرشد، والاعتراض الذي يبتّ فيه مالك المسار. الخادم وحده يفتح
 * المرحلة التالية ويسجّل دليل المهارة — لا شيء منهما يأتي من المتصفح.
 */
@Injectable()
export class GuidanceProgressService {
  private readonly logger = new Logger(GuidanceProgressService.name);

  constructor(
    @Inject(GUIDANCE_PROGRESS_REPOSITORY) private readonly repo: GuidanceProgressRepository,
    private readonly notifications: NotificationsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  private async broadcast(notices: Notices) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async studentOverview(userId: string, enrollmentId: string) {
    const overview = await this.repo.overview(enrollmentId);
    if (!overview || overview.userId !== userId) throw new NotFoundException('الاشتراك غير موجود');
    return { ...summary(overview), hasMentor: Boolean(overview.mentorUserId) };
  }

  async studentMilestone(userId: string, enrollmentId: string, milestoneId: string) {
    const detail = await this.repo.milestone(enrollmentId, milestoneId);
    if (!detail || detail.userId !== userId) throw new NotFoundException('المرحلة غير موجودة');
    // ما خرج من الخطة يبقى مقروءاً إن كان له تسليم — وإلا فلا وجود له عند الطالب.
    if (!detail.inPlan && detail.submissions.length === 0) throw new NotFoundException('المرحلة غير موجودة');
    const { progress } = detail;
    const live = detail.enrollmentStatus === 'ACTIVE' && !(detail.endsAt && detail.endsAt <= new Date());
    const appealOpen = detail.submissions.some((s) => s.review?.appeal?.status === 'OPEN');
    const latest = detail.submissions[0];
    return {
      enrollmentId: detail.enrollmentId,
      inPlan: detail.inPlan,
      progress,
      // المرحلة المقفلة تُعرض بعنوانها وحده — محتواها يُفتح بترتيب الخطة.
      content: progress.status === 'LOCKED' ? null : detail.content,
      // ملاحظات الفريق الداخلية لا تغادر الخادم إلى الطالب.
      submissions: detail.submissions.map((s) => ({
        ...s,
        review: s.review ? { ...s.review, internalNotes: undefined } : null,
      })),
      actions: {
        live,
        canStart: live && detail.inPlan && canStart(progress.status),
        canSubmit: live && detail.inPlan && !appealOpen && submitBlock(progress.status, progress.attemptsUsed, progress.attemptsAllowed) === null,
        attemptsLeft: Math.max(0, progress.attemptsAllowed - progress.attemptsUsed),
        appealOpen,
        canAppeal:
          progress.status === 'CHANGES_REQUESTED' &&
          latest?.review?.decision === 'CHANGES_REQUESTED' &&
          latest.review.appeal === null,
      },
    };
  }

  async start(userId: string, enrollmentId: string, milestoneId: string) {
    const result = await this.repo.start({ userId, enrollmentId, milestoneId, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    return { ok: true };
  }

  async submit(userId: string, enrollmentId: string, milestoneId: string, input: SubmitGuidanceMilestoneInput) {
    const result = await this.repo.submit({ userId, enrollmentId, milestoneId, ...input, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { submissionId: result.submissionId };
  }

  async appeal(userId: string, reviewId: string, input: AppealGuidanceReviewInput) {
    const result = await this.repo.appeal({ userId, reviewId, reason: input.reason });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { appealId: result.appealId };
  }

  // ─────────────────────────────── المرشد ───────────────────────────────

  async reviewQueue(mentorUserId: string) {
    const rows = await this.repo.reviewQueue(mentorUserId);
    return this.access ? this.access.filterEnrollmentRows({ id: mentorUserId, role: 'MENTOR' }, rows) : rows;
  }

  private visibleTo(user: AuthUser, row: { mentorUserId: string | null } | null): row is NonNullable<typeof row> {
    return Boolean(row) && (user.role === ROLES.ADMIN || row!.mentorUserId === user.id);
  }

  async mentorOverview(user: AuthUser, enrollmentId: string) {
    const overview = await this.repo.overview(enrollmentId);
    if (!overview || !this.visibleTo(user, overview)) throw new NotFoundException('الاشتراك غير موجود');
    return { ...summary(overview), student: overview.student };
  }

  async submissionForReview(user: AuthUser, submissionId: string) {
    const found = await this.repo.submissionForReview(submissionId);
    if (!found || !this.visibleTo(user, found)) throw new NotFoundException('التسليم غير موجود');
    const { userId: _userId, mentorUserId: _mentorUserId, ...view } = found satisfies MilestoneDetail;
    return view;
  }

  async startReview(mentorUserId: string, submissionId: string) {
    const result = await this.repo.startReview({ mentorUserId, submissionId });
    if (!result.ok) return refuse(result.reason);
    return { ok: true };
  }

  async review(mentorUserId: string, submissionId: string, review: ReviewGuidanceMilestoneInput) {
    const result = await this.repo.review({ mentorUserId, submissionId, review, now: new Date() });
    if (!result.ok) {
      if (result.reason === 'BAD_SCORES') throw new BadRequestException(result.error);
      if (result.reason === 'CANNOT_PASS') throw new UnprocessableEntityException(result.error);
      return refuse(result.reason);
    }
    await this.broadcast(result.notices);
    return { passed: result.passed };
  }

  async grantAttempt(mentorUserId: string, progressId: string, input: GrantGuidanceAttemptInput) {
    const result = await this.repo.grantAttempt({ mentorUserId, progressId, reason: input.reason });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }

  // ─────────────────────────────── الأدمن ───────────────────────────────

  adminAppeals(status: GuidanceAppealStatus | undefined) {
    return this.repo.adminAppeals(status);
  }

  async resolveAppeal(actorId: string, appealId: string, resolve: ResolveGuidanceAppealInput) {
    const result = await this.repo.resolveAppeal({ appealId, actorId, resolve, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }
}
