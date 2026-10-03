import { Inject, Injectable } from '@nestjs/common';
import { parseGuidanceHolidays } from '@etra/validators';
import { SettingsService } from '../../settings/settings.service';
import { clockView, escalationThreshold } from '../inquiries/inquiry-rules';
import { seatState } from '../packages/package-rules';
import { loadState, percent, riskSummary, sessionCost } from './overview-rules';
import { GUIDANCE_OVERVIEW_REPOSITORY, type GuidanceOverviewRepository } from './overview.repository';

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** نافذة «ما قُدّم»: آخر ثلاثين يوماً. */
export const OVERVIEW_WINDOW_DAYS = 30;

/**
 * لوحة الإدارة لإرشاد إترا (§34): السعة، وما ينتظر قراراً، والتعثّر، ومستوى الخدمة، وحجم ما
 * قُدّم في آخر ثلاثين يوماً وتكلفته التقديرية. قراءة من جداول الرحلة القائمة.
 */
@Injectable()
export class GuidanceOverviewService {
  constructor(
    @Inject(GUIDANCE_OVERVIEW_REPOSITORY) private readonly repo: GuidanceOverviewRepository,
    private readonly settings: SettingsService,
  ) {}

  async overview() {
    const now = new Date();
    const [data, holidayList, hourRate] = await Promise.all([
      this.repo.overview({ now, since: new Date(now.getTime() - OVERVIEW_WINDOW_DAYS * DAY) }),
      this.settings.get('guidance.sla.holidays'),
      this.settings.get('guidance.cost.sessionHourRate'),
    ]);
    const holidays = new Set(parseGuidanceHolidays(holidayList));
    const clocks = data.waitingInquiries.flatMap((q) => {
      const view = clockView(q, now, holidays);
      return view ? [{ overdue: view.overdue, near: !view.overdue && view.remainingMinutes <= escalationThreshold(q.slaMinutes) }] : [];
    });
    const active = data.mentors.filter((m) => m.status === 'ACTIVE');
    const risk = riskSummary(data.risks);

    return {
      generatedAt: now,
      windowDays: OVERVIEW_WINDOW_DAYS,
      enrollments: data.enrollments,
      attention: {
        awaitingMatch: data.awaitingMatch,
        openAppeals: data.openAppeals,
        pendingReviews: data.pendingReviews,
        oldestReviewHours: data.oldestPendingReviewAt ? Math.max(0, Math.floor((now.getTime() - data.oldestPendingReviewAt.getTime()) / HOUR)) : null,
      },
      capacity: {
        tracks: data.tracks.map((t) => ({ ...t, seats: seatState(t.capacity, t.used) })),
        mentors: data.mentors.map((m) => ({ ...m, state: loadState(m.load, m.maxActive) })),
        // سعة المرشدين المتاحين للتعيين الآن.
        mentorLoad: active.reduce((sum, m) => sum + m.load, 0),
        mentorMax: active.reduce((sum, m) => sum + m.maxActive, 0),
      },
      risk: { ...risk, followUpDue: data.riskFollowUpDue },
      sla: {
        waiting: clocks.length,
        near: clocks.filter((c) => c.near).length,
        overdue: clocks.filter((c) => c.overdue).length,
        answered: data.answered,
        // «غير مقاس» حين لا إجابات في النافذة — لا ١٠٠٪ بلا بيانات.
        withinSlaPercent: percent(data.answered - data.answeredLate, data.answered),
      },
      service: {
        sessions: data.sessions,
        reviews: data.reviews,
        replies: data.replies,
        certificates: data.certificates,
        sales: data.sales,
      },
      cost: {
        sessionHourRate: hourRate > 0 ? hourRate : null,
        sessions: sessionCost(data.sessions.minutes, hourRate),
      },
    };
  }
}
