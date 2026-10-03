import type {
  GuidanceCertificateKind,
  GuidanceEnrollmentStatus,
  GuidanceMilestoneStatus,
  GuidancePackageTier,
  GuidanceProjectStatus,
  RecordGuidanceFinalAssessmentInput,
} from '@etra/validators';
import type { CreateNotificationParams } from '../../notifications/notifications.service';

export const GUIDANCE_COMPLETION_REPOSITORY = Symbol('GUIDANCE_COMPLETION_REPOSITORY');

export type Notices = CreateNotificationParams[];
export type Fail<R extends string> = { ok: false; reason: R };

export interface ReviewScore {
  scorePercent: number | null;
  scores: unknown;
}

export interface CertificateView {
  id: string;
  number: string;
  verifyCode: string;
  kind: GuidanceCertificateKind;
  holderName: string;
  trackTitle: string;
  packageName: string;
  issuedAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
}

export interface CompletionContext {
  enrollmentId: string;
  userId: string;
  mentorUserId: string | null;
  status: GuidanceEnrollmentStatus;
  startsAt: Date | null;
  endsAt: Date | null;
  student: { fullName: string };
  trackTitle: string;
  package: { name: string; tier: GuidancePackageTier };
  trackSkills: { skillId: string; name: string; targetLevel: number }[];
  /** نتائج تقييم ما قبل الاشتراك كما حُفظت، أو `null`. */
  assessedSkills: unknown;
  evidence: { skillId: string; level: number; source: string }[];
  /** مراحل الخطة المعتمدة بترتيبها. */
  milestones: {
    title: string;
    expectedOutput: string;
    isRequired: boolean;
    status: GuidanceMilestoneStatus;
    passedAt: Date | null;
    review: ReviewScore | null;
  }[];
  project: {
    title: string;
    status: GuidanceProjectStatus;
    passedAt: Date | null;
    defenseNotes: string | null;
    review: ReviewScore | null;
  } | null;
  openAppeals: number;
  assessment: {
    summary: string;
    developmentPoints: string;
    verification: string | null;
    readiness: string | null;
    recommendation: string | null;
    createdAt: Date;
    assessor: { fullName: string };
  } | null;
  certificate: CertificateView | null;
}

export interface PublicCertificate {
  number: string;
  kind: GuidanceCertificateKind;
  holderName: string;
  trackTitle: string;
  issuedAt: Date;
  revokedAt: Date | null;
}

export interface GuidanceCompletionRepository {
  context(enrollmentId: string): Promise<CompletionContext | null>;

  complete(input: {
    mentorUserId: string;
    enrollmentId: string;
    assessment: RecordGuidanceFinalAssessmentInput;
    now: Date;
  }): Promise<
    | { ok: true; certificate: { number: string; verifyCode: string }; notices: Notices }
    | Fail<'NOT_FOUND' | 'NOT_ALLOWED' | 'DONE'>
    | { ok: false; reason: 'NOT_READY' | 'INCOMPLETE'; issues: string[] }
  >;

  verify(code: string): Promise<PublicCertificate | null>;
  adminCertificates(): Promise<CertificateView[]>;
  revoke(input: {
    actorId: string;
    certificateId: string;
    reason: string;
    now: Date;
  }): Promise<{ ok: true; notices: Notices } | Fail<'NOT_FOUND' | 'REVOKED'>>;
}
