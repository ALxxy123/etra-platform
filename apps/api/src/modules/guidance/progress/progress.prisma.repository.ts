import { reviewSlaInTx } from '../reviews/review-sla';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  GuidanceAppealStatus,
  GuidanceEvidenceItem,
  GuidanceMilestoneStatus,
  ResolveGuidanceAppealInput,
  ReviewGuidanceMilestoneInput,
} from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { scoreRubric } from '../journey/journey-rules';
import { assignedMentorUser, lockActiveEnrollment, lockEnrollment, writeNotices } from '../journey/journey.prisma.repository';
import { acceptProjectInTx, lockProjectInTx } from '../project/project-sync';
import { attachEvidenceFilesInTx, resolveEvidenceInTx } from '../evidence/evidence-files';
import { canReview, canStart, evidenceLevel, passAllowed, submitBlock } from './progress-rules';
import { transitionInTx, unlockNextInTx } from './progress-sync';
import type {
  AdminAppealRow,
  Fail,
  GuidanceProgressRepository,
  MilestoneDetail,
  MilestoneRow,
  Notices,
  ProgressOverview,
  QueueItem,
  SubmissionForReview,
  SubmitFail,
} from './progress.repository';

type Tx = Prisma.TransactionClient;

interface ProgressLock {
  id: string;
  status: GuidanceMilestoneStatus;
  attemptsUsed: number;
  attemptsAllowed: number;
  inPlan: boolean;
}

/** صفّ تقدّم المرحلة مقفلاً — بعد قفل الاشتراك دائماً. */
async function lockProgress(tx: Tx, enrollmentId: string, milestoneId: string): Promise<ProgressLock | undefined> {
  const rows = await tx.$queryRaw<ProgressLock[]>`
    SELECT id, status::text AS status, "attemptsUsed", "attemptsAllowed", "inPlan"
    FROM guidance_milestone_progress
    WHERE "enrollmentId" = ${enrollmentId}::uuid AND "milestoneId" = ${milestoneId}::uuid FOR UPDATE`;
  return rows[0];
}

/** أدلة مهارات المرحلة عند اجتيازها — مربوطة بالتسليم ومراجعته (AC-07). */
async function recordSkillEvidence(
  tx: Tx,
  input: { enrollmentId: string; trackVersionId: string; milestoneId: string; submissionId: string; reviewId: string; scorePercent: number | null },
): Promise<void> {
  const skills = await tx.guidanceMilestoneSkill.findMany({ where: { milestoneId: input.milestoneId }, select: { skillId: true } });
  if (skills.length === 0) return;
  const targets = await tx.guidanceTrackSkill.findMany({
    where: { versionId: input.trackVersionId, skillId: { in: skills.map((s) => s.skillId) } },
    select: { skillId: true, targetLevel: true },
  });
  const target = new Map(targets.map((t) => [t.skillId, t.targetLevel]));
  await tx.guidanceSkillEvidence.createMany({
    data: skills.map(({ skillId }) => ({
      enrollmentId: input.enrollmentId,
      skillId,
      submissionId: input.submissionId,
      reviewId: input.reviewId,
      level: evidenceLevel(input.scorePercent, target.get(skillId) ?? 3),
    })),
    skipDuplicates: true,
  });
}

const PROGRESS_SELECT = {
  id: true,
  milestoneId: true,
  position: true,
  status: true,
  attemptsUsed: true,
  attemptsAllowed: true,
  passedAt: true,
  milestone: { select: { title: true, estimatedHours: true, isRequired: true } },
} satisfies Prisma.GuidanceMilestoneProgressSelect;

type ProgressRow = Prisma.GuidanceMilestoneProgressGetPayload<{ select: typeof PROGRESS_SELECT }>;

const toRow = (row: ProgressRow, plan: Map<string, { targetWeek: number | null; note: string | null }>): MilestoneRow => ({
  progressId: row.id,
  milestoneId: row.milestoneId,
  position: row.position,
  status: row.status,
  attemptsUsed: row.attemptsUsed,
  attemptsAllowed: row.attemptsAllowed,
  title: row.milestone.title,
  estimatedHours: row.milestone.estimatedHours,
  isRequired: row.milestone.isRequired,
  targetWeek: plan.get(row.milestoneId)?.targetWeek ?? null,
  note: plan.get(row.milestoneId)?.note ?? null,
  passedAt: row.passedAt,
});

const REVIEW_SELECT = {
  id: true,
  decision: true,
  scorePercent: true,
  criticalMet: true,
  scores: true,
  feedback: true,
  internalNotes: true,
  dueAt: true,
  createdAt: true,
  appeals: {
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { id: true, status: true, reason: true, resolution: true, createdAt: true, resolvedAt: true },
  },
} satisfies Prisma.GuidanceReviewSelect;

@Injectable()
export class GuidanceProgressPrismaRepository implements GuidanceProgressRepository {
  constructor(private readonly prisma: PrismaService) {}

  private async planItems(enrollmentId: string) {
    const plan = await this.prisma.guidancePlan.findFirst({
      where: { enrollmentId, status: 'ACTIVE' },
      select: { items: { select: { milestoneId: true, targetWeek: true, note: true } } },
    });
    return new Map((plan?.items ?? []).map((i) => [i.milestoneId, { targetWeek: i.targetWeek, note: i.note }]));
  }

  async overview(enrollmentId: string): Promise<ProgressOverview | null> {
    const e = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        id: true,
        userId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        trackVersionId: true,
        user: { select: { fullName: true } },
        track: { select: { title: true } },
        assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true } } } },
        progress: { where: { inPlan: true }, orderBy: { position: 'asc' }, select: PROGRESS_SELECT },
        skillEvidence: {
          orderBy: { createdAt: 'asc' },
          select: { skillId: true, level: true, submissionId: true, createdAt: true, submission: { select: { milestone: { select: { title: true } } } } },
        },
      },
    });
    if (!e) return null;
    const [plan, trackSkills] = await Promise.all([
      this.planItems(e.id),
      this.prisma.guidanceTrackSkill.findMany({
        where: { versionId: e.trackVersionId },
        orderBy: { position: 'asc' },
        select: { skillId: true, targetLevel: true, skill: { select: { name: true } } },
      }),
    ]);
    return {
      enrollmentId: e.id,
      userId: e.userId,
      mentorUserId: e.assignments[0]?.mentor.userId ?? null,
      status: e.status,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      trackTitle: e.track.title,
      student: e.user,
      milestones: e.progress.map((row) => toRow(row, plan)),
      skills: trackSkills.map((s) => ({
        skillId: s.skillId,
        name: s.skill.name,
        targetLevel: s.targetLevel,
        evidence: e.skillEvidence
          .filter((ev) => ev.skillId === s.skillId)
          .map((ev) => ({
            level: ev.level,
            milestoneTitle: ev.submission.milestone?.title ?? '',
            submissionId: ev.submissionId,
            createdAt: ev.createdAt,
          })),
      })),
    };
  }

  async milestone(enrollmentId: string, milestoneId: string): Promise<MilestoneDetail | null> {
    const row = await this.prisma.guidanceMilestoneProgress.findUnique({
      where: { enrollmentId_milestoneId: { enrollmentId, milestoneId } },
      select: {
        ...PROGRESS_SELECT,
        inPlan: true,
        enrollment: {
          select: {
            userId: true,
            status: true,
            endsAt: true,
            assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { userId: true } } } },
          },
        },
        milestone: {
          select: {
            title: true,
            estimatedHours: true,
            isRequired: true,
            problem: true,
            expectedOutput: true,
            concept: true,
            demo: true,
            practice: true,
            acceptanceCriteria: true,
            mentorInsight: true,
            evidenceTypes: true,
            resources: true,
            challenges: { where: { isBaseline: false }, orderBy: { position: 'asc' }, select: { title: true, prompt: true } },
            rubric: {
              select: {
                passingScore: true,
                criteria: { orderBy: { position: 'asc' }, select: { id: true, title: true, description: true, weight: true, isCritical: true } },
              },
            },
          },
        },
      },
    });
    if (!row) return null;
    const [plan, submissions] = await Promise.all([
      this.planItems(enrollmentId),
      this.prisma.guidanceSubmission.findMany({
        where: { enrollmentId, milestoneId, kind: 'MILESTONE' },
        orderBy: { attempt: 'desc' },
        select: { id: true, attempt: true, evidence: true, note: true, status: true, submittedAt: true, reviewDueAt: true, review: { select: REVIEW_SELECT } },
      }),
    ]);
    const { enrollment, milestone } = row;
    return {
      enrollmentId,
      userId: enrollment.userId,
      mentorUserId: enrollment.assignments[0]?.mentor.userId ?? null,
      enrollmentStatus: enrollment.status,
      endsAt: enrollment.endsAt,
      inPlan: row.inPlan,
      progress: toRow(row, plan),
      content: {
        title: milestone.title,
        problem: milestone.problem,
        expectedOutput: milestone.expectedOutput,
        concept: milestone.concept,
        demo: milestone.demo,
        practice: milestone.practice,
        acceptanceCriteria: milestone.acceptanceCriteria,
        mentorInsight: milestone.mentorInsight,
        estimatedHours: milestone.estimatedHours,
        evidenceTypes: milestone.evidenceTypes,
        resources: milestone.resources,
        challenges: milestone.challenges,
        rubric: milestone.rubric,
      },
      submissions: submissions.map((s) => ({
        ...s,
        review: s.review ? { ...s.review, appeals: undefined, appeal: s.review.appeals[0] ?? null } : null,
      })),
    };
  }

  // ─────────────────────────────── الطالب ───────────────────────────────

  async start(input: { userId: string; enrollmentId: string; milestoneId: string; now: Date }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'NOT_ACTIVE' | 'EXPIRED' | 'NOT_AVAILABLE'>> => {
      const guard = await lockActiveEnrollment(tx, input.enrollmentId, input.userId, input.now);
      if ('fail' in guard) return { ok: false, reason: guard.fail };
      const progress = await lockProgress(tx, input.enrollmentId, input.milestoneId);
      if (!progress || !progress.inPlan) return { ok: false, reason: 'NOT_FOUND' };
      if (!canStart(progress.status)) return { ok: false, reason: 'NOT_AVAILABLE' };
      await transitionInTx(tx, {
        progressId: progress.id,
        from: 'AVAILABLE',
        to: 'IN_PROGRESS',
        kind: 'started',
        actorId: input.userId,
        data: { startedAt: input.now },
      });
      return { ok: true };
    });
  }

  async submit(input: {
    userId: string;
    enrollmentId: string;
    milestoneId: string;
    evidence: GuidanceEvidenceItem[];
    note?: string;
    now: Date;
  }) {
    type Out = { ok: true; submissionId: string; notices: Notices } | Fail<SubmitFail>;
    try {
      return await this.prisma.$transaction(async (tx): Promise<Out> => {
        const guard = await lockActiveEnrollment(tx, input.enrollmentId, input.userId, input.now);
        if ('fail' in guard) return { ok: false, reason: guard.fail };
        const progress = await lockProgress(tx, input.enrollmentId, input.milestoneId);
        if (!progress || !progress.inPlan) return { ok: false, reason: 'NOT_FOUND' };
        const block = submitBlock(progress.status, progress.attemptsUsed, progress.attemptsAllowed);
        if (block) return { ok: false, reason: block };
        // اعتراض مفتوح على آخر مراجعة: لا تُحرق محاولة قبل البتّ فيه.
        const openAppeal = await tx.guidanceReviewAppeal.count({
          where: { status: 'OPEN', review: { submission: { enrollmentId: input.enrollmentId, milestoneId: input.milestoneId } } },
        });
        if (openAppeal > 0) return { ok: false, reason: 'APPEAL_OPEN' };
        const milestone = await tx.guidanceMilestone.findUniqueOrThrow({
          where: { id: input.milestoneId },
          select: { title: true, evidenceTypes: true },
        });
        const allowed = new Set<string>(milestone.evidenceTypes);
        if (input.evidence.some((e) => !allowed.has(e.type))) return { ok: false, reason: 'BAD_EVIDENCE' };
        const evidence = await resolveEvidenceInTx(tx, { enrollmentId: input.enrollmentId, userId: input.userId, evidence: input.evidence });
        if (!evidence) return { ok: false, reason: 'BAD_FILE' };

        const prior = await tx.guidanceSubmission.count({
          where: { enrollmentId: input.enrollmentId, milestoneId: input.milestoneId, kind: 'MILESTONE' },
        });
        const reviewSla = await reviewSlaInTx(tx, input.now);
        const submission = await tx.guidanceSubmission.create({
          data: {
            ...reviewSla,
            enrollmentId: input.enrollmentId,
            kind: 'MILESTONE',
            milestoneId: input.milestoneId,
            attempt: prior + 1,
            evidence: evidence.stored as unknown as Prisma.InputJsonValue,
            note: input.note ?? null,
            submittedById: input.userId,
          },
          select: { id: true },
        });
        await attachEvidenceFilesInTx(tx, evidence.fileIds, submission.id, input.now);
        await transitionInTx(tx, {
          progressId: progress.id,
          from: progress.status,
          to: 'SUBMITTED',
          kind: 'submitted',
          actorId: input.userId,
          data: { attemptsUsed: { increment: 1 } },
        });
        const mentorUserId = await assignedMentorUser(tx, input.enrollmentId);
        const student = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { fullName: true } });
        const notices: Notices = mentorUserId
          ? [
              {
                userId: mentorUserId,
                type: 'SYSTEM',
                title: 'تسليم مرحلة ينتظر مراجعتك',
                message: `${student.fullName} سلّم «${milestone.title}» (المحاولة ${(prior + 1).toLocaleString('ar-SA')}).`,
                data: { enrollmentId: input.enrollmentId, submissionId: submission.id },
                dedupeKey: `guidance-submission:${submission.id}:submitted:${mentorUserId}`,
              },
            ]
          : [];
        return { ok: true, submissionId: submission.id, notices: await writeNotices(tx, notices) };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return { ok: false as const, reason: 'PENDING_REVIEW' as const };
      throw error;
    }
  }

  // ─────────────────────────────── المرشد ───────────────────────────────

  async reviewQueue(mentorUserId: string): Promise<QueueItem[]> {
    const rows = await this.prisma.guidanceSubmission.findMany({
      where: {
        status: 'SUBMITTED',
        enrollment: { assignments: { some: { status: 'ACTIVE', mentor: { userId: mentorUserId } } } },
      },
      orderBy: { submittedAt: 'asc' },
      take: 200,
      select: {
        id: true,
        kind: true,
        enrollmentId: true,
        milestoneId: true,
        attempt: true,
        submittedAt: true, reviewDueAt: true,
        milestone: { select: { title: true } },
        challenge: { select: { title: true } },
        project: { select: { title: true } },
        enrollment: { select: { user: { select: { fullName: true } }, track: { select: { title: true } } } },
      },
    });
    const underReview = await this.prisma.guidanceMilestoneProgress.findMany({
      where: { status: 'UNDER_REVIEW', enrollmentId: { in: rows.map((r) => r.enrollmentId) } },
      select: { enrollmentId: true, milestoneId: true },
    });
    const claimed = new Set(underReview.map((p) => `${p.enrollmentId}:${p.milestoneId}`));
    return rows.map((r) => ({
      submissionId: r.id,
      kind: r.kind,
      enrollmentId: r.enrollmentId,
      student: { fullName: r.enrollment.user.fullName },
      trackTitle: r.enrollment.track.title,
      title: r.milestone?.title ?? r.challenge?.title ?? r.project?.title ?? '',
      attempt: r.attempt,
      submittedAt: r.submittedAt,
      reviewDueAt: r.reviewDueAt,
      underReview: r.milestoneId ? claimed.has(`${r.enrollmentId}:${r.milestoneId}`) : false,
    }));
  }

  async submissionForReview(submissionId: string): Promise<SubmissionForReview | null> {
    const submission = await this.prisma.guidanceSubmission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        kind: true,
        enrollmentId: true,
        milestoneId: true,
        enrollment: { select: { user: { select: { fullName: true, email: true } }, track: { select: { title: true } } } },
      },
    });
    if (!submission || submission.kind !== 'MILESTONE' || !submission.milestoneId) return null;
    const detail = await this.milestone(submission.enrollmentId, submission.milestoneId);
    if (!detail) return null;
    return {
      ...detail,
      submissionId: submission.id,
      student: submission.enrollment.user,
      trackTitle: submission.enrollment.track.title,
    };
  }

  /** التسليم مع اشتراكه مقفلاً وتقدّم مرحلته — والمرشد المعيَّن وحده. */
  private async lockForReview(tx: Tx, submissionId: string, mentorUserId: string) {
    const found = await tx.guidanceSubmission.findUnique({
      where: { id: submissionId },
      select: { id: true, kind: true, enrollmentId: true, milestoneId: true },
    });
    if (!found || found.kind !== 'MILESTONE' || !found.milestoneId) return null;
    const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
    if ((await assignedMentorUser(tx, enrollment.id)) !== mentorUserId) return null;
    const progress = await lockProgress(tx, enrollment.id, found.milestoneId);
    if (!progress) return null;
    const submission = await tx.guidanceSubmission.findUniqueOrThrow({ where: { id: submissionId }, select: { status: true } });
    return { enrollment, progress, milestoneId: found.milestoneId, submissionStatus: submission.status };
  }

  async startReview(input: { mentorUserId: string; submissionId: string }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'NOT_REVIEWABLE'>> => {
      const locked = await this.lockForReview(tx, input.submissionId, input.mentorUserId);
      if (!locked) return { ok: false, reason: 'NOT_FOUND' };
      if (locked.submissionStatus !== 'SUBMITTED' || locked.progress.status !== 'SUBMITTED') {
        return { ok: false, reason: 'NOT_REVIEWABLE' };
      }
      await transitionInTx(tx, {
        progressId: locked.progress.id,
        from: 'SUBMITTED',
        to: 'UNDER_REVIEW',
        kind: 'review-started',
        actorId: input.mentorUserId,
      });
      return { ok: true };
    });
  }

  async review(input: { mentorUserId: string; submissionId: string; review: ReviewGuidanceMilestoneInput; now: Date }) {
    type Out =
      | { ok: true; passed: boolean; notices: Notices }
      | Fail<'NOT_FOUND' | 'NOT_REVIEWABLE'>
      | { ok: false; reason: 'BAD_SCORES' | 'CANNOT_PASS'; error: string };
    return this.prisma.$transaction(async (tx): Promise<Out> => {
      const locked = await this.lockForReview(tx, input.submissionId, input.mentorUserId);
      if (!locked) return { ok: false, reason: 'NOT_FOUND' };
      const { enrollment, progress, milestoneId } = locked;
      if (locked.submissionStatus !== 'SUBMITTED' || !canReview(progress.status)) return { ok: false, reason: 'NOT_REVIEWABLE' };

      const milestone = await tx.guidanceMilestone.findUniqueOrThrow({
        where: { id: milestoneId },
        select: {
          title: true,
          rubric: {
            select: {
              passingScore: true,
              criteria: { orderBy: { position: 'asc' }, select: { id: true, title: true, weight: true, isCritical: true } },
            },
          },
        },
      });
      const scored = scoreRubric(milestone.rubric?.criteria ?? [], input.review.scores);
      if (!scored.ok) return { ok: false, reason: 'BAD_SCORES', error: scored.error };
      const passed = input.review.decision === 'PASSED';
      if (passed) {
        const allowed = passAllowed(scored, milestone.rubric?.passingScore ?? null);
        if (!allowed.ok) return { ok: false, reason: 'CANNOT_PASS', error: allowed.error };
      }

      const review = await tx.guidanceReview.create({
        data: {
          submissionId: input.submissionId,
          reviewerId: input.mentorUserId,
          decision: input.review.decision,
          scores: scored.rows as unknown as Prisma.InputJsonValue,
          scorePercent: scored.scorePercent,
          criticalMet: scored.criticalMet,
          feedback: input.review.feedback,
          internalNotes: input.review.internalNotes ?? null,
          dueAt: !passed && input.review.dueAt ? new Date(input.review.dueAt) : null,
        },
        select: { id: true },
      });
      await tx.guidanceSubmission.update({ where: { id: input.submissionId }, data: { status: 'REVIEWED' } });
      await transitionInTx(tx, {
        progressId: progress.id,
        from: progress.status,
        to: passed ? 'PASSED' : 'CHANGES_REQUESTED',
        kind: passed ? 'passed' : 'changes-requested',
        actorId: input.mentorUserId,
        data: passed ? { passedAt: input.now } : undefined,
      });
      if (passed) {
        await recordSkillEvidence(tx, {
          enrollmentId: enrollment.id,
          trackVersionId: enrollment.trackVersionId,
          milestoneId,
          submissionId: input.submissionId,
          reviewId: review.id,
          scorePercent: scored.scorePercent,
        });
        // فتح المرحلة التالية في المعاملة نفسها — لا يعتمد على المتصفح (§17).
        await unlockNextInTx(tx, enrollment.id, input.mentorUserId);
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: passed ? 'milestone.review.pass' : 'milestone.review.changes',
          entityType: 'GuidanceSubmission',
          entityId: input.submissionId,
          metadata: { scorePercent: scored.scorePercent, criticalMet: scored.criticalMet },
        },
      });
      const left = progress.attemptsAllowed - progress.attemptsUsed;
      const notices: Notices = [
        passed
          ? {
              userId: enrollment.userId,
              type: 'SYSTEM',
              title: `اجتزت مرحلة «${milestone.title}»`,
              message: 'سُجّلت أدلة مهاراتها في ملفك، وفُتحت المرحلة التالية في خطتك.',
              data: { enrollmentId: enrollment.id, milestoneId },
              dedupeKey: `guidance-review:${review.id}:passed:${enrollment.userId}`,
            }
          : {
              userId: enrollment.userId,
              type: 'SYSTEM',
              title: `مطلوب تعديل في «${milestone.title}»`,
              message:
                left > 0
                  ? `راجع ملاحظة مرشدك وأعد التسليم. المحاولات المتبقية: ${left.toLocaleString('ar-SA')}.`
                  : 'راجع ملاحظة مرشدك. استُنفدت المحاولات الأولية — يحدّد مرشدك معك الخطوة التالية قبل محاولة أخرى.',
              data: { enrollmentId: enrollment.id, milestoneId },
              dedupeKey: `guidance-review:${review.id}:changes:${enrollment.userId}`,
            },
      ];
      return { ok: true, passed, notices: await writeNotices(tx, notices) };
    });
  }

  async grantAttempt(input: { mentorUserId: string; progressId: string; reason: string }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_NEEDED'>> => {
      const found = await tx.guidanceMilestoneProgress.findUnique({
        where: { id: input.progressId },
        select: { enrollmentId: true, milestoneId: true, milestone: { select: { title: true } } },
      });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      if ((await assignedMentorUser(tx, enrollment.id)) !== input.mentorUserId) return { ok: false, reason: 'NOT_FOUND' };
      const progress = (await lockProgress(tx, found.enrollmentId, found.milestoneId))!;
      // التدخل العلاجي بعد استنفاد المحاولات وحده — لا رفع للحدّ مقدّماً.
      if (progress.status !== 'CHANGES_REQUESTED' || progress.attemptsUsed < progress.attemptsAllowed) {
        return { ok: false, reason: 'NOT_NEEDED' };
      }
      await transitionInTx(tx, {
        progressId: progress.id,
        from: progress.status,
        to: progress.status,
        kind: 'attempt-granted',
        actorId: input.mentorUserId,
        note: input.reason,
        data: { attemptsAllowed: { increment: 1 } },
      });
      await tx.guidanceAudit.create({
        data: {
          actorId: input.mentorUserId,
          action: 'milestone.attempt.grant',
          entityType: 'GuidanceMilestoneProgress',
          entityId: progress.id,
          reason: input.reason,
        },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: `محاولة إضافية في «${found.milestone.title}»`,
          message: `منحك مرشدك محاولة إضافية: ${input.reason}`,
          data: { enrollmentId: enrollment.id, milestoneId: found.milestoneId },
          dedupeKey: `guidance-progress:${progress.id}:grant:${progress.attemptsAllowed + 1}`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }

  // ─────────────────────────────── الاعتراض ───────────────────────────────

  async appeal(input: { userId: string; reviewId: string; reason: string }) {
    type Out = { ok: true; appealId: string; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_APPEALABLE' | 'OPEN_EXISTS'>;
    try {
      return await this.prisma.$transaction(async (tx): Promise<Out> => {
        const review = await tx.guidanceReview.findUnique({
          where: { id: input.reviewId },
          select: {
            decision: true,
            submission: {
              select: {
                id: true,
                kind: true,
                enrollmentId: true,
                milestoneId: true,
                projectId: true,
                attempt: true,
                milestone: { select: { title: true } },
                project: { select: { title: true } },
              },
            },
          },
        });
        // يُعترض على مراجعة مرحلة أو مراجعة تنفيذ المشروع النهائي — لا التحدي الأساسي ولا بوابة التصميم.
        if (!review) return { ok: false, reason: 'NOT_FOUND' };
        const { kind, milestoneId, projectId } = review.submission;
        const target: { milestoneId: string } | { projectId: string } | null =
          kind === 'MILESTONE' && milestoneId ? { milestoneId } : kind === 'PROJECT' && projectId ? { projectId } : null;
        if (!target) return { ok: false, reason: 'NOT_FOUND' };
        const enrollment = await lockEnrollment(tx, review.submission.enrollmentId);
        if (!enrollment || enrollment.userId !== input.userId) return { ok: false, reason: 'NOT_FOUND' };
        const status =
          'milestoneId' in target
            ? (await lockProgress(tx, enrollment.id, target.milestoneId))?.status
            : (await lockProjectInTx(tx, { id: target.projectId }))?.status;
        const latest = await tx.guidanceSubmission.findFirst({
          where: { enrollmentId: enrollment.id, kind: review.submission.kind, ...target },
          orderBy: { attempt: 'desc' },
          select: { id: true },
        });
        // يُعترض على آخر «طلب تعديل» قائم وحده، ومرة واحدة لكل مراجعة.
        if (
          review.decision !== 'CHANGES_REQUESTED' ||
          status !== 'CHANGES_REQUESTED' ||
          latest?.id !== review.submission.id ||
          (await tx.guidanceReviewAppeal.count({ where: { reviewId: input.reviewId } })) > 0
        ) {
          return { ok: false, reason: 'NOT_APPEALABLE' };
        }
        const appeal = await tx.guidanceReviewAppeal.create({
          data: { reviewId: input.reviewId, enrollmentId: enrollment.id, reason: input.reason },
          select: { id: true },
        });
        const mentorUserId = await assignedMentorUser(tx, enrollment.id);
        const notices: Notices = mentorUserId
          ? [
              {
                userId: mentorUserId,
                type: 'SYSTEM',
                title: 'اعتراض على مراجعتك',
                message: `اعترض الطالب على مراجعة «${review.submission.milestone?.title ?? review.submission.project?.title ?? ''}». يبتّ فيه مالك المسار.`,
                data: { enrollmentId: enrollment.id, appealId: appeal.id },
                dedupeKey: `guidance-appeal:${appeal.id}:opened:${mentorUserId}`,
              },
            ]
          : [];
        return { ok: true, appealId: appeal.id, notices: await writeNotices(tx, notices) };
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return { ok: false as const, reason: 'OPEN_EXISTS' as const };
      throw error;
    }
  }

  async adminAppeals(status: GuidanceAppealStatus | undefined): Promise<AdminAppealRow[]> {
    const rows = await this.prisma.guidanceReviewAppeal.findMany({
      where: status ? { status } : {},
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
      take: 200,
      select: {
        id: true,
        status: true,
        reason: true,
        resolution: true,
        createdAt: true,
        enrollment: { select: { user: { select: { fullName: true } }, track: { select: { title: true } } } },
        review: {
          select: {
            feedback: true,
            scorePercent: true,
            criticalMet: true,
            scores: true,
            reviewer: { select: { fullName: true } },
            submission: { select: { evidence: true, milestone: { select: { title: true } }, project: { select: { title: true } } } },
          },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      reason: r.reason,
      resolution: r.resolution,
      createdAt: r.createdAt,
      student: { fullName: r.enrollment.user.fullName },
      mentor: { fullName: r.review.reviewer.fullName },
      trackTitle: r.enrollment.track.title,
      milestoneTitle: r.review.submission.milestone?.title ?? r.review.submission.project?.title ?? '',
      review: { feedback: r.review.feedback, scorePercent: r.review.scorePercent, criticalMet: r.review.criticalMet, scores: r.review.scores },
      evidence: r.review.submission.evidence,
    }));
  }

  async resolveAppeal(input: { appealId: string; actorId: string; resolve: ResolveGuidanceAppealInput; now: Date }) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'RESOLVED'>> => {
      const found = await tx.guidanceReviewAppeal.findUnique({
        where: { id: input.appealId },
        select: {
          enrollmentId: true,
          reviewId: true,
          review: {
            select: {
              reviewer: { select: { id: true } },
              submission: {
                select: { id: true, milestoneId: true, projectId: true, milestone: { select: { title: true } }, project: { select: { title: true } } },
              },
            },
          },
        },
      });
      if (!found) return { ok: false, reason: 'NOT_FOUND' };
      const enrollment = (await lockEnrollment(tx, found.enrollmentId))!;
      const rows = await tx.$queryRaw<{ status: string }[]>`
        SELECT status::text AS status FROM guidance_review_appeals WHERE id = ${input.appealId}::uuid FOR UPDATE`;
      if (rows[0]?.status !== 'OPEN') return { ok: false, reason: 'RESOLVED' };
      const overturned = input.resolve.decision === 'OVERTURNED';
      await tx.guidanceReviewAppeal.update({
        where: { id: input.appealId },
        data: { status: input.resolve.decision, resolution: input.resolve.resolution, resolvedById: input.actorId, resolvedAt: input.now },
      });
      const { milestoneId, projectId } = found.review.submission;
      const title = found.review.submission.milestone?.title ?? found.review.submission.project?.title ?? '';
      if (overturned && projectId) {
        // خطأ في مراجعة المشروع: التنفيذ يُعدّ مقبولاً بلا دورة إعادة تسليم (ملحق ب).
        const project = await lockProjectInTx(tx, { id: projectId });
        if (project?.status === 'CHANGES_REQUESTED') await acceptProjectInTx(tx, project, input.now);
      }
      if (overturned && milestoneId) {
        // خطأ في المراجعة: التسليم يُعدّ مجتازاً، ولا تُحتسب المحاولة على الطالب.
        const progress = await lockProgress(tx, enrollment.id, milestoneId);
        if (progress && progress.status !== 'PASSED') {
          await transitionInTx(tx, {
            progressId: progress.id,
            from: progress.status,
            to: 'PASSED',
            kind: 'appeal-overturned',
            actorId: input.actorId,
            note: input.resolve.resolution,
            data: { passedAt: input.now },
          });
          await recordSkillEvidence(tx, {
            enrollmentId: enrollment.id,
            trackVersionId: enrollment.trackVersionId,
            milestoneId,
            submissionId: found.review.submission.id,
            reviewId: found.reviewId,
            scorePercent: null,
          });
          await unlockNextInTx(tx, enrollment.id, input.actorId);
        }
      }
      await tx.guidanceAudit.create({
        data: {
          actorId: input.actorId,
          action: overturned ? 'appeal.overturn' : 'appeal.uphold',
          entityType: 'GuidanceReviewAppeal',
          entityId: input.appealId,
          reason: input.resolve.resolution,
        },
      });
      const notices: Notices = [
        {
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: overturned ? `قُبل اعتراضك ${projectId ? 'وقُبل تنفيذ' : 'واجتزت'} «${title}»` : `بُتّ في اعتراضك على «${title}»`,
          message: input.resolve.resolution,
          data: { enrollmentId: enrollment.id, ...(milestoneId ? { milestoneId } : { projectId }) },
          dedupeKey: `guidance-appeal:${input.appealId}:resolved:${enrollment.userId}`,
        },
        {
          userId: found.review.reviewer.id,
          type: 'SYSTEM',
          title: overturned ? 'قُبل اعتراض على مراجعتك' : 'أُبقي تقييمك بعد الاعتراض',
          message: input.resolve.resolution,
          data: { enrollmentId: enrollment.id, appealId: input.appealId },
          dedupeKey: `guidance-appeal:${input.appealId}:resolved:${found.review.reviewer.id}`,
        },
      ];
      return { ok: true, notices: await writeNotices(tx, notices) };
    });
  }
}
