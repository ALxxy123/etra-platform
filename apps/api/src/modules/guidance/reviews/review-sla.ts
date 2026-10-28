import type { Prisma } from '@prisma/client';
import {
  DEFAULT_GUIDANCE_BUSINESS_CALENDAR,
  guidanceBusinessCalendarSchema,
  guidanceHolidaysSchema,
  parseGuidanceHolidays,
} from '@etra/validators';
import { addBusinessMinutes } from '../inquiries/business-hours';

/** Read fresh settings once inside the submission transaction. No default promise
 * is invented when the administrator has not agreed a review response time. */
export async function reviewSlaInTx(tx: Prisma.TransactionClient, submittedAt: Date) {
  const rows = await tx.setting.findMany({ where: { key: { in: [
    'guidance.reviews.responseHours', 'guidance.sla.calendar', 'guidance.sla.holidays',
  ] } }, select: { key: true, value: true } });
  return reviewSlaSnapshot(new Map(rows.map((row) => [row.key, row.value])), submittedAt);
}

export function reviewSlaSnapshot(settings: ReadonlyMap<string, unknown>, submittedAt: Date): {
  reviewDueAt: Date | null;
  reviewSlaSnapshot: Prisma.InputJsonValue;
} {
  const hours = settings.get('guidance.reviews.responseHours');
  if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < 1 || hours > 120) {
    return { reviewDueAt: null, reviewSlaSnapshot: { configured: false } };
  }
  const calendar = guidanceBusinessCalendarSchema.safeParse(settings.get('guidance.sla.calendar'));
  const holidays = guidanceHolidaysSchema.safeParse(settings.get('guidance.sla.holidays') ?? '');
  const frozen = {
    ...(calendar.success ? calendar.data : DEFAULT_GUIDANCE_BUSINESS_CALENDAR),
    holidays: holidays.success ? parseGuidanceHolidays(holidays.data) : [],
  };
  return {
    reviewDueAt: addBusinessMinutes(submittedAt, hours * 60, new Set(frozen.holidays), frozen),
    reviewSlaSnapshot: { configured: true, hours, calendar: frozen },
  };
}
