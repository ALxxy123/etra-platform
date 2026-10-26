import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { PAID_LIVE_STATUSES } from '../packages/package-rules';
import type { GuidanceOverviewRepository, OverviewData } from './overview.repository';

/** مرشد الاشتراك المعيَّن الآن — لتوزيع ما ينتظر على المرشدين. */
const OWNER = { enrollment: { select: { assignments: { where: { status: 'ACTIVE' as const }, take: 1, select: { mentorId: true } } } } };
const ownerOf = (row: { enrollment: { assignments: { mentorId: string }[] } }) => row.enrollment.assignments[0]?.mentorId ?? null;

function tally(rows: { enrollment: { assignments: { mentorId: string }[] } }[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const mentorId = ownerOf(row);
    if (mentorId) counts.set(mentorId, (counts.get(mentorId) ?? 0) + 1);
  }
  return counts;
}

@Injectable()
export class GuidanceOverviewPrismaRepository implements GuidanceOverviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  async overview({ now, since }: { now: Date; since: Date }): Promise<OverviewData> {
    const live = { status: { in: [...PAID_LIVE_STATUSES] } };
    const [
      enrollments,
      tracks,
      mentors,
      openAppeals,
      pending,
      risks,
      riskFollowUpDue,
      openRisks,
      waitingInquiries,
      answered,
      answeredLate,
      sessionRows,
      studentNoShows,
      mentorNoShows,
      reviews,
      replies,
      sales,
      certificates,
    ] = await Promise.all([
      this.prisma.guidanceEnrollment.groupBy({ by: ['status'], where: { paidAt: { not: null } }, _count: { _all: true } }),
      this.prisma.guidanceTrack.findMany({
        where: { deletedAt: null, versions: { some: { status: 'PUBLISHED' } } },
        orderBy: { title: 'asc' },
        select: {
          id: true,
          title: true,
          enrollmentCapacity: true,
          _count: {
            select: {
              // المقعد مشغول: اشتراك مدفوع حيّ، أو محاولة دفع لم تنتهِ مهلتها — كما يحسبه البيع.
              enrollments: { where: { OR: [live, { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: now } }] } },
              waitlist: { where: { status: 'WAITING' } },
            },
          },
        },
      }),
      this.prisma.guidanceMentor.findMany({
        where: { status: { not: 'RETIRED' } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          status: true,
          maxActive: true,
          user: { select: { fullName: true } },
          _count: { select: { assignments: { where: { status: 'ACTIVE', enrollment: live } } } },
        },
      }),
      this.prisma.guidanceReviewAppeal.count({ where: { status: 'OPEN' } }),
      this.prisma.guidanceSubmission.findMany({ where: { status: 'SUBMITTED' }, orderBy: { submittedAt: 'asc' }, take: 2000, select: { submittedAt: true, ...OWNER } }),
      this.prisma.guidanceRiskFlag.groupBy({ by: ['type', 'severity'], where: { status: 'OPEN' }, _count: { _all: true } }),
      this.prisma.guidanceRiskFlag.count({ where: { status: 'OPEN', followUpAt: { lte: now } } }),
      this.prisma.guidanceRiskFlag.findMany({ where: { status: 'OPEN' }, take: 2000, select: OWNER }),
      this.prisma.guidanceInquiry.findMany({
        where: { status: 'WAITING_MENTOR' },
        take: 2000,
        select: {
          status: true,
          slaMinutes: true,
          cycleStartedAt: true,
          cycleElapsedMinutes: true,
          firstReplyAt: true,
          firstResponseMinutes: true,
          escalatedAt: true,
          breachedAt: true,
          ...OWNER,
        },
      }),
      this.prisma.guidanceInquiry.count({ where: { firstReplyAt: { gte: since } } }),
      this.prisma.guidanceInquiry.count({ where: { firstReplyAt: { gte: since }, breachedAt: { not: null } } }),
      this.prisma.guidanceSession.findMany({ where: { status: 'COMPLETED', endAt: { gte: since, lte: now } }, take: 5000, select: { startAt: true, endAt: true } }),
      this.prisma.guidanceSession.count({ where: { status: 'STUDENT_NO_SHOW', endAt: { gte: since, lte: now } } }),
      this.prisma.guidanceSession.count({ where: { status: 'MENTOR_NO_SHOW', endAt: { gte: since, lte: now } } }),
      this.prisma.guidanceReview.count({ where: { createdAt: { gte: since } } }),
      this.prisma.guidanceInquiryMessage.count({ where: { kind: 'REPLY', createdAt: { gte: since } } }),
      this.prisma.guidanceEnrollment.aggregate({ where: { paidAt: { gte: since } }, _count: { _all: true }, _sum: { price: true } }),
      this.prisma.guidanceCertificate.count({ where: { issuedAt: { gte: since }, revokedAt: null } }),
    ]);

    const reviewsBy = tally(pending);
    const questionsBy = tally(waitingInquiries);
    const risksBy = tally(openRisks);
    return {
      enrollments: enrollments.map((e) => ({ status: e.status, count: e._count._all })),
      tracks: tracks.map((t) => ({ id: t.id, title: t.title, capacity: t.enrollmentCapacity, used: t._count.enrollments, waiting: t._count.waitlist })),
      mentors: mentors.map((m) => ({
        id: m.id,
        fullName: m.user.fullName,
        status: m.status,
        load: m._count.assignments,
        maxActive: m.maxActive,
        pendingReviews: reviewsBy.get(m.id) ?? 0,
        openQuestions: questionsBy.get(m.id) ?? 0,
        openRisks: risksBy.get(m.id) ?? 0,
      })),
      awaitingMatch: enrollments.find((e) => e.status === 'PENDING_MATCH')?._count._all ?? 0,
      openAppeals,
      pendingReviews: pending.length,
      oldestPendingReviewAt: pending[0]?.submittedAt ?? null,
      risks: risks.map((r) => ({ type: r.type, severity: r.severity, count: r._count._all })),
      riskFollowUpDue,
      waitingInquiries: waitingInquiries.map(({ enrollment: _enrollment, ...clock }) => clock),
      answered,
      answeredLate,
      sessions: {
        completed: sessionRows.length,
        minutes: Math.round(sessionRows.reduce((sum, s) => sum + (s.endAt.getTime() - s.startAt.getTime()) / 60_000, 0)),
        studentNoShows,
        mentorNoShows,
      },
      reviews,
      replies,
      sales: { count: sales._count._all, revenue: Number(sales._sum.price ?? 0) },
      certificates,
    };
  }
}
