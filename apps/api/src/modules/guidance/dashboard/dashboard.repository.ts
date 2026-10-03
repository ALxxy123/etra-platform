import type { GuidanceEnrollmentStatus, GuidancePackageTier } from '@etra/validators';
import type { InquiryClock } from '../inquiries/inquiry-rules';
import type { MentorFacts, StudentFacts } from './dashboard-rules';

export const GUIDANCE_DASHBOARD_REPOSITORY = Symbol('GUIDANCE_DASHBOARD_REPOSITORY');

export interface Balance {
  granted: number;
  available: number;
}

export interface StudentDashboardData {
  enrollmentId: string;
  userId: string;
  status: GuidanceEnrollmentStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  trackTitle: string;
  package: { name: string; tier: GuidancePackageTier };
  mentor: { fullName: string } | null;
  facts: StudentFacts;
  session: { id: string; startAt: Date; endAt: Date; purpose: string; meetingUrl: string | null } | null;
  /** آخر ما راجعه المرشد — التغذية الراجعة الجديدة. */
  feedback: { reviewId: string; decision: string; createdAt: Date; kind: string; title: string; milestoneId: string | null }[];
  balances: { sessions: Balance | null; cycles: Balance | null };
  skills: { measured: number; total: number };
}

export interface MentorStudentData {
  enrollmentId: string;
  student: { fullName: string };
  trackTitle: string;
  endsAt: Date | null;
  /** الوقائع بلا الأسئلة — عدّادها يُحسب في الخدمة بساعات العمل والإجازات. */
  facts: Omit<MentorFacts, 'inquiries'>;
  waitingInquiries: (InquiryClock & { id: string; subject: string })[];
}

export interface MentorSessionToday {
  id: string;
  enrollmentId: string;
  student: { fullName: string };
  startAt: Date;
  endAt: Date;
  purpose: string;
}

export interface GuidanceDashboardRepository {
  student(enrollmentId: string): Promise<StudentDashboardData | null>;
  mentorStudents(mentorUserId: string, now: Date): Promise<MentorStudentData[]>;
  mentorSessions(mentorUserId: string, from: Date, to: Date): Promise<MentorSessionToday[]>;
}
