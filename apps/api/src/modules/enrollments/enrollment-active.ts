export const ACTIVE_ENROLLMENT_STATUSES = ["ACTIVE", "COMPLETED"] as const;
export function activeEnrollmentWhere(now = new Date()) {
  return {
    deletedAt: null,
    status: { in: [...ACTIVE_ENROLLMENT_STATUSES] },
    OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
  };
}
export function isActiveEnrollment(
  value: {
    status: string;
    deletedAt?: Date | null;
    expiresAt?: Date | null;
  } | null,
  now = new Date(),
): boolean {
  return (
    !!value &&
    !value.deletedAt &&
    (value.status === "ACTIVE" || value.status === "COMPLETED") &&
    (!value.expiresAt || value.expiresAt > now)
  );
}
