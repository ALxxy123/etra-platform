import type {
  AssignGuidanceProjectInput,
  GuidanceEnrollmentStatus,
  GuidanceEvidenceItem,
  GuidanceProjectStatus,
  RecordGuidanceDefenseInput,
  ReviewGuidanceProjectInput,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';
import type { ProjectGates, ProjectStage } from './project-rules';

export const GUIDANCE_PROJECT_REPOSITORY = Symbol('GUIDANCE_PROJECT_REPOSITORY');

export type Notices = CreateNotificationParams[];
export type Fail<R extends string> = { ok: false; reason: R };

export interface ProjectRubric {
  id: string;
  key: string;
  title: string;
  passingScore: number;
  criteria: { id: string; title: string; description: string | null; weight: number; isCritical: boolean }[];
}

export interface ProjectSubmission {
  id: string;
  kind: 'PROJECT_DESIGN' | 'PROJECT';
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
    appeal: { id: string; status: string; reason: string; resolution: string | null; createdAt: Date; resolvedAt: Date | null } | null;
  } | null;
}

export interface ProjectView {
  id: string;
  title: string;
  brief: string;
  deliverables: string;
  evidenceTypes: string[];
  requiresDesign: boolean;
  requiresDefense: boolean;
  status: GuidanceProjectStatus;
  dueAt: Date | null;
  acceptedAt: Date | null;
  passedAt: Date | null;
  defense: { notes: string; at: Date; sessionId: string } | null;
  rubric: ProjectRubric;
  submissions: ProjectSubmission[];
}

export interface ProjectContext {
  enrollmentId: string;
  userId: string;
  mentorUserId: string | null;
  enrollmentStatus: GuidanceEnrollmentStatus;
  endsAt: Date | null;
  trackTitle: string;
  student: { fullName: string };
  /** ما تشمله باقة الطالب — يحدّد مسار المشروع عند إسناده. */
  gates: ProjectGates;
  /** Rubrics إصدار مسار الطالب — يختار المرشد منها. */
  rubrics: ProjectRubric[];
  /** رصيد دورات إعادة التسليم، أو `null` إن لم تشملها الباقة. */
  cycles: { granted: number; available: number } | null;
  /** جلسات الباقة المكتملة (غير التشخيص) — يُسجَّل الدفاع في إحداها. */
  completedSessions: { id: string; startAt: Date }[];
  project: ProjectView | null;
}

export type ProjectSubmitFail =
  | 'NOT_FOUND'
  | 'NOT_ACTIVE'
  | 'EXPIRED'
  | 'NO_PROJECT'
  | 'NOT_OPEN'
  | 'PENDING_REVIEW'
  | 'PASSED'
  | 'APPEAL_OPEN'
  | 'BAD_EVIDENCE'
  | 'BAD_FILE'
  | 'NO_CYCLES';

export interface GuidanceProjectRepository {
  context(enrollmentId: string): Promise<ProjectContext | null>;

  assign(input: {
    mentorUserId: string;
    enrollmentId: string;
    project: AssignGuidanceProjectInput;
  }): Promise<{ ok: true; projectId: string; created: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_ACTIVE' | 'BAD_RUBRIC' | 'LOCKED'>>;

  submit(input: {
    userId: string;
    enrollmentId: string;
    stage: ProjectStage;
    evidence: GuidanceEvidenceItem[];
    note?: string;
    now: Date;
  }): Promise<{ ok: true; submissionId: string; usedCycle: boolean; notices: Notices } | Fail<ProjectSubmitFail>>;

  review(input: {
    mentorUserId: string;
    submissionId: string;
    review: ReviewGuidanceProjectInput;
    now: Date;
  }): Promise<
    | { ok: true; status: GuidanceProjectStatus; notices: Notices }
    | Fail<'NOT_FOUND' | 'NOT_REVIEWABLE'>
    | { ok: false; reason: 'BAD_SCORES' | 'CANNOT_PASS'; error: string }
  >;

  defense(input: {
    mentorUserId: string;
    projectId: string;
    defense: RecordGuidanceDefenseInput;
    now: Date;
  }): Promise<{ ok: true; passed: boolean; notices: Notices } | Fail<'NOT_FOUND' | 'NOT_DEFENSE' | 'BAD_SESSION'>>;

  grantCycle(input: {
    actorId: string;
    projectId: string;
    reason: string;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'PASSED'>>;
}
