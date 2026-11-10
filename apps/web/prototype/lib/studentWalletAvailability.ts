import { backendErrorMessage, useBackendUser } from './backendClient'
import { useBackendResource } from './useBackendResource'

/** Wallet checkout failures arrive as stable server codes; the student reads their Arabic meaning. */
const WALLET_CHECKOUT_ERRORS: Record<string, string> = {
  CHECKOUT_ALREADY_EXISTS: 'لديك عملية دفع سابقة لهذا المعسكر لم تُغلق بعد، أو أنك مسجّل فيه. أكمل العملية السابقة أو انتظر انتهاء صلاحيتها ثم أعد المحاولة.',
  CHECKOUT_CHANGED: 'تغيّر سعر المعسكر أو قيمة الطلب. حدّث الصفحة وراجع المبلغ ثم أعد المحاولة.',
  WALLET_FUNDING_CHANGED: 'تغيّر رصيد المحفظة. راجع المبلغ المحدّث قبل المتابعة.',
  CHECKOUT_QUOTE_REQUIRED: 'تعذّر تأكيد المبلغ. أعد اختيار المحفظة ثم حاول مجددًا.',
  INSUFFICIENT_AVAILABLE_BALANCE: 'رصيد محفظتك المتاح لا يكفي لهذا الطلب.',
  MIXED_WALLET_DISABLED: 'رصيد المحفظة لا يغطي كامل المبلغ، والدفع المختلط غير متاح حاليًا. ألغِ اختيار المحفظة للدفع بالبطاقة.',
  WALLET_SPEND_DISABLED: 'الدفع من المحفظة غير متاح حاليًا. ألغِ اختيار المحفظة للدفع بالبطاقة.',
  WALLET_SPENDENABLED_DISABLED: 'الدفع من المحفظة غير متاح حاليًا. ألغِ اختيار المحفظة للدفع بالبطاقة.',
  WALLET_TABBY_UNAVAILABLE: 'لا يمكن الجمع بين المحفظة والتقسيط مع تابي.',
  WALLET_FROZEN: 'محفظتك مجمّدة مؤقتًا. تواصل مع الدعم.',
  WALLET_OWNER_INACTIVE: 'حسابك غير نشط حاليًا. تواصل مع الدعم.',
  WALLET_BUSY: 'المحفظة مشغولة بعملية أخرى. انتظر لحظات ثم أعد المحاولة.',
  WALLET_EXTERNAL_BELOW_GATEWAY_MINIMUM: 'المبلغ المتبقي بعد الرصيد أقل من الحد الأدنى للدفع بالبطاقة.',
  IDEMPOTENCY_KEY_REQUIRED: 'تعذّر إرسال الطلب. حدّث الصفحة ثم أعد المحاولة.',
  IDEMPOTENCY_CONFLICT: 'أُرسل طلب سابق ببيانات مختلفة. حدّث الصفحة ثم أعد المحاولة.',
  PAYMENT_UNDER_REVIEW: 'طلبك السابق قيد المراجعة. راجع مدفوعاتك قبل المحاولة مرة أخرى.',
  WALLET_FUNDING_MISMATCH: 'تعذّر مطابقة تمويل الطلب. تواصل مع الدعم.',
}
export function walletCheckoutError(failure: unknown, fallback: string): string {
  const message = backendErrorMessage(failure, fallback)
  return WALLET_CHECKOUT_ERRORS[message] ?? message
}

/**
 * لماذا لن تموّل المحفظة هذا الطلب. رصيد لا يغطي المبلغ كاملاً ليس عطلاً:
 * الشراء يُكمَل بوسيلة الدفع المختارة والرصيد لا يُمسّ.
 */
export type WalletFallback = 'EMPTY' | 'PARTIAL' | 'FROZEN' | 'UNAVAILABLE'
export function walletFallback(funding: { eligible: boolean; reason?: string; availableMinor?: string }): WalletFallback | null {
  if (funding.eligible) return null
  if (funding.reason === 'INSUFFICIENT_AVAILABLE_BALANCE') return 'EMPTY'
  // بلا رقم الرصيد (خادم أقدم) لا يُعرض مبلغ مختلَق.
  if (funding.reason === 'MIXED_WALLET_DISABLED' && funding.availableMinor) return 'PARTIAL'
  if (funding.reason === 'WALLET_FROZEN') return 'FROZEN'
  return 'UNAVAILABLE'
}

export type StudentWalletCapabilities = {
  visible: boolean; creditsEnabled: boolean; spendEnabled: boolean
  cashbackEnabled: boolean; refundToWalletEnabled: boolean
  canReadAdmin?: boolean; canCreateAdjustment?: boolean; canApproveAdjustment?: boolean
  /** Global grant switch for operators; recipient rollout is checked by the API. */
  adminCreditsEnabled?: boolean
  canCreateCredit?: boolean
  /** Server switch: an admin may approve credits they requested themselves. */
  selfApprovalAllowed?: boolean
  canManagePolicies?: boolean
  canReadReports?: boolean; canReadAudit?: boolean; canReadDetails?: boolean
  canRequestReview?: boolean; canApproveReview?: boolean; canRefund?: boolean
}
export const WALLET_DISABLED: StudentWalletCapabilities = {
  visible: false, creditsEnabled: false, spendEnabled: false,
  cashbackEnabled: false, refundToWalletEnabled: false,
}

/** Authenticated and fail closed; no account-specific availability is cached across sessions. */
export function useStudentWalletCapabilities() {
  const user = useBackendUser()
  return useBackendResource<StudentWalletCapabilities>({
    path: user ? '/student-wallet/capabilities' : null,
    initial: WALLET_DISABLED,
    isEmpty: () => false,
    errorMessage: 'تعذّر التحقق من إتاحة المحفظة.',
  })
}
