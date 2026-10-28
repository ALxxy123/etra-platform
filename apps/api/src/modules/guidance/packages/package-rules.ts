import {
  GUIDANCE_ENTITLEMENTS,
  guidanceEntitlementListSchema,
  isEntitlementAvailable,
  isGuidancePackageTierAvailable,
  type GuidanceEnrollmentStatus,
  type GuidanceEntitlement,
  type GuidanceEntitlementKey,
  type GuidancePackageVersionContent,
  type GuidancePackageTier,
} from '@etra/validators';

/** الحالات التي تشغل مقعداً في المسار وتمنع اشتراكاً ثانياً فيه. */
export const LIVE_ENROLLMENT_STATUSES = [
  'PENDING_PAYMENT',
  'PENDING_MATCH',
  'DIAGNOSIS',
  'ACTIVE',
  'PAUSED',
] as const satisfies readonly GuidanceEnrollmentStatus[];

/** المدفوعة منها — المقعد مشغول بلا مهلة. */
export const PAID_LIVE_STATUSES = [
  'PENDING_MATCH',
  'DIAGNOSIS',
  'ACTIVE',
  'PAUSED',
] as const satisfies readonly GuidanceEnrollmentStatus[];

/**
 * ما يمنع نشر إصدار باقة. النشر = عرضه للبيع، فالفحص هنا هو حارس AC-16:
 * لا تُنشر باقة تَعِد بميزة غير مفعّلة في الإصدار القابل للشراء.
 */
export function publishIssues(content: GuidancePackageVersionContent, tier?: GuidancePackageTier): string[] {
  const issues: string[] = [];
  if (tier && !isGuidancePackageTierAvailable(tier)) {
    issues.push('عرض Ultimate الكامل مؤجل حتى تفعيل الخدمات المهنية وطلب تغيير المرشد؛ لا يمكن نشره للبيع حالياً');
  }
  for (const offer of content.perTrackOffers ?? []) {
    if (offer.entitlements) for (const issue of publishIssues({ ...content, entitlements: offer.entitlements, perTrackOffers: [] }, tier)) {
      issues.push('عرض المسار ' + offer.trackId + ': ' + issue);
    }
  }
  const parsed = guidanceEntitlementListSchema.safeParse(content.entitlements);
  if (!parsed.success) {
    issues.push('الاستحقاقات غير صالحة');
    return issues;
  }
  for (const item of parsed.data) {
    if (!isEntitlementAvailable(item.key)) {
      issues.push(`«${GUIDANCE_ENTITLEMENTS[item.key].label}» غير مفعّلة في هذا الإصدار — احذفها قبل النشر`);
    }
  }
  const sessions = parsed.data.find((e) => e.key === 'mentor.sessions.total');
  if (!sessions || sessions.value < 1) {
    issues.push('الباقة بلا جلسة إرشاد واحدة على الأقل');
  }
  if (parsed.data.some((e) => e.key === 'labs.post_access_days' && e.value > 0)
      && !parsed.data.some((e) => e.key === 'labs.workspace_access' && e.value === 1)) {
    issues.push('الوصول الإضافي للابات يحتاج تفعيل مساحة اللابات في الباقة');
  }
  return issues;
}

/** لا نخفي ميزة معطلة من عرض قديم ثم نبيع بقيته بصمت. */
export function packageSaleAvailable(tier: GuidancePackageTier, entitlements: unknown): boolean {
  const parsed = guidanceEntitlementListSchema.safeParse(entitlements);
  return isGuidancePackageTierAvailable(tier) && parsed.success
    && parsed.data.every((e) => e.value === 0 || isEntitlementAvailable(e.key))
    && (!parsed.data.some((e) => e.key === 'labs.post_access_days' && e.value > 0)
      || parsed.data.some((e) => e.key === 'labs.workspace_access' && e.value === 1));
}

export interface DisplayEntitlement {
  key: GuidanceEntitlementKey;
  label: string;
  kind: 'counter' | 'limit' | 'flag';
  value: number;
  unit: string | null;
}

/**
 * الاستحقاقات كما تُعرض للمشتري — المفعّل وحده، والميزة المطفأة (٠) لا تظهر.
 * دفاع ثانٍ بعد `publishIssues`: لا يُعرض ما لم يُفعَّل حتى لو تسرّب للقاعدة.
 */
export function displayEntitlements(list: unknown): DisplayEntitlement[] {
  const parsed = guidanceEntitlementListSchema.safeParse(list);
  if (!parsed.success) return [];
  return parsed.data
    .filter((item) => isEntitlementAvailable(item.key) && item.value > 0)
    .map((item) => {
      const def = GUIDANCE_ENTITLEMENTS[item.key];
      return {
        key: item.key,
        label: def.label,
        kind: def.kind,
        value: item.value,
        unit: 'unit' in def ? def.unit : null,
      };
    });
}

/** ما يُمنح رصيداً عند الدفع: مفاتيح «العدّاد» ذات القيمة الموجبة في اللقطة. */
export function counterGrants(snapshot: unknown): { key: GuidanceEntitlementKey; quantity: number }[] {
  const parsed = guidanceEntitlementListSchema.safeParse(snapshot);
  if (!parsed.success) throw new Error('لقطة استحقاقات تالفة');
  return parsed.data
    .filter((item: GuidanceEntitlement) => GUIDANCE_ENTITLEMENTS[item.key].kind === 'counter' && item.value > 0)
    .map((item) => ({ key: item.key, quantity: item.value }));
}

export type SeatState = 'UNLIMITED' | 'OPEN' | 'FULL';

export function seatState(capacity: number | null, used: number): SeatState {
  if (capacity === null) return 'UNLIMITED';
  return used < capacity ? 'OPEN' : 'FULL';
}

/**
 * ماذا تفعل التسوية باشتراك وصلت دفعته؟
 *
 * - `ACTIVATE`: ينتظر الدفع ⇒ «بانتظار التعيين».
 * - `ALREADY`: سبق تفعيله (حدث مكرّر).
 * - `REVIVE`: أُلغي (استُبدل بمحاولة أحدث أو انتهت مهلته) ثم وصلت دفعته — يعود
 *   إن لم يكن للطالب اشتراك مدفوع آخر في المسار؛ وتُلغى محاولته الأحدث غير المدفوعة.
 * - `CONFLICT`: للطالب اشتراك مدفوع آخر في المسار — لا منح مزدوج؛ يُبلَّغ الأدمن
 *   للاسترداد.
 */
export type SettlementAction = 'ACTIVATE' | 'ALREADY' | 'REVIVE' | 'CONFLICT';

export function settlementAction(
  status: GuidanceEnrollmentStatus,
  otherLive: GuidanceEnrollmentStatus | null,
): SettlementAction {
  if (status === 'PENDING_PAYMENT') return 'ACTIVATE';
  if (status !== 'CANCELLED') return 'ALREADY';
  if (otherLive && otherLive !== 'PENDING_PAYMENT') return 'CONFLICT';
  return 'REVIVE';
}
