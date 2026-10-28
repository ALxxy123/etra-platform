import type {
  GuidanceEnrollmentStatus,
  GuidanceSessionPurpose,
  GuidanceSessionStatus,
  RecordGuidanceSessionOutcomeInput,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';

export const GUIDANCE_SESSIONS_REPOSITORY = Symbol('GUIDANCE_SESSIONS_REPOSITORY');

/** ما يُبثّ بعد الالتزام — الصفوف نفسها كُتبت داخل المعاملة. */
export type Notices = CreateNotificationParams[];

export interface StudentSessionView {
  id: string;
  purpose: GuidanceSessionPurpose;
  status: GuidanceSessionStatus;
  startAt: Date;
  endAt: Date;
  agenda: string;
  rescheduleCount: number;
  summary: string | null;
  nextSteps: string | null;
  /** للمحجوزة وحدها. */
  meetingUrl: string | null;
  cancelReason: string | null;
}

export interface StudentSessionsContext {
  enrollmentId: string;
  status: GuidanceEnrollmentStatus;
  trackTitle: string;
  minutesLimit: number;
  /** المرشد المعيَّن الآن — الاسم الأول وحده للطالب. */
  mentor: { id: string; firstName: string } | null;
  balance: { granted: number; reserved: number; consumed: number; available: number } | null;
  diagnosisDone: boolean;
  sessions: StudentSessionView[];
}

export interface OpenSlot {
  id: string;
  startAt: Date;
  endAt: Date;
  minutes: number;
}

export interface MentorSlotView {
  id: string;
  startAt: Date;
  endAt: Date;
  minutes: number;
  meetingUrl: string;
  cancelledAt: Date | null;
  session: {
    id: string;
    status: GuidanceSessionStatus;
    purpose: GuidanceSessionPurpose;
    agenda: string;
    enrollmentId: string;
    student: { fullName: string };
    trackTitle: string;
  } | null;
}

export interface SessionDetail {
  id: string;
  enrollmentId: string;
  purpose: GuidanceSessionPurpose;
  status: GuidanceSessionStatus;
  startAt: Date;
  endAt: Date;
  agenda: string;
  meetingUrl: string;
  summary: string | null;
  nextSteps: string | null;
  internalNotes: string | null;
  student: { id: string; fullName: string; email: string };
  track: { title: string };
  package: { name: string };
  brief: unknown;
  /** الجلسات السابقة للاشتراك — لاستمرار المتابعة (§30). */
  history: {
    id: string;
    purpose: GuidanceSessionPurpose;
    status: GuidanceSessionStatus;
    startAt: Date;
    summary: string | null;
    nextSteps: string | null;
  }[];
}

export interface AdminSessionRow {
  id: string;
  status: GuidanceSessionStatus;
  purpose: GuidanceSessionPurpose;
  startAt: Date;
  student: { fullName: string };
  mentor: { fullName: string };
  trackTitle: string;
}

export type Fail<R extends string> = { ok: false; reason: R };

export type BookFail =
  | 'NOT_FOUND'
  | 'NOT_ACTIVE'
  | 'NO_MENTOR'
  | 'SLOT_UNAVAILABLE'
  | 'SLOT_TAKEN'
  | 'TOO_LONG'
  | 'AFTER_END'
  | 'OPEN_BOOKING'
  | 'CONFLICT';

export interface GuidanceSessionsRepository {
  mentorByUser(userId: string): Promise<{ id: string; userId: string; status: string } | null>;
  createSlots(input: {
    mentorId: string;
    mentorUserId: string;
    starts: Date[];
    minutes: number;
    meetingUrl: string;
    actorId: string;
  }): Promise<{ ok: true; count: number } | Fail<'OVERLAP'>>;
  mentorSlots(mentorId: string | null, from: Date): Promise<MentorSlotView[]>;
  cancelSlot(input: {
    slotId: string;
    /** `null` للأدمن: أي مرشد. */
    mentorId: string | null;
    reason: string;
    actorId: string;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'PAST' | 'CANCELLED'>>;

  studentContext(userId: string, enrollmentId: string): Promise<StudentSessionsContext | null>;
  openSlots(mentorId: string, minutesLimit: number, from: Date): Promise<OpenSlot[]>;
  book(input: {
    userId: string;
    enrollmentId: string;
    slotId: string;
    agenda: string;
    minLeadHours: number;
    now: Date;
  }): Promise<{ ok: true; sessionId: string; notices: Notices } | Fail<BookFail>>;
  cancelByStudent(input: {
    userId: string;
    sessionId: string;
    cancelHours: number;
    now: Date;
  }): Promise<{ ok: true; late: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED'>>;
  reschedule(input: {
    userId: string;
    sessionId: string;
    slotId: string;
    cancelHours: number;
    minLeadHours: number;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED' | 'TOO_LATE' | 'SLOT_UNAVAILABLE' | 'SLOT_TAKEN' | 'TOO_LONG' | 'AFTER_END' | 'CONFLICT'>>;

  sessionForMentor(mentorUserId: string | null, sessionId: string): Promise<SessionDetail | null>;
  recordOutcome(input: {
    mentorUserId: string;
    sessionId: string;
    outcome: RecordGuidanceSessionOutcomeInput;
    graceMinutes: number;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED' | 'TOO_EARLY'>>;

  adminSessions(status: GuidanceSessionStatus | undefined): Promise<AdminSessionRow[]>;
  mentorNoShow(input: {
    sessionId: string;
    reason: string;
    actorId: string;
    graceMinutes: number;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_BOOKED' | 'TOO_EARLY'>>;
}
