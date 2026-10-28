import type {
  GuidanceEnrollmentStatus,
  GuidanceEvidenceItem,
  GuidancePlanStatus,
  ReviewGuidanceBaselineInput,
  UpdateGuidancePlanInput,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';
import type { TemplateMilestone } from './journey-rules';

export const GUIDANCE_JOURNEY_REPOSITORY = Symbol('GUIDANCE_JOURNEY_REPOSITORY');

export type Notices = CreateNotificationParams[];
export type Fail<R extends string> = { ok: false; reason: R };

export interface LevelView {
  key: string;
  title: string;
  position: number;
}

export interface BaselineChallengeView {
  id: string;
  title: string;
  prompt: string;
  evidenceTypes: string[];
  milestoneTitle: string;
  criteria: { id: string; title: string; description: string | null; weight: number; isCritical: boolean }[];
}

export interface ReviewView {
  decision: string;
  startLevelKey: string | null;
  scorePercent: number | null;
  criticalMet: boolean | null;
  scores: unknown;
  feedback: string;
  /** للفريق وحده — يُحذف قبل الطالب. */
  internalNotes: string | null;
  createdAt: Date;
}

export interface SubmissionView {
  id: string;
  attempt: number;
  evidence: unknown;
  note: string | null;
  status: string;
  submittedAt: Date;
  reviewDueAt?: Date | null;
  review: ReviewView | null;
}

export interface PlanView {
  id: string;
  version: number;
  revision: number;
  status: GuidancePlanStatus;
  startLevelKey: string;
  summary: string;
  reason: string | null;
  changeRequest: string | null;
  proposedAt: Date | null;
  approvedAt: Date | null;
  items: {
    milestoneId: string;
    position: number;
    title: string;
    estimatedHours: number;
    isRequired: boolean;
    targetWeek: number | null;
    note: string | null;
  }[];
}

export interface JourneyContext {
  enrollmentId: string;
  userId: string;
  status: GuidanceEnrollmentStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  durationWeeks: number;
  billingModel?: 'MONTHLY' | 'LEGACY_FIXED_TERM';
  weeklyHours: number | null;
  student: { id: string; fullName: string; email: string };
  track: { title: string };
  package: { name: string };
  mentorUserId: string | null;
  brief: unknown;
  levels: LevelView[];
  template: TemplateMilestone[];
  baseline: BaselineChallengeView | null;
  submissions: SubmissionView[];
  diagnosisDone: boolean;
  plans: PlanView[];
}

export interface GuidanceJourneyRepository {
  context(enrollmentId: string): Promise<JourneyContext | null>;

  submitBaseline(input: {
    userId: string;
    enrollmentId: string;
    evidence: GuidanceEvidenceItem[];
    note?: string;
  }): Promise<{ ok: true; submissionId: string; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_ALLOWED' | 'NO_BASELINE' | 'PENDING' | 'ASSESSED' | 'BAD_FILE'>>;

  reviewBaseline(input: {
    mentorUserId: string;
    submissionId: string;
    review: ReviewGuidanceBaselineInput;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'REVIEWED' | 'BAD_LEVEL'> | { ok: false; reason: 'BAD_SCORES'; error: string }>;

  createPlan(input: {
    mentorUserId: string;
    enrollmentId: string;
    reason?: string;
  }): Promise<{ ok: true; planId: string } | Fail<'NOT_FOUND' | 'NOT_ALLOWED' | 'NO_DIAGNOSIS' | 'NO_BASELINE_REVIEW' | 'OPEN_EXISTS' | 'REASON_REQUIRED'>>;

  updatePlan(input: {
    mentorUserId: string;
    planId: string;
    plan: UpdateGuidancePlanInput;
  }): Promise<{ ok: true; revision: number } | Fail<'NOT_FOUND' | 'NOT_DRAFT' | 'STALE'> | { ok: false; reason: 'INVALID'; issues: string[] }>;

  proposePlan(input: {
    mentorUserId: string;
    planId: string;
    expectedRevision: number;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_DRAFT' | 'STALE' | 'EMPTY'>>;

  approvePlan(input: {
    userId: string;
    planId: string;
    expectedRevision: number;
    now: Date;
  }): Promise<{ ok: true; activated: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_PROPOSED' | 'STALE' | 'NOT_ALLOWED'>>;

  requestChanges(input: {
    userId: string;
    planId: string;
    expectedRevision: number;
    note: string;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_PROPOSED' | 'STALE'>>;
}
