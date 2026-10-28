export const GUIDANCE_REFUND_WINDOW_MS = 3 * 86_400_000;

/** Initial purchase only. Approval is a policy decision, never proof of money returned. */
export function initialGuidanceRefundEligibility(input: {
  purpose: string;
  paidAt: Date | null;
  serviceStartsAt: Date | null;
  usedPaidSessions: number;
  accessOrigin: string;
  requestedAt: Date;
}): { eligible: true } | { eligible: false; reason: string } {
  if (input.accessOrigin !== 'PURCHASE') return { eligible: false, reason: 'المنحة التجريبية ليست دفعة قابلة للاسترداد' };
  if (input.purpose !== 'PURCHASE') return { eligible: false, reason: 'سياسة استرداد التجديدات لم تُعتمد بعد' };
  if (!input.paidAt) return { eligible: false, reason: 'لا توجد دفعة أولية مؤكدة' };
  if (input.usedPaidSessions > 0) return { eligible: false, reason: 'استُخدمت جلسة مدفوعة بالفعل' };
  if (input.serviceStartsAt && input.requestedAt.getTime() >= input.serviceStartsAt.getTime() + GUIDANCE_REFUND_WINDOW_MS) {
    return { eligible: false, reason: 'انقضت ثلاثة أيام من بدء الاشتراك المدفوع' };
  }
  return { eligible: true };
}

export function remainingFreezeMilliseconds(endsAt: Date | null, now: Date): bigint | null {
  if (!endsAt) return null; // Waiting for the first approved plan: no term has started.
  const remaining = endsAt.getTime() - now.getTime();
  return remaining > 0 ? BigInt(remaining) : 0n;
}

export function resumedFreezeEnd(remaining: bigint | null, now: Date): Date | null {
  if (remaining === null) return null;
  if (remaining < 0n || remaining > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('مدة التجميد غير صالحة');
  return new Date(now.getTime() + Number(remaining));
}
