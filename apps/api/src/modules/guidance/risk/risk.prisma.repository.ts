import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { GuidanceRiskSeverity, GuidanceRiskStatus } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { assignedMentorUser, lockEnrollment, writeNotices } from '../journey/journey.prisma.repository';
import { STUDENT_NUDGE, defaultFollowUp, type RiskEvidence, type RiskFacts } from './risk-rules';
import type {
  Fail,
  GuidanceRiskRepository,
  Notices,
  RecordResult,
  RecordedFlag,
  RiskActionFail,
  RiskActor,
  RiskCandidate,
  RiskFlagRow,
} from './risk.repository';

type Tx = Prisma.TransactionClient;

const ROW_SELECT = {
  id: true,
  enrollmentId: true,
  type: true,
  severity: true,
  status: true,
  reason: true,
  evidence: true,
  followUpAt: true,
  followUpNote: true,
  intervention: true,
  resolutionNote: true,
  resolvedAt: true,
  createdAt: true,
  resolvedBy: { select: { fullName: true } },
  enrollment: {
    select: {
      user: { select: { fullName: true } },
      track: { select: { title: true } },
      assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { user: { select: { fullName: true } } } } } },
    },
  },
} satisfies Prisma.GuidanceRiskFlagSelect;

type Row = Prisma.GuidanceRiskFlagGetPayload<{ select: typeof ROW_SELECT }>;

const toRow = ({ enrollment, evidence, ...rest }: Row): RiskFlagRow => ({
  ...rest,
  evidence: evidence as unknown as RiskEvidence[],
  student: enrollment.user,
  trackTitle: enrollment.track.title,
  mentor: enrollment.assignments[0]?.mentor.user ?? null,
});

/** صفّ التنبيه مقفلاً — بعد قفل اشتراكه. */
async function lockFlag(tx: Tx, flagId: string): Promise<{ id: string; status: GuidanceRiskStatus } | undefined> {
  const rows = await tx.$queryRaw<{ id: string; status: GuidanceRiskStatus }[]>`
    SELECT id, status::text AS status FROM guidance_risk_flags WHERE id = ${flagId}::uuid FOR UPDATE`;
  return rows[0];
}

const latest = (...dates: (Date | null | undefined)[]): Date | null => {
  const times = dates.filter((d): d is Date => d instanceof Date).map((d) => d.getTime());
  return times.length > 0 ? new Date(Math.max(...times)) : null;
};

const RANK: Record<GuidanceRiskSeverity, number> = { ATTENTION: 1, HIGH: 2 };

@Injectable()
export class GuidanceRiskPrismaRepository implements GuidanceRiskRepository {
  constructor(private readonly prisma: PrismaService) {}

  async candidates(input: { now: Date; after: string | null; take: number }): Promise<RiskCandidate[]> {
    const rows = await this.prisma.guidanceEnrollment.findMany({
      // الفترات المجمّدة خارج الفحص: النشط داخل مدته وحده.
      where: { status: 'ACTIVE', OR: [{ endsAt: null }, { endsAt: { gt: input.now } }] },
      orderBy: { id: 'asc' },
      take: input.take,
      ...(input.after ? { cursor: { id: input.after }, skip: 1 } : {}),
      select: {
        id: true,
        startsAt: true,
        progress: {
          where: { inPlan: true },
          select: {
            milestoneId: true,
            status: true,
            attemptsUsed: true,
            attemptsAllowed: true,
            startedAt: true,
            milestone: { select: { title: true, estimatedHours: true } },
          },
        },
        submissions: {
          orderBy: { submittedAt: 'asc' },
          select: { kind: true, milestoneId: true, status: true, submittedAt: true, review: { select: { decision: true } } },
        },
        sessions: {
          where: { status: { in: ['STUDENT_NO_SHOW', 'COMPLETED'] } },
          select: { id: true, status: true, startAt: true, endAt: true },
        },
        // سؤال الطالب ومتابعته نشاط منه؛ ردّ المرشد ليس كذلك.
        inquiries: {
          select: { messages: { where: { kind: { in: ['QUESTION', 'FOLLOW_UP'] } }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
        },
        appeals: { where: { status: 'OPEN' }, select: { id: true } },
        project: { select: { id: true, status: true, dueAt: true } },
      },
    });
    return rows.map((e) => {
      const facts: RiskFacts = {
        startsAt: e.startsAt,
        lastActivityAt: latest(
          ...e.progress.map((p) => p.startedAt),
          ...e.submissions.map((s) => s.submittedAt),
          ...e.sessions.filter((s) => s.status === 'COMPLETED').map((s) => s.endAt),
          ...e.inquiries.map((i) => i.messages[0]?.createdAt),
        ),
        pendingReviews: e.submissions.filter((s) => s.status === 'SUBMITTED').length,
        openAppeals: e.appeals.length,
        milestones: e.progress.map((p) => {
          const attempts = e.submissions.filter((s) => s.kind === 'MILESTONE' && s.milestoneId === p.milestoneId);
          const first = attempts[0];
          const decision = first?.review?.decision;
          return {
            milestoneId: p.milestoneId,
            title: p.milestone.title,
            status: p.status,
            failedReviews: attempts.filter((s) => s.review?.decision === 'CHANGES_REQUESTED').length,
            attemptsUsed: p.attemptsUsed,
            attemptsAllowed: p.attemptsAllowed,
            estimatedHours: p.milestone.estimatedHours,
            startedAt: p.startedAt,
            firstSubmittedAt: first?.submittedAt ?? null,
            firstDecision: decision === 'PASSED' || decision === 'CHANGES_REQUESTED' ? decision : null,
          };
        }),
        missedSessions: e.sessions.filter((s) => s.status === 'STUDENT_NO_SHOW').map((s) => ({ id: s.id, startAt: s.startAt })),
        project: e.project,
      };
      return { enrollmentId: e.id, facts };
    });
  }

  async record(input: Parameters<GuidanceRiskRepository['record']>[0]): Promise<RecordResult> {
    const empty: RecordResult = { opened: [], escalated: [], notices: [] };
    if (input.signals.length === 0) return empty;
    return this.prisma.$transaction(async (tx): Promise<RecordResult> => {
      // تحت قفل الاشتراك: فحصان متزامنان لا يفتحان تنبيهين للحدث نفسه، والاشتراك ما زال نشطاً.
      const enrollment = await lockEnrollment(tx, input.enrollmentId);
      if (!enrollment || enrollment.status !== 'ACTIVE') return empty;
      const [student, mentorUserId, existing] = await Promise.all([
        tx.user.findUniqueOrThrow({ where: { id: enrollment.userId }, select: { fullName: true } }),
        assignedMentorUser(tx, input.enrollmentId),
        tx.guidanceRiskFlag.findMany({
          where: { enrollmentId: input.enrollmentId },
          select: { id: true, type: true, severity: true, status: true, dedupeKey: true },
        }),
      ]);
      const opened: RecordedFlag[] = [];
      const escalated: RecordedFlag[] = [];
      const notices: Notices = [];
      for (const signal of input.signals) {
        const open = existing.find((f) => f.status === 'OPEN' && f.type === signal.type);
        const evidence = signal.evidence as unknown as Prisma.InputJsonValue;
        if (open) {
          // الحدث المتكرر يحدّث التنبيه القائم: سببه ودليله الآن، ودرجته لا تنخفض بفحص.
          const raised = RANK[signal.severity] > RANK[open.severity];
          // والتنبيه يحمل مفتاح آخر حدث غطّاه: إغلاقه يغلق ذلك الحدث فلا يُفتح له تنبيه بعده.
          const keyFree = !existing.some((f) => f.id !== open.id && f.dedupeKey === signal.dedupeKey);
          await tx.guidanceRiskFlag.update({
            where: { id: open.id },
            data: {
              reason: signal.reason,
              evidence,
              ...(keyFree ? { dedupeKey: signal.dedupeKey } : {}),
              ...(raised ? { severity: signal.severity } : {}),
            },
          });
          if (raised) escalated.push({ flagId: open.id, type: signal.type, severity: signal.severity, reason: signal.reason, student });
          continue;
        }
        // حدثٌ أُغلق تنبيهه لا يولّد تنبيهاً ثانياً.
        if (existing.some((f) => f.dedupeKey === signal.dedupeKey)) continue;
        const flag = await tx.guidanceRiskFlag.create({
          data: {
            enrollmentId: input.enrollmentId,
            type: signal.type,
            severity: signal.severity,
            reason: signal.reason,
            evidence,
            dedupeKey: signal.dedupeKey,
            followUpAt: defaultFollowUp(input.now),
          },
          select: { id: true },
        });
        opened.push({ flagId: flag.id, type: signal.type, severity: signal.severity, reason: signal.reason, student });
        const data = { enrollmentId: input.enrollmentId, riskFlagId: flag.id };
        if (mentorUserId) {
          notices.push({
            userId: mentorUserId,
            type: 'SYSTEM',
            title: 'طالبك يحتاج متابعة',
            message: `${student.fullName}: ${signal.reason}`,
            data,
            dedupeKey: `guidance-risk:${flag.id}:owner:${mentorUserId}`,
          });
        }
        // الطالب تصله خطوة مساعدة بلا تسمية ولا درجة.
        const nudge = STUDENT_NUDGE[signal.type];
        notices.push({
          userId: enrollment.userId,
          type: 'SYSTEM',
          title: nudge.title,
          message: nudge.message,
          data: { enrollmentId: input.enrollmentId },
          dedupeKey: `guidance-risk:${flag.id}:student`,
        });
      }
      return { opened, escalated, notices: await writeNotices(tx, notices) };
    });
  }

  async mentorList(mentorUserId: string): Promise<RiskFlagRow[]> {
    const mine = { enrollment: { assignments: { some: { status: 'ACTIVE' as const, mentor: { userId: mentorUserId } } } } };
    const [open, resolved] = await Promise.all([
      this.prisma.guidanceRiskFlag.findMany({ where: { status: 'OPEN', ...mine }, orderBy: { createdAt: 'asc' }, take: 200, select: ROW_SELECT }),
      this.prisma.guidanceRiskFlag.findMany({ where: { status: 'RESOLVED', ...mine }, orderBy: { resolvedAt: 'desc' }, take: 20, select: ROW_SELECT }),
    ]);
    return [...open, ...resolved].map(toRow);
  }

  async adminList(): Promise<RiskFlagRow[]> {
    const [open, resolved] = await Promise.all([
      this.prisma.guidanceRiskFlag.findMany({ where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 300, select: ROW_SELECT }),
      this.prisma.guidanceRiskFlag.findMany({ where: { status: 'RESOLVED' }, orderBy: { resolvedAt: 'desc' }, take: 100, select: ROW_SELECT }),
    ]);
    return [...open, ...resolved].map(toRow);
  }

  /** التنبيه مقفلاً لمن يملك إجراءه: الأدمن، أو مرشد الاشتراك المعيَّن الآن. */
  private async owned(tx: Tx, flagId: string, actor: RiskActor): Promise<{ id: string } | Fail<RiskActionFail>> {
    const found = await tx.guidanceRiskFlag.findUnique({ where: { id: flagId }, select: { enrollmentId: true } });
    if (!found) return { ok: false, reason: 'NOT_FOUND' };
    await lockEnrollment(tx, found.enrollmentId);
    if (!actor.admin && (await assignedMentorUser(tx, found.enrollmentId)) !== actor.id) return { ok: false, reason: 'NOT_FOUND' };
    const flag = await lockFlag(tx, flagId);
    if (!flag) return { ok: false, reason: 'NOT_FOUND' };
    return flag.status === 'OPEN' ? { id: flag.id } : { ok: false, reason: 'RESOLVED' };
  }

  async resolve(input: Parameters<GuidanceRiskRepository['resolve']>[0]) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true } | Fail<RiskActionFail>> => {
      const flag = await this.owned(tx, input.flagId, input.actor);
      if ('ok' in flag) return flag;
      await tx.guidanceRiskFlag.update({
        where: { id: flag.id },
        data: { status: 'RESOLVED', intervention: input.intervention, resolutionNote: input.note, resolvedById: input.actor.id, resolvedAt: input.now },
      });
      return { ok: true };
    });
  }

  async followUp(input: Parameters<GuidanceRiskRepository['followUp']>[0]) {
    return this.prisma.$transaction(async (tx): Promise<{ ok: true } | Fail<RiskActionFail>> => {
      const flag = await this.owned(tx, input.flagId, input.actor);
      if ('ok' in flag) return flag;
      await tx.guidanceRiskFlag.update({ where: { id: flag.id }, data: { followUpAt: input.followUpAt, followUpNote: input.note } });
      return { ok: true };
    });
  }
}
