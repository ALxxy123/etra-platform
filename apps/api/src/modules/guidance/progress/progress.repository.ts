import type {
  GuidanceAppealStatus,
  GuidanceEnrollmentStatus,
  GuidanceEvidenceItem,
  GuidanceMilestoneStatus,
  ResolveGuidanceAppealInput,
  ReviewGuidanceMilestoneInput,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';

export const GUIDANCE_PROGRESS_REPOSITORY = Symbol('GUIDANCE_PROGRESS_REPOSITORY');

export type Notices = CreateNotificationParams[];
export type Fail<R extends string> = { ok: false; reason: R };

export interface MilestoneRow {
  progressId: string;
  milestoneId: string;
  position: number;
  status: GuidanceMilestoneStatus;
  attemptsUsed: number;
  attemptsAllowed: number;
  title: string;
  estimatedHours: number;
  isRequired: boolean;
  targetWeek: number | null;
  note: string | null;
  passedAt: Date | null;
}

export interface SkillRow {
  skillId: string;
  name: string;
  targetLevel: number;
  evidence: { level: number; milestoneTitle: string; submissionId: string; createdAt: Date }[];
}

export interface ProgressOverview {
  enrollmentId: string;
  userId: string;
  mentorUserId: string | null;
  status: GuidanceEnrollmentStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  trackTitle: string;
  student: { fullName: string };
  milestones: MilestoneRow[];
  skills: SkillRow[];
}

export interface AppealView {
  id: string;
  status: GuidanceAppealStatus;
  reason: string;
  resolution: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface MilestoneSubmission {
  id: string;
  attempt: number;
  evidence: unknown;
  note: string | null;
  status: string;
  submittedAt: Date;
  reviewDueAt?: Date | null;
  review: {
    id: string;
    decision: string;
    scorePercent: number | null;
    criticalMet: boolean | null;
    scores: unknown;
    feedback: string;
    internalNotes: string | null;
    dueAt: Date | null;
    createdAt: Date;
    appeal: AppealView | null;
  } | null;
}

export interface MilestoneContent {
  title: string;
  problem: string;
  expectedOutput: string;
  concept: string | null;
  demo: string | null;
  practice: string | null;
  acceptanceCriteria: string;
  mentorInsight: string | null;
  estimatedHours: number;
  evidenceTypes: string[];
  resources: unknown;
  challenges: { title: string; prompt: string }[];
  rubric: {
    passingScore: number;
    criteria: { id: string; title: string; description: string | null; weight: number; isCritical: boolean }[];
  } | null;
}

export interface MilestoneDetail {
  enrollmentId: string;
  userId: string;
  mentorUserId: string | null;
  enrollmentStatus: GuidanceEnrollmentStatus;
  endsAt: Date | null;
  /** خرجت من الخطة المعتمدة بتعديل لاحق — تاريخها باقٍ. */
  inPlan: boolean;
  progress: MilestoneRow;
  content: MilestoneContent;
  submissions: MilestoneSubmission[];
}

export interface QueueItem {
  submissionId: string;
  kind: 'BASELINE' | 'MILESTONE' | 'PROJECT_DESIGN' | 'PROJECT';
  enrollmentId: string;
  student: { fullName: string };
  trackTitle: string;
  title: string;
  attempt: number;
  submittedAt: Date;
  reviewDueAt?: Date | null;
  underReview: boolean;
}

export interface SubmissionForReview extends MilestoneDetail {
  submissionId: string;
  student: { fullName: string; email: string };
  trackTitle: string;
}

export interface AdminAppealRow {
  id: string;
  status: GuidanceAppealStatus;
  reason: string;
  resolution: string | null;
  createdAt: Date;
  student: { fullName: string };
  mentor: { fullName: string };
  trackTitle: string;
  milestoneTitle: string;
  review: { feedback: string; scorePercent: number | null; criticalMet: boolean | null; scores: unknown };
  evidence: unknown;
}

export type SubmitFail =
  | 'NOT_FOUND'
  | 'NOT_ACTIVE'
  | 'EXPIRED'
  | 'NOT_OPEN'
  | 'PENDING_REVIEW'
  | 'PASSED'
  | 'NO_ATTEMPTS'
  | 'APPEAL_OPEN'
  | 'BAD_EVIDENCE'
  | 'BAD_FILE';

export interface GuidanceProgressRepository {
  overview(enrollmentId: string): Promise<ProgressOverview | null>;
  milestone(enrollmentId: string, milestoneId: string): Promise<MilestoneDetail | null>;

  start(input: { userId: string; enrollmentId: string; milestoneId: string; now: Date }): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'NOT_ACTIVE' | 'EXPIRED' | 'NOT_AVAILABLE'>>;
  submit(input: {
    userId: string;
    enrollmentId: string;
    milestoneId: string;
    evidence: GuidanceEvidenceItem[];
    note?: string;
    now: Date;
  }): Promise<{ ok: true; submissionId: string; notices: Notices } | Fail<SubmitFail>>;

  reviewQueue(mentorUserId: string): Promise<QueueItem[]>;
  submissionForReview(submissionId: string): Promise<SubmissionForReview | null>;
  startReview(input: { mentorUserId: string; submissionId: string }): Promise<{ ok: true } | Fail<'NOT_FOUND' | 'NOT_REVIEWABLE'>>;
  review(input: {
    mentorUserId: string;
    submissionId: string;
    review: ReviewGuidanceMilestoneInput;
    now: Date;
  }): Promise<
    | { ok: true; passed: boolean; notices: Notices }
    | Fail<'NOT_FOUND' | 'NOT_REVIEWABLE'>
    | { ok: false; reason: 'BAD_SCORES' | 'CANNOT_PASS'; error: string }
  >;
  grantAttempt(input: {
    mentorUserId: string;
    progressId: string;
    reason: string;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_NEEDED'>>;

  appeal(input: {
    userId: string;
    reviewId: string;
    reason: string;
  }): Promise<{ ok: true; appealId: string; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_APPEALABLE' | 'OPEN_EXISTS'>>;
  adminAppeals(status: GuidanceAppealStatus | undefined): Promise<AdminAppealRow[]>;
  resolveAppeal(input: {
    appealId: string;
    actorId: string;
    resolve: ResolveGuidanceAppealInput;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'RESOLVED'>>;
}
