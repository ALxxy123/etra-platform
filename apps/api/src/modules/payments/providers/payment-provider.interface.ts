export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export type PaymentProviderName = 'MOYASAR' | 'MOCK';

export interface CreatePaymentParams {
  amount: number; // بالريال
  currency: string;
  description: string;
  /** يُعاد إليه المستخدم بعد الدفع */
  callbackUrl: string;
  /** بيانات نربطها بالدفعة لاسترجاعها في الـ webhook */
  metadata: Record<string, string>;
}

export interface CreatePaymentResult {
  providerPaymentId: string;
  /** رابط صفحة الدفع لإعادة توجيه المستخدم */
  paymentUrl: string;
}

export interface VerifiedWebhook {
  providerPaymentId: string;
  status: 'paid' | 'failed' | 'pending';
  amount: number;
  metadata: Record<string, string>;
}

/**
 * عقد بوابة الدفع (Strategy Pattern).
 * Moyasar اليوم — أي بوابة أخرى غداً تنفّذ نفس العقد دون تغيير باقي الكود.
 */
export interface IPaymentProvider {
  readonly name: PaymentProviderName;
  createPayment(params: CreatePaymentParams): Promise<CreatePaymentResult>;
  verifyWebhook(
    payload: unknown,
    signature?: string,
  ): Promise<VerifiedWebhook>;
}
