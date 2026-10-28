import { Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { GuidanceAccessService } from '../core/guidance-access.service';
import { parseGuidanceHolidays } from '@etra/validators';
import { SettingsService } from '../../settings/settings.service';
import { clockView, escalationThreshold } from '../inquiries/inquiry-rules';
import { daysLeft, mentorTasks, sortMentorTasks, studentNextAction } from './dashboard-rules';
import { GUIDANCE_DASHBOARD_REPOSITORY, type GuidanceDashboardRepository } from './dashboard.repository';

const HOUR = 3_600_000;
/** الرياض بلا توقيت صيفي: UTC+3 دائماً. */
const RIYADH_OFFSET = 3 * HOUR;
const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? '';

/** حدّا «اليوم» بتوقيت الرياض للحظة معطاة. */
export function riyadhDayBounds(now: Date): { from: Date; to: Date } {
  const local = now.getTime() + RIYADH_OFFSET;
  const start = local - (local % (24 * HOUR)) - RIYADH_OFFSET;
  return { from: new Date(start), to: new Date(start + 24 * HOUR) };
}

/**
 * لوحتا الطالب والمرشد (§34): الطالب يرى إجراءه التالي وسبب أي انتظار، والمرشد يبدأ
 * بطابور ما ينتظره مرتّباً بالأقدم. قراءة فقط — كل قرار يبقى في وحدته.
 */
@Injectable()
export class GuidanceDashboardService {
  constructor(
    @Inject(GUIDANCE_DASHBOARD_REPOSITORY) private readonly repo: GuidanceDashboardRepository,
    private readonly settings: SettingsService,
    @Optional() private readonly access?: GuidanceAccessService,
  ) {}

  async student(userId: string, enrollmentId: string) {
    const data = await this.repo.student(enrollmentId);
    if (!data || data.userId !== userId) throw new NotFoundException('الاشتراك غير موجود');
    const now = new Date();
    const { milestones } = data.facts;
    const current = milestones.find((m) => m.status !== 'PASSED' && m.status !== 'LOCKED') ?? null;
    return {
      enrollmentId: data.enrollmentId,
      status: data.status,
      trackTitle: data.trackTitle,
      package: data.package,
      // الطالب يرى الاسم الأول لمرشده فقط.
      mentor: data.mentor ? firstName(data.mentor.fullName) : null,
      next: studentNextAction(data.facts),
      current: current ? { milestoneId: current.milestoneId, title: current.title, status: current.status } : null,
      progress: { passed: milestones.filter((m) => m.status === 'PASSED').length, total: milestones.length },
      session: data.session,
      feedback: data.feedback,
      duration: { startsAt: data.startsAt, endsAt: data.endsAt, daysLeft: daysLeft(data.endsAt, now) },
      balances: data.balances,
      skills: data.skills,
    };
  }

  async mentor(mentorUserId: string) {
    const now = new Date();
    const { from, to } = riyadhDayBounds(now);
    const [allStudents, allSessionsToday, holidayList] = await Promise.all([
      this.repo.mentorStudents(mentorUserId, now),
      this.repo.mentorSessions(mentorUserId, from, to),
      this.settings.get('guidance.sla.holidays'),
    ]);
    const actor = { id: mentorUserId, role: 'MENTOR' };
    const students = this.access ? await this.access.filterEnrollmentRows(actor, allStudents) : allStudents;
    const sessionsToday = this.access ? await this.access.filterEnrollmentRows(actor, allSessionsToday) : allSessionsToday;
    const holidays = new Set(parseGuidanceHolidays(holidayList));
    /** أسئلة الطالب التي عند المرشد بعدّادها الآن — بساعات العمل والإجازات المسجّلة. */
    const inquiriesOf = (s: (typeof students)[number]) =>
      s.waitingInquiries.flatMap((q) => {
        const view = clockView(q, now, holidays);
        if (!view || !q.cycleStartedAt) return [];
        return [
          {
            id: q.id,
            subject: q.subject,
            since: q.cycleStartedAt,
            remainingMinutes: view.remainingMinutes,
            urgent: view.remainingMinutes <= escalationThreshold(q.slaMinutes),
          },
        ];
      });
    const tasks = sortMentorTasks(
      students.flatMap((s) =>
        mentorTasks({ ...s.facts, inquiries: inquiriesOf(s) }).map((task) => ({
          ...task,
          enrollmentId: s.enrollmentId,
          student: s.student,
          trackTitle: s.trackTitle,
          waitingHours: Math.max(0, Math.floor((now.getTime() - task.since.getTime()) / HOUR)),
        })),
      ),
    );
    return {
      workload: {
        students: students.length,
        pendingReviews: tasks.filter((t) => t.type === 'REVIEW').length,
        openQuestions: tasks.filter((t) => t.type === 'QUESTION').length,
        openRisks: tasks.filter((t) => t.type === 'RISK').length,
        tasks: tasks.length,
        sessionsToday: sessionsToday.length,
      },
      tasks,
      sessionsToday,
    };
  }
}
