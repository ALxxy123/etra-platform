import { reviewSlaInTx } from '../reviews/review-sla';
import { activateInitialMonthlyInTx } from '../billing/guidance-billing.service';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  GuidanceEnrollmentStatus,
  GuidanceEvidenceItem,
  ReviewGuidanceBaselineInput,
  UpdateGuidancePlanInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { attachEvidenceFilesInTx, resolveEvidenceInTx } from '../evidence/evidence-files';
import { syncProgressWithPlanInTx } from '../progress/progress-sync';
import {
  defaultPlanItems,
  enrollmentEndsAt,
  planItemIssues,
  scoreRubric,
  type TemplateMilestone,
} from './journey-rules';
import type {
  Fail,
  GuidanceJourneyRepository,
  JourneyContext,
  Notices,
  PlanView,
} from './journey.repository';

type Tx = Prisma.TransactionClient;

export interface EnrollmentLock {
  id: string;
  userId: string;
  status: GuidanceEnrollmentStatus;
  trackVersionId: string;
}

/** صفّ الاشتراك مقفلاً — كل كتابة في الرحلة تبدأ به، فلا تتشابك الأقفال. */
export async function lockEnrollment(tx: Tx, enrollmentId: string): Promise<EnrollmentLock | undefined> {
  const rows = await tx.$queryRaw<EnrollmentLock[]>`
    SELECT id, "userId", status::text AS status, "trackVersionId"
    FROM guidance_enrollments WHERE id = ${enrollmentId}::uuid FOR UPDATE`;
  return rows[0];
}

/**
 * اشتراك الطالب مقفلاً وصالحاً للعمل: له، ونشط، ولم تنتهِ مدته (AC-13). كل كتابة للطالب
 * على مراحله أو مشروعه تبدأ من هنا.
 */
export async function lockActiveEnrollment(
  tx: Tx,
  enrollmentId: string,
  userId: string,
  now: Date,
): Promise<{ enrollment: EnrollmentLock } | { fail: 'NOT_FOUND' | 'NOT_ACTIVE' | 'EXPIRED' }> {
  const enrollment = await lockEnrollment(tx, enrollmentId);
  if (!enrollment || enrollment.userId !== userId) return { fail: 'NOT_FOUND' };
  if (enrollment.status !== 'ACTIVE') return { fail: 'NOT_ACTIVE' };
  const dates = await tx.guidanceEnrollment.findUniqueOrThrow({ where: { id: enrollmentId }, select: { endsAt: true } });
  if (dates.endsAt && dates.endsAt <= now) return { fail: 'EXPIRED' };
  return { enrollment };
}

/** مستخدم المرشد المعيَّن الآن للاشتراك، أو `null`. */
export async function assignedMentorUser(tx: Tx, enrollmentId: string): Promise<string | null> {
  const row = await tx.guidanceMentorAssignment.findFirst({
    where: { enrollmentId, status: 'ACTIVE' },
    select: { mentor: { select: { userId: true } } },
  });
  return row?.mentor.userId ?? null;
}

async function templateOf(tx: Tx | PrismaService, trackVersionId: string) {
  const [levels, milestones] = await Promise.all([
    tx.guidanceTrackLevel.findMany({
      where: { versionId: trackVersionId },
      orderBy: { position: 'asc' },
      select: { key: true, title: true, position: true },
    }),
    tx.guidanceMilestone.findMany({
      where: { versionId: trackVersionId },
      orderBy: { position: 'asc' },
      select: {
        id: true,
        position: true,
        title: true,
        estimatedHours: true,
        isRequired: true,
        level: { select: { position: true } },
      },
    }),
  ]);
  const template: TemplateMilestone[] = milestones.map((m) => ({
    id: m.id,
    position: m.position,
    title: m.title,
    estimatedHours: m.estimatedHours,
    isRequired: m.isRequired,
    levelPosition: m.level?.position ?? null,
  }));
  return { levels, template };
}

export async function writeNotices(tx: Tx, notices: Notices): Promise<Notices> {
  if (notices.length > 0) await tx.notification.createMany({ data: notices, skipDuplicates: true });
  return notices;
}

const PLAN_SELECT = {
  id: true,
  version: true,
  revision: true,
  status: true,
  startLevelKey: true,
  summary: true,
  reason: true,
  changeRequest: true,
  proposedAt: true,
  approvedAt: true,
  items: {
    orderBy: { position: 'asc' },
    select: {
      milestoneId: true,
      position: true,
      title: true,
      estimatedHours: true,
      isRequired: true,
      targetWeek: true,
      note: true,
    },
  },
} satisfies Prisma.GuidancePlanSelect;

@Injectable()
export class GuidanceJourneyPrismaRepository implements GuidanceJourneyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async context(enrollmentId: string): Promise<JourneyContext | null> {
    const e = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        id: true,
        userId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        trackVersionId: true,
        user: { select: { id: true, fullName: true, email: true } },
        track: { select: { title: true } },
        package: { select: { name: true } },
        packageVersion: { select: { durationWeeks: true, billingModel: true } },
        assessmentResult: { select: { brief: true, attempt: { select: { weeklyHours: true } } } },
        assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true } } } },
        sessions: { where: { purpose: 'DIAGNOSIS', status: 'COMPLETED' }, take: 1, select: { id: true } },
        plans: { orderBy: { version: 'desc' }, select: PLAN_SELECT },
        submissions: {
          where: { kind: 'BASELINE' },
          orderBy: { attempt: 'desc' },
          select: {
            id: true,
            attempt: true,
            evidence: true,
            note: true,
            status: true,
            submittedAt: true, reviewDueAt: true,
            review: {
              select: {
                decision: true,
                startLevelKey: true,
                scorePercent: true,
                criticalMet: true,
                scores: true,
                feedback: true,
                internalNotes: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });
    if (!e) return null;
    const [{ levels, template }, challenge] = await Promise.all([
      templateOf(this.prisma, e.trackVersionId),
      this.prisma.guidanceChallenge.findFirst({
        where: { isBaseline: true, milestone: { versionId: e.trackVersionId } },
        orderBy: [{ milestone: { position: 'asc' } }, { position: 'asc' }],
        select: {
          id: true,
          title: true,
          prompt: true,
          evidenceTypes: true,
          milestone: { select: { title: true } },
          rubric: {
            select: {
              criteria: {
                orderBy: { position: 'asc' },
                select: { id: true, title: true, description: true, weight: true, isCritical: true },
              },
            },
          },
        },
      }),
    ]);
    return {
      enrollmentId: e.id,
      userId: e.userId,
      status: e.status,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      durationWeeks: e.packageVersion.durationWeeks,
      billingModel: e.packageVersion.billingModel,
      weeklyHours: e.assessmentResult?.attempt.weeklyHours ?? null,
      student: e.user,
      track: e.track,
      package: e.package,
      mentorUserId: e.assignments[0]?.mentor.userId ?? null,
      brief: e.assessmentResult?.brief ?? null,
      levels,
      template,
      baseline: challenge
        ? {
            id: challenge.id,
            title: challenge.title,
            prompt: challenge.prompt,
            evidenceTypes: challenge.evidenceTypes,
            milestoneTitle: challenge.milestone.title,
            criteria: challenge.rubric?.criteria ?? [],
          }
        : null,
      submissions: e.submissions,
      diagnosisDone: e.sessions.length > 0,
      plans: e.plans as PlanView[],
    };
  }

  // ─────────────────────────────── التحدي الأساسي ───────────────────────────────

  async submitBaseline(input: { userId: string; enrollmentId: string; evidence: GuidanceEvidenceItem[]; note?: string }) {
    type Out =
      | { ok: true; submissionId: string; notices: Notices }
      | Fail<'NOT_FOUND' | 'NOT_ALLOWED' | 'NO_BASELINE' | 'PENDING' | 'ASSESSED' | 'BAD_FILE'>;
    try {
      return await this.prisma.$transaction(async (tx): Promise<Out> => {
        const enrollment = await lockEnrollment(tx, input.enrollmentId);
        if (!enrollment || enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
        // التحدي الأساسي جزء من التشخيص: قبل الخطة، وبعد التعيين.
        if (enrollment.status !== 'DIAGNOSIS') return { ok: false, reason: 'NOT_ALLOWED' };
        const challenge = await tx.guidanceChallenge.findFirst({
          where: { isBaseline: true, milestone: { versionId: enrollment.trackVersionId } },
          orderBy: [{ milestone: { position: 'asc' } }, { position: 'asc' }],
          select: { id: true, title: true },
        });
        if (!challenge) return { ok: false, reason: 'NO_BASELINE' };
        const prior = await tx.guidanceSubmission.findMany({
          where: { enrollmentId: enrollment.id, kind: 'BASELINE' },
          select: { status: true },
        });
        if (prior.some((p) => p.status === 'SUBMITTED')) return { ok: false, reason: 'PENDING' };
        if (prior.some((p) => p.status === 'REVIEWED')) return { ok: false, reason: 'ASSESSED' };
        const evidence = await resolveEvidenceInTx(tx, { enrollmentId: enrollment.id, userId: input.userId, evidence: input.evidence });
        if (!evidence) return { ok: false, reason: 'BAD_FILE' };
        const reviewSla = await reviewSlaInTx(tx, new Date());
        const submission = await tx.guidanceSubmission.create({
          data: {
            ...reviewSla,
            enrollmentId: enrollment.id,
            kind: 'BASELINE',
            challengeId: challenge.id,
            attempt: prior.length + 1,
            evidence: evidence.stored as unknown as Prisma.InputJsonValue,
            note: input.note ?? null,
            submittedById: input.userId,
          },
          select: { id: true },
        });
        await attachEvidenceFilesInTx(tx, evidence.fileIds, submission.id, new Date());
        const mentorUserId = await assignedMentorUser(tx, enrollment.id);
        const student = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { fullName: true } });
        const notices: Notices = mentorUserId
          ? [
              {
                userId: mentorUserId,
                type: 'SYSTEM',
                title: 'تسليم تحدٍّ أساسي ينتظر مراجعتك',
                message: `${student.fullName} سلّم «${challenge.title}». قيّمه لتحدّد مستوى البداية قبل بناء الخطة.`,
                data: { enrollmentId: enrollment.id, submissionId: submission.id },
                dedupeKey: `guidance-submission:${submission.id}:submitted:${mentorUserId}`,
              },
            ]
          : [];
        return { ok: true, submissionId: submission.id, notices: await writeNotices(tx, notices) };
      });
    } catch (error) {
      // تسليمان متزامنان: الفهرس الجزئي «تسليم واحد ينتظر المراجعة» يحسم.
      if ((error as { code?: string }).code === 'P2002') return { ok: false as const, reason: 'PENDING' as const };
      throw error;
    }
  }

  async reviewBaseline(input: { mentorUserId: string; submissionId: string; review: ReviewGuidanceBaselineInput }) {
    type Out =
      | { ok: true; notices: Notices }
      | Fail<'NOT_FOUND' | 'REVIEWED' | 'BAD_LEVEL'>
      | { ok: false; reason: 'BAD_SCORES'; error: string };
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const found = await tx.guidanceSubmission.findUnique({
        where: { id: input.submissionId },
        select: { enrollmentId: true, kind: true },
      });
      if (!found || found.kind !== 'BASELINE') return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      if ((await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      const submission = await tx.guidanceSubmission.findUniqueOrThrow({
        where: { id: input.submissionId },
        select: {
          id: true,
          status: true,
          challenge: {
            select: {
              title: true,
              rubric: { select: { criteria: { orderBy: { position: 'asc' }, select: { id: true, title: true, weight: true, isCritical: true } } } },
            },
          },
        },
      });
      if (submission.status !== 'SUBMITTED') return { ok: false, reason: 'REVIEWED' };
      const level = await tx.guidanceTrackLevel.findFirst({
        where: { versionId: enrollment.trackVersionId, key: input.review.startLevelKey },
        select: { title: true },
      });
      if (!level) return { ok: false, reason: 'BAD_LEVEL' };
      const scored = scoreRubric(submission.challenge?.rubric?.criteria ?? [], input.review.scores);
      if (!scored.ok) return { ok: false, reason: 'BAD_SCORES', error: scored.error };

      await tx.guidanceReview.create({
        data: {
          submissionId: submission.id,
          reviewerId: input.mentorUserId,
          decision: 'ASSESSED',
          scores: scored.rows as unknown as Prisma.InputJsonValue,
          scorePercent: scored.scorePercent,
          criticalMet: scored.criticalMet,
          startLevelKey: input.review.startLevelKey,
          feedback: input.review.feedback,
          internalNotes: input.review.internalNotes ?? null,
        },
      });
      await tx.guidanceSubmission.update({ where: { id: submission.id }, data: { status: 'REVIEWED' } });
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: 'baseline.review',
          entityType: 'GuidanceSubmission',
          entityId: submission.id,
          metadata: { startLevelKey: input.review.startLevelKey, scorePercent: scored.scorePercent },
        },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: 'قيّم مرشدك تحدّيك الأساسي',
          message: `مستوى بدايتك: ${level.title}. يبني مرشدك خطتك الآن، وتراها قبل اعتمادها.`,
          data: { enrollmentId: enrollment.id, submissionId: submission.id },
          dedupeKey: `guidance-submission:${submission.id}:reviewed:${enrollment.userId}`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }

  // ─────────────────────────────── الخطة ───────────────────────────────

  async createPlan(input: { mentorUserId: string; enrollmentId: string; reason?: string }) {
    type Out =
      | { ok: true; planId: string }
      | Fail<'NOT_FOUND' | 'NOT_ALLOWED' | 'NO_DIAGNOSIS' | 'NO_BASELINE_REVIEW' | 'OPEN_EXISTS' | 'REASON_REQUIRED'>;
    try {
      return await this.prisma.$transaction(async (tx): Promise<Out> => {
        const enrollment = await lockEnrollment(tx, input.enrollmentId);
        if (!enrollment || (await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) {
          return { ok: false, reason: 'NOT_FOUND' };
        }
        if (enrollment.status !== 'DIAGNOSIS' && enrollment.status !== 'ACTIVE') return { ok: false, reason: 'NOT_ALLOWED' };
        const plans = await tx.guidancePlan.findMany({
          where: { enrollmentId: enrollment.id },
          orderBy: { version: 'desc' },
          select: PLAN_SELECT,
        });
        if (plans.some((p) => p.status === 'DRAFT' || p.status === 'PROPOSED')) return { ok: false, reason: 'OPEN_EXISTS' };
        const active = plans.find((p) => p.status === 'ACTIVE');
        const version = (plans[0]?.version ?? 0) + 1;

        if (active) {
          // تعديل خطة معتمدة: بسبب يراه الطالب، ويبدأ من الخطة القائمة لا من القالب.
          if (!input.reason) return { ok: false, reason: 'REASON_REQUIRED' };
          const plan = await tx.guidancePlan.create({
            data: {
              enrollmentId: enrollment.id,
              version,
              startLevelKey: active.startLevelKey,
              summary: active.summary,
              reason: input.reason,
              createdById: input.mentorUserId,
            },
            select: { id: true },
          });
          await tx.guidancePlanItem.createMany({
            data: active.items.map((item) => ({ ...item, planId: plan.id })),
          });
          return { ok: true, planId: plan.id };
        }

        const diagnosis = await tx.guidanceSession.count({
          where: { enrollmentId: enrollment.id, purpose: 'DIAGNOSIS', status: 'COMPLETED' },
        });
        if (diagnosis === 0) return { ok: false, reason: 'NO_DIAGNOSIS' };
        const baseline = await tx.guidanceReview.findFirst({
          where: { submission: { enrollmentId: enrollment.id, kind: 'BASELINE' }, decision: 'ASSESSED' },
          orderBy: { createdAt: 'desc' },
          select: { startLevelKey: true },
        });
        if (!baseline?.startLevelKey) return { ok: false, reason: 'NO_BASELINE_REVIEW' };
        const { levels, template } = await templateOf(tx, enrollment.trackVersionId);
        const start = levels.find((l) => l.key === baseline.startLevelKey)?.position ?? 0;
        const plan = await tx.guidancePlan.create({
          data: {
            enrollmentId: enrollment.id,
            version,
            startLevelKey: baseline.startLevelKey,
            createdById: input.mentorUserId,
          },
          select: { id: true },
        });
        await tx.guidancePlanItem.createMany({
          data: defaultPlanItems(template, start).map((m, index) => ({
            planId: plan.id,
            milestoneId: m.id,
            position: index + 1,
            title: m.title,
            estimatedHours: m.estimatedHours,
            isRequired: m.isRequired,
          })),
        });
        return { ok: true, planId: plan.id };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return { ok: false as const, reason: 'OPEN_EXISTS' as const };
      throw error;
    }
  }

  /** الخطة مقفلة بعد اشتراكها — والتحقق من المرشد المعيَّن داخل المعاملة. */
  private async lockPlan(tx: Tx, planId: string) {
    const found = await tx.guidancePlan.findUnique({ where: { id: planId }, select: { enrollmentId: true } });
    if (!found) return null;
    const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
    const rows = await tx.$queryRaw<{ id: string; status: string; revision: number; startLevelKey: string; summary: string }[]>`
      SELECT id, status::text AS status, revision, "startLevelKey", summary FROM guidance_plans WHERE id = ${planId}::uuid FOR UPDATE`;
    return { enrollment, plan: rows[0]! };
  }

  async updatePlan(input: { mentorUserId: string; planId: string; plan: UpdateGuidancePlanInput }) {
    type Out = { ok: true; revision: number } | Fail<'NOT_FOUND' | 'NOT_DRAFT' | 'STALE'> | { ok: false; reason: 'INVALID'; issues: string[] };
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const locked = await this.lockPlan(tx, input.planId);
      if (!locked || (await assignedMentorUser(tx, locked.enrollment.id)) !== input.mentorUserId) {
        return { ok: false, reason: 'NOT_FOUND' };
      }
      const { plan, enrollment } = locked;
      if (plan.status !== 'DRAFT') return { ok: false, reason: 'NOT_DRAFT' };
      if (plan.revision !== input.plan.expectedRevision) return { ok: false, reason: 'STALE' };
      const { levels, template } = await templateOf(tx, enrollment.trackVersionId);
      const start = levels.find((l) => l.key === plan.startLevelKey)?.position ?? 0;
      const chosen = input.plan.items.map((i) => i.milestoneId);
      const issues = planItemIssues(chosen, template, start);
      if (issues.length > 0) return { ok: false, reason: 'INVALID', issues };

      const byId = new Map(template.map((m) => [m.id, m]));
      await tx.guidancePlanItem.deleteMany({ where: { planId: plan.id } });
      await tx.guidancePlanItem.createMany({
        data: input.plan.items.map((item, index) => {
          const m = byId.get(item.milestoneId)!;
          return {
            planId: plan.id,
            milestoneId: m.id,
            position: index + 1,
            title: m.title,
            estimatedHours: m.estimatedHours,
            isRequired: m.isRequired,
            targetWeek: item.targetWeek,
            note: item.note ?? null,
          };
        }),
      });
      const updated = await tx.guidancePlan.update({
        where: { id: plan.id },
        data: { summary: input.plan.summary, revision: { increment: 1 } },
        select: { revision: true },
      });
      return { ok: true, revision: updated.revision };
    });
  }

  async proposePlan(input: { mentorUserId: string; planId: string; expectedRevision: number }) {
    type Out = { ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_DRAFT' | 'STALE' | 'EMPTY'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const locked = await this.lockPlan(tx, input.planId);
      if (!locked || (await assignedMentorUser(tx, locked.enrollment.id)) !== input.mentorUserId) {
        return { ok: false, reason: 'NOT_FOUND' };
      }
      const { plan, enrollment } = locked;
      if (plan.status !== 'DRAFT') return { ok: false, reason: 'NOT_DRAFT' };
      if (plan.revision !== input.expectedRevision) return { ok: false, reason: 'STALE' };
      // الطالب لا يعتمد خطة بلا ملخّص يفهمه ولا مراحل.
      const items = await tx.guidancePlanItem.count({ where: { planId: plan.id } });
      if (items === 0 || plan.summary.trim().length < 20) return { ok: false, reason: 'EMPTY' };
      await tx.guidancePlan.update({
        where: { id: plan.id },
        data: { status: 'PROPOSED', proposedAt: new Date(), changeRequest: null, revision: { increment: 1 } },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: 'خطتك في الإرشاد جاهزة لمراجعتك',
          message: 'راجع المراحل والملخّص، ثم اعتمدها أو اطلب تعديلاً. تبدأ مدة باقتك عند اعتمادك الخطة الأولى.',
          data: { enrollmentId: enrollment.id, planId: plan.id },
          dedupeKey: `guidance-plan:${plan.id}:proposed:${plan.revision}`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }

  async approvePlan(input: { userId: string; planId: string; expectedRevision: number; now: Date }) {
    type Out = { ok: true; activated: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_PROPOSED' | 'STALE' | 'NOT_ALLOWED'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const locked = await this.lockPlan(tx, input.planId);
      if (!locked || locked.enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
      const { plan, enrollment } = locked;
      if (plan.status !== 'PROPOSED') return { ok: false, reason: 'NOT_PROPOSED' };
      if (plan.revision !== input.expectedRevision) return { ok: false, reason: 'STALE' };
      if (enrollment.status !== 'DIAGNOSIS' && enrollment.status !== 'ACTIVE') return { ok: false, reason: 'NOT_ALLOWED' };

      // السابقة تُستبدل أولاً: فهرس «خطة معتمدة واحدة».
      await tx.guidancePlan.updateMany({
        where: { enrollmentId: enrollment.id, status: 'ACTIVE' },
        data: { status: 'SUPERSEDED', supersededAt: input.now },
      });
      await tx.guidancePlan.update({
        where: { id: plan.id },
        data: { status: 'ACTIVE', approvedAt: input.now, revision: { increment: 1 } },
      });
      // أول اعتماد يبدأ مدة الباقة (AC-03)؛ إصدار لاحق لا يمدّها ولا يعيدها.
      const activated = enrollment.status === 'DIAGNOSIS';
      if (activated) {
        const version = await tx.guidanceEnrollment.findUniqueOrThrow({
          where: { id: enrollment.id },
          select: { packageVersion: { select: { durationWeeks: true, billingModel: true } } },
        });
        const preservesBounds = await activateInitialMonthlyInTx(tx, enrollment.id, input.now);
        await tx.guidanceEnrollment.update({
          where: { id: enrollment.id },
          data: { status: 'ACTIVE', ...(!preservesBounds ? { startsAt: input.now,
            endsAt: enrollmentEndsAt(input.now, version.packageVersion.durationWeeks) } : {}) },
        });
      }
      // حالات المراحل تتبع الخطة المعتمدة في المعاملة نفسها (§17): الأولى تُفتح.
      await syncProgressWithPlanInTx(tx, { enrollmentId: enrollment.id, planId: plan.id, actorId: input.userId });
      await tx.guidanceAudit.create({
        data: {
          actorId: input.userId,
          action: activated ? 'plan.approve.activate' : 'plan.approve.revision',
          entityType: 'GuidancePlan',
          entityId: plan.id,
          metadata: { enrollmentId: enrollment.id },
        },
      });
      const mentorUserId = await assignedMentorUser(tx, enrollment.id);
      const notices: Notices = mentorUserId
        ? [
            {
              userId: mentorUserId,
              type: 'SYSTEM',
              title: activated ? 'اعتمد طالبك خطته وبدأ المسار' : 'اعتمد طالبك تعديل خطته',
              message: activated ? 'بدأت مدة الباقة اليوم. أول مرحلة متاحة له الآن.' : 'الإصدار الجديد من الخطة هو المعتمد.',
              data: { enrollmentId: enrollment.id, planId: plan.id },
              dedupeKey: `guidance-plan:${plan.id}:approved:${mentorUserId}`,
            },
          ]
        : [];
      return { ok: true, activated, notices: await writeNotices(tx, notices) };
    });
  }

  async requestChanges(input: { userId: string; planId: string; expectedRevision: number; note: string }) {
    type Out = { ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_PROPOSED' | 'STALE'>;
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const locked = await this.lockPlan(tx, input.planId);
      if (!locked || locked.enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
      const { plan, enrollment } = locked;
      if (plan.status !== 'PROPOSED') return { ok: false, reason: 'NOT_PROPOSED' };
      if (plan.revision !== input.expectedRevision) return { ok: false, reason: 'STALE' };
      await tx.guidancePlan.update({
        where: { id: plan.id },
        data: { status: 'DRAFT', proposedAt: null, changeRequest: input.note, revision: { increment: 1 } },
      });
      const mentorUserId = await assignedMentorUser(tx, enrollment.id);
      const notices: Notices = mentorUserId
        ? [
            {
              userId: mentorUserId,
              type: 'SYSTEM',
              title: 'طلب طالبك تعديل خطته',
              message: input.note,
              data: { enrollmentId: enrollment.id, planId: plan.id },
              dedupeKey: `guidance-plan:${plan.id}:changes:${plan.revision}`,
            },
          ]
        : [];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }
}
