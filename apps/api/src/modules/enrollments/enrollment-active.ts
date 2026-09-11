import type { PrismaService } from "../../database/prisma/prisma.service";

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

/**
 * أقرب انتهاء وصول بين المشتركين الحاليين بمدة محددة في معسكر. التسجيل
 * القديم بلا مدة (`expiresAt = null`) لا يقيّد الجدول. `null` = لا قيد.
 *
 * يقرؤه حارسا الجدول (نهاية المعسكر، ومواعيد الجلسات): موعدٌ بعد هذا الحد
 * جلسةٌ يدفع ثمنها مشترك لن يستطيع دخولها.
 */
export async function earliestActiveTimedExpiry(
  prisma: Pick<PrismaService, "enrollment">,
  courseId: string,
  now: Date,
): Promise<Date | null> {
  const result = await prisma.enrollment.aggregate({
    where: {
      courseId,
      deletedAt: null,
      status: { in: [...ACTIVE_ENROLLMENT_STATUSES] },
      expiresAt: { gt: now },
    },
    _min: { expiresAt: true },
  });
  return result._min.expiresAt ?? null;
}
