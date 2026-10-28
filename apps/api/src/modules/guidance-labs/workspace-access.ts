import type { Prisma } from "@prisma/client";

/** Workspace access is distinct from metered server compute, which R1 does not sell. */
export const LAB_ENROLLMENT_SELECT = {
  id: true,
  userId: true,
  trackId: true,
  status: true,
  entitlementSnapshot: true,
  startsAt: true,
  endsAt: true,
  cancelledAt: true,
} satisfies Prisma.GuidanceEnrollmentSelect;

export type LabEnrollment = Prisma.GuidanceEnrollmentGetPayload<{
  select: typeof LAB_ENROLLMENT_SELECT;
}>;

export function workspaceEntitlement(snapshot: unknown, key: string): number {
  if (!Array.isArray(snapshot)) return 0;
  const matches = snapshot.filter(
    (item): item is { key: string; value: number } =>
      !!item && typeof item === "object" && item.key === key,
  );
  if (matches.length !== 1) return 0;
  const value = matches[0]?.value;
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

export function hasWorkspaceAccess(
  enrollment: LabEnrollment,
  now = new Date(),
): boolean {
  if (
    enrollment.cancelledAt ||
    workspaceEntitlement(
      enrollment.entitlementSnapshot,
      "labs.workspace_access",
    ) !== 1 ||
    !enrollment.startsAt ||
    enrollment.startsAt > now ||
    !enrollment.endsAt
  )
    return false;
  if (enrollment.status === "ACTIVE" && enrollment.endsAt > now) return true;
  if (!["ACTIVE", "COMPLETED", "EXPIRED"].includes(enrollment.status))
    return false;
  // Completion can precede the planned end. The sold post-program window remains
  // anchored to endsAt; it never resurrects mentor sessions or messaging rights.
  const days = workspaceEntitlement(
    enrollment.entitlementSnapshot,
    "labs.post_access_days",
  );
  return (
    days > 0 &&
    days <= 90 &&
    now < new Date(enrollment.endsAt.getTime() + days * 86_400_000)
  );
}

/** Post-program practice never purchases new human review or resubmission work. */
export function hasMentorReviewAccess(
  enrollment: LabEnrollment,
  now = new Date(),
): boolean {
  return (
    enrollment.status === "ACTIVE" &&
    !!enrollment.endsAt &&
    now < enrollment.endsAt &&
    hasWorkspaceAccess(enrollment, now)
  );
}

/** Coarse database scope; the immutable entitlement snapshot is checked afterwards. */
export function labEnrollmentWhere(
  userId: string,
  trackId?: string,
  enrollmentId?: string,
): Prisma.GuidanceEnrollmentWhereInput {
  return {
    ...(enrollmentId ? { id: enrollmentId } : {}),
    userId,
    ...(trackId ? { trackId } : {}),
    cancelledAt: null,
    status: { in: ["ACTIVE", "COMPLETED", "EXPIRED"] },
  };
}

export function mentorReviewWhere(
  userId: string,
): Prisma.GuidanceMentorAssignmentWhereInput {
  return {
    status: "ACTIVE",
    mentor: {
      userId,
      status: "ACTIVE",
      user: { status: "ACTIVE", deletedAt: null },
    },
  };
}
