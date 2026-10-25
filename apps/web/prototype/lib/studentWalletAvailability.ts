import { useBackendUser } from './backendClient'
import { useBackendResource } from './useBackendResource'

export type StudentWalletCapabilities = {
  visible: boolean; creditsEnabled: boolean; spendEnabled: boolean
  cashbackEnabled: boolean; refundToWalletEnabled: boolean
  canReadAdmin?: boolean; canCreateAdjustment?: boolean; canApproveAdjustment?: boolean
  /** Global grant switch for operators; recipient rollout is checked by the API. */
  adminCreditsEnabled?: boolean
  canCreateCredit?: boolean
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
