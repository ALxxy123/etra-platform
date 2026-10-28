import type {
  AskGuidanceInquiryInput,
  GuidanceBusinessCalendarSnapshot,
  GuidanceEnrollmentStatus,
  GuidanceInquiryMessageKind,
  GuidanceMilestoneStatus,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';
import type { InquiryClock } from './inquiry-rules';

export const GUIDANCE_INQUIRIES_REPOSITORY = Symbol('GUIDANCE_INQUIRIES_REPOSITORY');

export type Notices = CreateNotificationParams[];
export type Fail<R extends string> = { ok: false; reason: R };

export interface InquiryRow extends InquiryClock {
  id: string;
  enrollmentId: string;
  subject: string;
  milestoneTitle: string | null;
  createdAt: Date;
  updatedAt: Date;
  student: { fullName: string };
  trackTitle: string;
}

export interface InquiryThread extends InquiryRow {
  userId: string;
  enrollmentStatus: GuidanceEnrollmentStatus;
  endsAt: Date | null;
  mentorUserId: string | null;
  mentor: { fullName: string } | null;
  messages: { id: string; kind: GuidanceInquiryMessageKind; body: string; createdAt: Date; authorId: string }[];
}

export interface StudentInquiries {
  enrollmentId: string;
  userId: string;
  status: GuidanceEnrollmentStatus;
  endsAt: Date | null;
  entitlementSnapshot: unknown;
  hasMentor: boolean;
  trackTitle: string;
  /** مراحل الخطة المفتوحة للطالب — يُسأل عنها. */
  milestones: { milestoneId: string; title: string; status: GuidanceMilestoneStatus }[];
  inquiries: InquiryRow[];
}

export type AskFail = 'NOT_FOUND' | 'NOT_ACTIVE' | 'EXPIRED' | 'NOT_INCLUDED' | 'NO_MENTOR' | 'MILESTONE_REQUIRED' | 'BAD_MILESTONE' | 'TOO_MANY';

export interface EscalationResult {
  kind: 'ESCALATE' | 'BREACH';
  inquiryId: string;
  subject: string;
  student: { fullName: string };
  mentorUserId: string | null;
  cycleStartedAt: Date;
}

export interface GuidanceInquiriesRepository {
  studentOverview(enrollmentId: string): Promise<StudentInquiries | null>;
  thread(inquiryId: string): Promise<InquiryThread | null>;

  ask(input: {
    userId: string;
    enrollmentId: string;
    question: AskGuidanceInquiryInput;
    businessCalendar?: GuidanceBusinessCalendarSnapshot;
    maxOpen: number;
    now: Date;
  }): Promise<{ ok: true; inquiryId: string; notices: Notices } | Fail<AskFail>>;
  studentMessage(input: {
    userId: string;
    inquiryId: string;
    body: string;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'CLOSED' | 'NOT_ACTIVE' | 'EXPIRED'>>;
  close(input: { userId: string; inquiryId: string; now: Date }): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'CLOSED'>>;

  mentorList(mentorUserId: string): Promise<InquiryRow[]>;
  mentorMessage(input: {
    mentorUserId: string;
    inquiryId: string;
    kind: 'REPLY' | 'INFO_REQUEST';
    body: string;
    now: Date;
    holidays: ReadonlySet<string>;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_ALLOWED'>>;

  adminList(): Promise<(InquiryRow & { mentor: { fullName: string } | null })[]>;

  /** أسئلة عند المرشد يُفحص عدّادها للتصعيد. */
  waitingIds(): Promise<string[]>;
  /** يثبّت التصعيد أو التجاوز تحت القفل — أو `null` إن لم يعد لازماً. */
  escalate(input: { inquiryId: string; now: Date; holidays: ReadonlySet<string> }): Promise<EscalationResult | null>;
}
