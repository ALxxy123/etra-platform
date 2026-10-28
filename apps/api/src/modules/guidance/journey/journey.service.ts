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
  CreateGuidancePlanInput,
  RequestGuidancePlanChangesInput,
  ReviewGuidanceBaselineInput,
  SubmitGuidanceBaselineInput,
  UpdateGuidancePlanInput,
} from '@etra/validators';
import { NotificationsService } from '../../notifications/notifications.service';
import { planLoad } from './journey-rules';
import { GUIDANCE_JOURNEY_REPOSITORY, type GuidanceJourneyRepository, type JourneyContext, type Notices, type PlanView } from './journey.repository';

const REFUSALS: Record<string, () => Error> = {
  NOT_FOUND: () => new NotFoundException('غير موجود'),
  NOT_ALLOWED: () => new ConflictException('حالة الاشتراك لا تسمح بهذه الخطوة الآن'),
  NO_BASELINE: () => new ConflictException('لا تحدّي أساسياً في إصدار هذا المسار'),
  BAD_FILE: () => new UnprocessableEntityException('الدليل غير صالح: أعد رفع الملف أو اختر نتيجة لاب ناجحة راجعها مرشدك في الاشتراك نفسه'),
  PENDING: () => new ConflictException('تسليمك السابق ينتظر مراجعة المرشد'),
  ASSESSED: () => new ConflictException('قيّم المرشد تحدّيك الأساسي بالفعل'),
  REVIEWED: () => new ConflictException('رُوجع هذا التسليم بالفعل'),
  BAD_LEVEL: () => new BadRequestException('المستوى غير موجود في إصدار المسار'),
  NO_DIAGNOSIS: () => new ConflictException('أكمل جلسة التشخيص مع الطالب أولاً'),
  NO_BASELINE_REVIEW: () => new ConflictException('قيّم التحدي الأساسي أولاً لتحديد مستوى البداية'),
  OPEN_EXISTS: () => new ConflictException('للطالب خطة مسودة أو مقترحة — أكملها أولاً'),
  REASON_REQUIRED: () => new UnprocessableEntityException('تعديل خطة معتمدة يتطلب سبباً يراه الطالب'),
  NOT_DRAFT: () => new ConflictException('الخطة ليست مسودة — المقترحة والمعتمدة لا تُعدَّل'),
  NOT_PROPOSED: () => new ConflictException('الخطة ليست بانتظار اعتمادك'),
  STALE: () => new ConflictException('تغيّرت الخطة منذ فتحتها — حدّث الصفحة وراجع'),
  EMPTY: () => new UnprocessableEntityException('أكمل الخطة قبل اقتراحها: مراحل وملخّص للطالب'),
};
const refuse = (reason: string): never => {
  throw (REFUSALS[reason] ?? (() => new ConflictException('تعذّر تنفيذ الطلب')))();
};

const withLoad = (ctx: JourneyContext) => (plan: PlanView) => ({
  ...plan,
  load: planLoad(
    plan.items.reduce((sum, i) => sum + i.estimatedHours, 0),
    ctx.weeklyHours,
    ctx.durationWeeks,
  ),
});

/**
 * التحدي الأساسي والخطة (§15–§18، AC-03/05/06). الطالب يرى ما يخصّه بلا ملاحظات
 * الفريق الداخلية، والمرشد المعيَّن يراجع ويبني الخطة، والأدمن يقرأ.
 */
@Injectable()
export class GuidanceJourneyService {
  private readonly logger = new Logger(GuidanceJourneyService.name);

  constructor(
    @Inject(GUIDANCE_JOURNEY_REPOSITORY) private readonly repo: GuidanceJourneyRepository,
    private readonly notifications: NotificationsService,
  ) {}

  private async broadcast(notices: Notices) {
    for (const notice of notices) {
      await this.notifications.create(notice).catch((error: unknown) => this.logger.warn(String(error)));
    }
  }

  async studentJourney(userId: string, enrollmentId: string) {
    const ctx = await this.repo.context(enrollmentId);
    if (!ctx || ctx.userId !== userId) throw new NotFoundException('الاشتراك غير موجود');
    const visible = ctx.plans.filter((p) => p.status !== 'DRAFT');
    const draft = ctx.plans.find((p) => p.status === 'DRAFT');
    const assessed = ctx.submissions.find((s) => s.review?.decision === 'ASSESSED');
    return {
      enrollmentId: ctx.enrollmentId,
      status: ctx.status,
      startsAt: ctx.startsAt,
      endsAt: ctx.endsAt,
      durationWeeks: ctx.durationWeeks,
      billingModel: ctx.billingModel,
      trackTitle: ctx.track.title,
      hasMentor: Boolean(ctx.mentorUserId),
      levels: ctx.levels,
      baseline: ctx.baseline
        ? { id: ctx.baseline.id, title: ctx.baseline.title, prompt: ctx.baseline.prompt, evidenceTypes: ctx.baseline.evidenceTypes, milestoneTitle: ctx.baseline.milestoneTitle }
        : null,
      // ملاحظات الفريق الداخلية لا تغادر الخادم إلى الطالب.
      submissions: ctx.submissions.map((s) => ({
        ...s,
        review: s.review ? { ...s.review, internalNotes: undefined } : null,
      })),
      steps: {
        diagnosisDone: ctx.diagnosisDone,
        baselineSubmitted: ctx.submissions.length > 0,
        baselineAssessed: Boolean(assessed),
        startLevelKey: assessed?.review?.startLevelKey ?? null,
        planInPreparation: Boolean(draft),
        planApproved: ctx.plans.some((p) => p.status === 'ACTIVE'),
      },
      plans: visible.map(withLoad(ctx)),
    };
  }

  async mentorJourney(user: AuthUser, enrollmentId: string) {
    const ctx = await this.repo.context(enrollmentId);
    const allowed = ctx && (user.role === ROLES.ADMIN || ctx.mentorUserId === user.id);
    if (!ctx || !allowed) throw new NotFoundException('الاشتراك غير موجود');
    return { ...ctx, plans: ctx.plans.map(withLoad(ctx)) };
  }

  async submitBaseline(userId: string, enrollmentId: string, input: SubmitGuidanceBaselineInput) {
    const result = await this.repo.submitBaseline({ userId, enrollmentId, ...input });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { submissionId: result.submissionId };
  }

  async reviewBaseline(mentorUserId: string, submissionId: string, review: ReviewGuidanceBaselineInput) {
    const result = await this.repo.reviewBaseline({ mentorUserId, submissionId, review });
    if (!result.ok) {
      if (result.reason === 'BAD_SCORES') throw new BadRequestException(result.error);
      return refuse(result.reason);
    }
    await this.broadcast(result.notices);
    return { ok: true };
  }

  async createPlan(mentorUserId: string, enrollmentId: string, input: CreateGuidancePlanInput) {
    const result = await this.repo.createPlan({ mentorUserId, enrollmentId, reason: input.reason });
    if (!result.ok) return refuse(result.reason);
    return { planId: result.planId };
  }

  async updatePlan(mentorUserId: string, planId: string, plan: UpdateGuidancePlanInput) {
    const result = await this.repo.updatePlan({ mentorUserId, planId, plan });
    if (!result.ok) {
      if (result.reason === 'INVALID') {
        throw new UnprocessableEntityException({ message: 'الخطة لا تطابق شروط المسار', issues: result.issues });
      }
      return refuse(result.reason);
    }
    return { revision: result.revision };
  }

  async proposePlan(mentorUserId: string, planId: string, expectedRevision: number) {
    const result = await this.repo.proposePlan({ mentorUserId, planId, expectedRevision });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }

  async approvePlan(userId: string, planId: string, expectedRevision: number) {
    const result = await this.repo.approvePlan({ userId, planId, expectedRevision, now: new Date() });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { activated: result.activated };
  }

  async requestChanges(userId: string, planId: string, input: RequestGuidancePlanChangesInput) {
    const result = await this.repo.requestChanges({ userId, planId, ...input });
    if (!result.ok) return refuse(result.reason);
    await this.broadcast(result.notices);
    return { ok: true };
  }
}
