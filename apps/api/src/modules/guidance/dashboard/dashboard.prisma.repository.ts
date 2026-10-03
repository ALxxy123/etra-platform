import { Injectable } from '@nestjs/common';
import { GUIDANCE_PROJECT_CYCLES_KEY } from '@etra/validators';
import { PrismaService } from '../../../database/prisma/prisma.service';
import type {
  Balance,
  GuidanceDashboardRepository,
  MentorSessionToday,
  MentorStudentData,
  StudentDashboardData,
} from './dashboard.repository';

const SESSIONS_KEY = 'mentor.sessions.total';

type BalanceRow = { key: string; granted: number; reserved: number; consumed: number };
const balanceOf = (rows: BalanceRow[], key: string): Balance | null => {
  const row = rows.find((b) => b.key === key);
  return row ? { granted: row.granted, available: row.granted - row.reserved - row.consumed } : null;
};

type Titled = { milestone: { title: string } | null; challenge: { title: string } | null; project: { title: string } | null };
const titleOf = (s: Titled) => s.milestone?.title ?? s.project?.title ?? s.challenge?.title ?? '';

/** قراءة فقط: يجمع ما تعرضه لوحة الطالب وطابور المرشد من جداول الرحلة القائمة — لا حالة خاصة به. */
@Injectable()
export class GuidanceDashboardPrismaRepository implements GuidanceDashboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  async student(enrollmentId: string): Promise<StudentDashboardData | null> {
    const e = await this.prisma.guidanceEnrollment.findUnique({
      where: { id: enrollmentId },
      select: {
        id: true,
        userId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        trackVersionId: true,
        track: { select: { title: true } },
        package: { select: { name: true, tier: true } },
        assignments: { where: { status: 'ACTIVE' }, take: 1, select: { mentor: { select: { user: { select: { fullName: true } } } } } },
        sessions: {
          where: { OR: [{ status: 'BOOKED' }, { purpose: 'DIAGNOSIS', status: 'COMPLETED' }] },
          orderBy: { startAt: 'asc' },
          select: { id: true, status: true, purpose: true, startAt: true, endAt: true, slot: { select: { meetingUrl: true } } },
        },
        submissions: { where: { kind: { in: ['BASELINE', 'PROJECT'] } }, select: { kind: true, status: true } },
        plans: { select: { status: true } },
        progress: {
          where: { inPlan: true },
          orderBy: { position: 'asc' },
          select: { milestoneId: true, status: true, attemptsUsed: true, attemptsAllowed: true, milestone: { select: { title: true, isRequired: true } } },
        },
        project: { select: { status: true, requiresDesign: true } },
        appeals: { where: { status: 'OPEN' }, select: { id: true } },
        finalAssessment: { select: { id: true } },
        certificate: { select: { revokedAt: true } },
        inquiries: { where: { status: 'WAITING_STUDENT' }, orderBy: { updatedAt: 'asc' }, take: 1, select: { id: true, subject: true } },
        balances: { where: { key: { in: [SESSIONS_KEY, GUIDANCE_PROJECT_CYCLES_KEY] } }, select: { key: true, granted: true, reserved: true, consumed: true } },
        skillEvidence: { distinct: ['skillId'], select: { skillId: true } },
      },
    });
    if (!e) return null;
    const [baselineChallenges, totalSkills, reviews] = await Promise.all([
      this.prisma.guidanceChallenge.count({ where: { isBaseline: true, milestone: { versionId: e.trackVersionId } } }),
      this.prisma.guidanceTrackSkill.count({ where: { versionId: e.trackVersionId } }),
      this.prisma.guidanceReview.findMany({
        where: { submission: { enrollmentId: e.id } },
        orderBy: { createdAt: 'desc' },
        take: 3,
        select: {
          id: true,
          decision: true,
          createdAt: true,
          submission: {
            select: { kind: true, milestoneId: true, milestone: { select: { title: true } }, challenge: { select: { title: true } }, project: { select: { title: true } } },
          },
        },
      }),
    ]);
    const booked = e.sessions.find((s) => s.status === 'BOOKED') ?? null;
    const baseline = e.submissions.filter((s) => s.kind === 'BASELINE');
    const cycles = balanceOf(e.balances, GUIDANCE_PROJECT_CYCLES_KEY);
    return {
      enrollmentId: e.id,
      userId: e.userId,
      status: e.status,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      trackTitle: e.track.title,
      package: e.package,
      mentor: e.assignments[0]?.mentor.user ?? null,
      facts: {
        status: e.status,
        hasMentor: e.assignments.length > 0,
        bookedSession: booked ? { purpose: booked.purpose } : null,
        diagnosisDone: e.sessions.some((s) => s.purpose === 'DIAGNOSIS' && s.status === 'COMPLETED'),
        baseline: {
          exists: baselineChallenges > 0,
          submitted: baseline.length > 0,
          assessed: baseline.some((s) => s.status === 'REVIEWED'),
        },
        plans: e.plans.map((p) => p.status),
        milestones: e.progress.map((p) => ({
          milestoneId: p.milestoneId,
          title: p.milestone.title,
          isRequired: p.milestone.isRequired,
          status: p.status,
          attemptsUsed: p.attemptsUsed,
          attemptsAllowed: p.attemptsAllowed,
        })),
        project: e.project
          ? {
              status: e.project.status,
              requiresDesign: e.project.requiresDesign,
              cyclesAvailable: cycles?.available ?? 0,
              buildSubmissions: e.submissions.filter((s) => s.kind === 'PROJECT').length,
            }
          : null,
        openAppeals: e.appeals.length,
        assessed: Boolean(e.finalAssessment),
        certificate: e.certificate ? { revoked: e.certificate.revokedAt !== null } : null,
        inquiryAwaitingStudent: e.inquiries[0] ?? null,
      },
      session: booked
        ? { id: booked.id, startAt: booked.startAt, endAt: booked.endAt, purpose: booked.purpose, meetingUrl: booked.slot.meetingUrl }
        : null,
      feedback: reviews.map((r) => ({
        reviewId: r.id,
        decision: r.decision,
        createdAt: r.createdAt,
        kind: r.submission.kind,
        title: titleOf(r.submission),
        milestoneId: r.submission.milestoneId,
      })),
      balances: { sessions: balanceOf(e.balances, SESSIONS_KEY), cycles },
      skills: { measured: e.skillEvidence.length, total: totalSkills },
    };
  }

  async mentorStudents(mentorUserId: string, now: Date): Promise<MentorStudentData[]> {
    const rows = await this.prisma.guidanceMentorAssignment.findMany({
      // المكتمل والملغى خرجا من الطابور؛ المنتهي يبقى إن كان ينتظر تقييمه الختامي.
      where: { status: 'ACTIVE', mentor: { userId: mentorUserId }, enrollment: { status: { in: ['DIAGNOSIS', 'ACTIVE', 'EXPIRED'] } } },
      orderBy: { startedAt: 'asc' },
      take: 200,
      select: {
        enrollment: {
          select: {
            id: true,
            status: true,
            startsAt: true,
            endsAt: true,
            user: { select: { fullName: true } },
            track: { select: { title: true } },
            sessions: {
              where: { OR: [{ status: 'BOOKED', endAt: { lt: now } }, { purpose: 'DIAGNOSIS', status: 'COMPLETED' }] },
              select: { id: true, status: true, endAt: true, outcomeAt: true },
            },
            submissions: {
              where: { OR: [{ status: 'SUBMITTED' }, { kind: 'BASELINE' }] },
              select: {
                id: true,
                kind: true,
                status: true,
                submittedAt: true,
                milestone: { select: { title: true } },
                challenge: { select: { title: true } },
                project: { select: { title: true } },
                review: { select: { createdAt: true } },
              },
            },
            plans: { select: { status: true, changeRequest: true, updatedAt: true } },
            progress: {
              where: { inPlan: true },
              orderBy: { position: 'asc' },
              select: { status: true, attemptsUsed: true, attemptsAllowed: true, updatedAt: true, milestone: { select: { title: true, isRequired: true } } },
            },
            project: { select: { status: true, updatedAt: true } },
            appeals: { where: { status: 'OPEN' }, select: { id: true } },
            finalAssessment: { select: { id: true } },
            riskFlags: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' }, select: { id: true, reason: true, severity: true, followUpAt: true, createdAt: true } },
            inquiries: {
              where: { status: 'WAITING_MENTOR' },
              select: {
                id: true,
                subject: true,
                status: true,
                slaMinutes: true,
                cycleStartedAt: true,
                cycleElapsedMinutes: true,
                firstReplyAt: true,
                firstResponseMinutes: true,
                escalatedAt: true,
                breachedAt: true,
              },
            },
          },
        },
      },
    });
    return rows.map(({ enrollment: e }) => {
      const diagnosis = e.sessions.find((s) => s.status === 'COMPLETED');
      const assessed = e.submissions.find((s) => s.kind === 'BASELINE' && s.review);
      return {
        enrollmentId: e.id,
        student: e.user,
        trackTitle: e.track.title,
        endsAt: e.endsAt,
        waitingInquiries: e.inquiries,
        facts: {
          status: e.status,
          startsAt: e.startsAt,
          pending: e.submissions
            .filter((s) => s.status === 'SUBMITTED')
            .map((s) => ({ id: s.id, kind: s.kind, title: titleOf(s), submittedAt: s.submittedAt })),
          pastBooked: e.sessions.filter((s) => s.status === 'BOOKED').map((s) => ({ id: s.id, endAt: s.endAt })),
          diagnosisDoneAt: diagnosis ? (diagnosis.outcomeAt ?? diagnosis.endAt) : null,
          baselineAssessedAt: assessed?.review?.createdAt ?? null,
          plans: e.plans,
          milestones: e.progress.map((p) => ({
            title: p.milestone.title,
            isRequired: p.milestone.isRequired,
            status: p.status,
            attemptsUsed: p.attemptsUsed,
            attemptsAllowed: p.attemptsAllowed,
            updatedAt: p.updatedAt,
          })),
          project: e.project,
          openAppeals: e.appeals.length,
          assessed: Boolean(e.finalAssessment),
          risks: e.riskFlags.map((r) => ({ id: r.id, reason: r.reason, since: r.createdAt, urgent: r.severity === 'HIGH' || r.followUpAt <= now })),
        },
      };
    });
  }

  async mentorSessions(mentorUserId: string, from: Date, to: Date): Promise<MentorSessionToday[]> {
    const rows = await this.prisma.guidanceSession.findMany({
      where: { status: 'BOOKED', mentor: { userId: mentorUserId }, startAt: { gte: from, lt: to } },
      orderBy: { startAt: 'asc' },
      select: { id: true, enrollmentId: true, startAt: true, endAt: true, purpose: true, enrollment: { select: { user: { select: { fullName: true } } } } },
    });
    return rows.map((s) => ({ id: s.id, enrollmentId: s.enrollmentId, student: s.enrollment.user, startAt: s.startAt, endAt: s.endAt, purpose: s.purpose }));
  }
}
