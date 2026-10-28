import {
  assignGuidanceMentorSchema,
  type GuidanceEnrollmentStatus,
  type GuidanceMentorStatus,
  type GuidanceTrackFamily,
  type GuidancePackageTier,
  type CreateGuidanceMentorInput,
  type UpdateGuidanceMentorInput,
  type GuidanceMentorEligibility,
  type GuidanceMatchingRequirements,
} from "@etra/validators";
import { backendGet, backendPatch, backendPost } from "./backendClient";
import type { BriefView } from "./guidanceAssessment";

export type GuidanceMentor = {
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
};
export type MentorCandidate = { id: string; fullName: string; email: string };
export type MatchingEnrollment = {
  enrollmentId: string;
  status: GuidanceEnrollmentStatus;
  paidAt: string | null;
  student: { id: string; fullName: string };
  track: { id: string; title: string; family: GuidanceTrackFamily };
  package: { name: string; tier: GuidancePackageTier };
  mentor: { id: string; fullName: string } | null;
};
export type MentoringBrief = {
  createdAt: string;
  recommendedLevelKey: string | null;
  brief: BriefView;
} | null;
export type MentorMatch = {
  mentorId: string;
  userId: string;
  fullName: string;
  eligible: boolean;
  blockers: string[];
  reasons: string[];
  active: number;
  maxActive: number;
};
export type MatchingDetail = {
  enrollment: MatchingEnrollment & {
    brief: MentoringBrief;
    levels: { key: string; title: string }[];
  };
  candidates: MentorMatch[];
  unmeasured: string[];
  requirements: GuidanceMatchingRequirements | null;
};
export type MentorStudent = {
  assignmentId: string;
  startedAt: string;
  enrollmentId: string;
  status: GuidanceEnrollmentStatus;
  student: { id: string; fullName: string; email: string };
  track: { id: string; title: string };
  package: { name: string; tier: GuidancePackageTier };
  brief: MentoringBrief;
};

/** Preserve the assignment that was reviewed: null is explicit for a first assignment. */
export function assignmentInput(
  enrollment: Pick<MatchingEnrollment, "mentor">,
  mentorId: string,
  reason: string,
  requirements?: GuidanceMatchingRequirements | null,
) {
  return assignGuidanceMentorSchema.parse({
    mentorId,
    replaceMentorId: enrollment.mentor?.id ?? null,
    reason,
    requirements,
  });
}
export function canAssign(
  enrollment: Pick<MatchingEnrollment, "mentor">,
  candidate: MentorMatch,
  reason: string,
  requirements?: GuidanceMatchingRequirements | null,
): boolean {
  return (
    candidate.eligible &&
    candidate.mentorId !== enrollment.mentor?.id &&
    assignGuidanceMentorSchema.safeParse({
      mentorId: candidate.mentorId,
      replaceMentorId: enrollment.mentor?.id ?? null,
      reason,
      requirements,
    }).success
  );
}
export const loadMentorCandidates = (query: string) =>
  backendGet<MentorCandidate[]>(
    `/guidance/admin/mentor-candidates?q=${encodeURIComponent(query)}`,
  );
export const createMentor = (input: CreateGuidanceMentorInput) =>
  backendPost<GuidanceMentor>("/guidance/admin/mentors", input);
export const updateMentor = (id: string, input: UpdateGuidanceMentorInput) =>
  backendPatch<GuidanceMentor>(`/guidance/admin/mentors/${id}`, input);
export const loadMatches = (
  id: string,
  requirements?: GuidanceMatchingRequirements,
) =>
  backendGet<MatchingDetail>(
    `/guidance/admin/enrollments/${id}/matches${
      requirements
        ? `?language=${encodeURIComponent(requirements.language)}&levelKey=${encodeURIComponent(requirements.levelKey)}`
        : ""
    }`,
  );
export const assignMentor = (
  detail: MatchingDetail,
  mentorId: string,
  reason: string,
) =>
  backendPost<{ ok: true }>(
    `/guidance/admin/enrollments/${detail.enrollment.enrollmentId}/assign`,
    assignmentInput(detail.enrollment, mentorId, reason, detail.requirements),
  );
