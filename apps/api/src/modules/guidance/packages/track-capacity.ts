import type { Prisma } from '@prisma/client';
import { PAID_LIVE_STATUSES } from './package-rules';

/** A checkout or renewal reserves one track seat until its payment hold expires. */
export function occupyingTrackEnrollments(now: Date): Prisma.GuidanceEnrollmentWhereInput {
  return { OR: [
    { status: { in: [...PAID_LIVE_STATUSES] } },
    { status: 'PENDING_PAYMENT', holdExpiresAt: { gt: now } },
    { status: 'EXPIRED', billingPeriods: { some: { purpose: 'RENEWAL', status: 'PENDING', holdExpiresAt: { gt: now } } } },
  ] };
}
