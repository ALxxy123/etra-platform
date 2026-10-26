import {
  ForbiddenException,
  ServiceUnavailableException,
} from "@nestjs/common";
export function assertLabPilot(
  userId: string,
  raw = process.env.GUIDANCE_LAB_PILOT_USER_IDS,
) {
  if (!raw?.trim()) return; // Existing enrollment-based behavior remains the default.
  const ids = raw
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (
    !ids.length ||
    ids.some(
      (id) =>
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          id,
        ),
    )
  )
    throw new ServiceUnavailableException(
      "إعداد التجربة المحدودة للابات غير صالح؛ تواصل مع الإدارة.",
    );
  if (!ids.includes(userId))
    throw new ForbiddenException(
      "اللابات ضمن تجربة محدودة حاليًا. لم يُفعّل الوصول لحسابك بعد؛ محاولاتك السابقة محفوظة.",
    );
}
