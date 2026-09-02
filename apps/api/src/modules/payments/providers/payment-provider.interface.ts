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

/** أسباب الاسترداد كما تعرّفها البوابة. */
export type RefundReason =
  | 'REQUESTED_BY_CUSTOMER'
  | 'DUPLICATE'
  | 'FRAUDULENT'
  | 'OTHER';

export interface RefundParams {
  /**
   * ما خزّناه عن الدفعة لدى البوابة. يُمرَّر كاملاً لأن ما نخزّنه ليس دائماً
   * معرّف «الدفعة» لدى البوابة: في StreamPay هو معرّف **رابط الدفع**، ولا
   * يقبله مسار الاسترداد — فيلزم المزوّد أن يحلّه بنفسه.
   */
  providerPaymentId: string;
  providerInvoiceId?: string;
  /** بالريال — للبوابات التي تدعم الاسترداد الجزئي */
  amount: number;
  reason: RefundReason;
  note?: string;
}

export interface RefundResult {
  /** معرّف عملية الاسترداد لدى البوابة، إن أعادته */
  providerRefundId?: string;
}

/**
 * عقد بوابة الدفع (Strategy Pattern).
 * Moyasar اليوم — أي بوابة أخرى غداً تنفّذ نفس العقد دون تغيير باقي الكود.
 */
export interface IPaymentProvider {
  readonly name: PaymentProviderName;
  /**
   * أقلّ مبلغ تقبله البوابة بالريال. ما دونه (وليس صفراً) لا يمكن تحصيله
   * أصلاً، فيُسوَّى الشراء محلياً كالمجاني بدل إرساله ليُرفض.
   *
   * ⚠️ هنا لا في `PaymentsService`: الحدّ صفة بوابة لا سياسة إترا. StreamPay
   * يردّ ٤٢٢ «greater than or equal to 1» على أي سعر دونه، وكان ذلك يظهر
   * للعميل «Internal server error» عند شراء معسكر بريال بكوبون ٥٠٪.
   */
  readonly minAmount: number;
  createPayment(params: CreatePaymentParams): Promise<CreatePaymentResult>;
  /**
   * يطلب الاسترداد من البوابة.
   *
   * لا يغيّر حالة الدفعة عندنا: البوابة تُرسل `PAYMENT_REFUNDED` بعد نجاحه
   * فيسري المسار نفسه الذي يسري على استرداد بُدئ من لوحة البوابة — مسار واحد
   * لا مساران يتباعدان.
   */
  refund(params: RefundParams): Promise<RefundResult>;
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
