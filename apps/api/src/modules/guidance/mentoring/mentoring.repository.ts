import type {
  CreateGuidanceMentorInput,
  GuidanceEnrollmentStatus,
  GuidanceMentorStatus,
  GuidancePackageTier,
  GuidanceTrackFamily,
  UpdateGuidanceMentorInput,
  GuidanceMentorEligibility,
  GuidanceMatchingRequirements,
} from "@etra/validators";
import type { MentorForMatch } from "./matching";

export const GUIDANCE_MENTORING_REPOSITORY = Symbol(
  "GUIDANCE_MENTORING_REPOSITORY",
);

export interface MentorRecord {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  status: GuidanceMentorStatus;
  families: GuidanceTrackFamily[];
  tracks: { id: string; title: string; maxActive?: number | null; active?: number }[];
  maxActive: number;
  active: number;
  bio: string | null;
  eligibility: GuidanceMentorEligibility | null;
}

export interface MentorCandidate {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
}

export interface QueueRow {
  enrollmentId: string;
  status: GuidanceEnrollmentStatus;
  paidAt: Date | null;
  student: { id: string; fullName: string };
  track: { id: string; title: string; family: GuidanceTrackFamily };
  package: { name: string; tier: GuidancePackageTier };
  mentor: { id: string; fullName: string } | null;
}

export interface MatchSubject extends QueueRow {
  levels: { key: string; title: string }[];
  /** آخر تقرير مجاني للطالب في هذا المسار — للأدمن قبل التعيين. */
  brief: {
    createdAt: Date;
    recommendedLevelKey: string | null;
    brief: unknown;
  } | null;
}

export type AssignResult =
  | {
      ok: true;
      assignmentId: string;
      studentUserId: string;
      mentorUserId: string;
      mentorName: string;
      studentName: string;
      trackTitle: string;
      tier: GuidancePackageTier;
      previousMentorUserId: string | null;
    }
  | {
      ok: false;
      reason:
        | "NOT_FOUND"
        | "NOT_ASSIGNABLE"
        | "MENTOR_UNAVAILABLE"
        | "FULL"
        | "SAME_MENTOR"
        | "STALE"
        | "CONFLICT"
        | "INELIGIBLE";
    };

export interface MentorStudentRow {
  assignmentId: string;
  startedAt: Date;
  enrollmentId: string;
  status: GuidanceEnrollmentStatus;
  student: { id: string; fullName: string; email: string };
  track: { id: string; title: string };
  package: { name: string; tier: GuidancePackageTier };
  brief: {
    createdAt: Date;
    recommendedLevelKey: string | null;
    brief: unknown;
  } | null;
}

export interface GuidanceMentoringRepository {
  listMentors(): Promise<MentorRecord[]>;
  findMentor(id: string): Promise<MentorRecord | null>;
  mentorCandidates(query: string): Promise<MentorCandidate[]>;
  createMentor(
    input: CreateGuidanceMentorInput,
    actorId: string,
  ): Promise<MentorRecord | "EXISTS" | "NOT_MENTOR" | "UNKNOWN_TRACK">;
  updateMentor(
    id: string,
    input: UpdateGuidanceMentorInput,
    actorId: string,
  ): Promise<
    MentorRecord | "NOT_FOUND" | "UNKNOWN_TRACK" | "CAPACITY_OCCUPIED"
  >;

  matchingQueue(): Promise<QueueRow[]>;
  matchSubject(enrollmentId: string): Promise<MatchSubject | null>;
  mentorsForMatching(): Promise<MentorForMatch[]>;
  /** يُنهي التعيين القائم (إن وُجد) ويبدأ الجديد في معاملة واحدة تحت قفل المرشد. */
  assign(input: {
    enrollmentId: string;
    mentorId: string;
    replaceMentorId: string | null;
    reason: string;
    actorId: string;
    requirements: GuidanceMatchingRequirements;
  }): Promise<AssignResult>;

  mentorStudents(mentorUserId: string): Promise<MentorStudentRow[]>;
}
