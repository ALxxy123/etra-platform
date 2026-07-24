export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export type PaymentProviderName = 'MOYASAR' | 'MOCK' | 'STREAMPAY';

/**
 * مرجع لما يُباع بمصطلحات إترا. تحتاجه البوابات القائمة على كتالوج منتجات
 * (مثل StreamPay) لتوفير/مطابقة منتج مقابل قبل إنشاء رابط الدفع.
 * البوابات الأخرى (Moyasar/Mock) تتجاهله.
 */
export interface PaymentProductRef {
  kind: 'course' | 'subscription';
  /** معرّف الدورة، أو اسم خطة الاشتراك (MONTHLY/YEARLY) */
  id: string;
  name: string;
}

export interface CreatePaymentParams {
  amount: number; // بالريال
  currency: string;
  description: string;
  /** يُعاد إليه المستخدم بعد الدفع */
  callbackUrl: string;
  /** بيانات نربطها بالدفعة لاسترجاعها في الـ webhook */
  metadata: Record<string, string>;
  /** ما الذي يُباع — للبوابات القائمة على المنتجات */
  productRef?: PaymentProductRef;
}

export interface CreatePaymentResult {
  providerPaymentId: string;
  /** رابط صفحة الدفع لإعادة توجيه المستخدم */
  paymentUrl: string;
}

export interface VerifiedWebhook {
  providerPaymentId: string;
  status: 'paid' | 'failed' | 'pending' | 'refunded';
  amount: number;
  metadata: Record<string, string>;
  /** نوع الحدث كما أرسلته البوابة — لتمييز تجديد الاشتراك عن الدفعة الأولى */
  eventType?: string;
  /** معرّف رابط الدفع لدى البوابة (هو ما نخزّنه عند إنشاء الدفعة) */
  providerLinkId?: string;
  /** معرّف الاشتراك لدى البوابة — يظهر في فواتير التجديد */
  providerSubscriptionId?: string;
  /** معرّف الفاتورة — مفتاح تفرّد دورة التجديد (idempotency) */
  providerInvoiceId?: string;
  /** نهاية الدورة كما تحسبها البوابة */
  periodEnd?: Date;
}

/**
 * عقد بوابة الدفع (Strategy Pattern).
 * Moyasar اليوم — أي بوابة أخرى غداً تنفّذ نفس العقد دون تغيير باقي الكود.
 */
export interface IPaymentProvider {
  readonly name: PaymentProviderName;
  createPayment(params: CreatePaymentParams): Promise<CreatePaymentResult>;
  /**
   * يتحقق من الـ webhook ويستخرج نتيجته.
   * @param rawBody الجسم الخام (بايتات) كما وصل — ضروري لحساب توقيع HMAC.
   * @param signature قيمة ترويسة التوقيع.
   * يجب أن يرمي إذا كان التوقيع غير صالح (fail closed).
   */
  verifyWebhook(
    rawBody: string,
    signature?: string,
  ): Promise<VerifiedWebhook>;
}
