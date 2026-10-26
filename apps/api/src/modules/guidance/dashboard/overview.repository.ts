import type { GuidanceEnrollmentStatus, GuidanceMentorStatus } from '@etra/validators';
import type { InquiryClock } from '../inquiries/inquiry-rules';
import type { RiskCount } from './overview-rules';

export const GUIDANCE_OVERVIEW_REPOSITORY = Symbol('GUIDANCE_OVERVIEW_REPOSITORY');

export interface OverviewData {
  enrollments: { status: GuidanceEnrollmentStatus; count: number }[];
  tracks: { id: string; title: string; capacity: number | null; used: number; waiting: number }[];
  mentors: {
    id: string;
    fullName: string;
    status: GuidanceMentorStatus;
    load: number;
    maxActive: number;
    pendingReviews: number;
    openQuestions: number;
    openRisks: number;
  }[];
  awaitingMatch: number;
  openAppeals: number;
  pendingReviews: number;
  oldestPendingReviewAt: Date | null;
  risks: RiskCount[];
  riskFollowUpDue: number;
  /** الأسئلة التي عند المرشدين الآن بعدّاداتها — التجاوز يُحسب في الخدمة بساعات العمل. */
  waitingInquiries: InquiryClock[];
  /** خلال النافذة: أسئلة أُجيبت أول مرة، وكم منها تجاوز مهلته. */
  answered: number;
  answeredLate: number;
  sessions: { completed: number; minutes: number; studentNoShows: number; mentorNoShows: number };
  reviews: number;
  replies: number;
  sales: { count: number; revenue: number };
  certificates: number;
}

export interface GuidanceOverviewRepository {
  overview(input: { now: Date; since: Date }): Promise<OverviewData>;
}
