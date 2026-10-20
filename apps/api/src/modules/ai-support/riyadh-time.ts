/**
 * Saudi Arabia is fixed at UTC+03:00 (no daylight saving), so Asia/Riyadh local time is an exact offset.
 * Customers read dates in Riyadh time; handing the model a UTC instant makes it quote the wrong day
 * whenever the UTC time falls between 21:00 and 24:00 (observed in the 2026-10-19 paid evaluation).
 * The model therefore never converts: it receives and quotes local time with an explicit +03:00 offset.
 */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000;

export function riyadhTime(
  value: Date | string | null | undefined,
): string | null {
  if (value == null) return null;
  const instant = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  return new Date(instant.getTime() + RIYADH_OFFSET_MS)
    .toISOString()
    .replace(/\.\d{3}Z$/, '+03:00');
}
