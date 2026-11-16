export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export type PaymentProviderName = 'MOYASAR' | 'MOCK' | 'STREAMPAY' | 'TABBY';

/** دفعة سابقة للمشتري كما هي في سجلّنا — تحتاجها بوابات التقسيط لتقييمه. */
export interface PaymentHistoryEntry {
  purchasedAt: Date;
  amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  /** بوابة الدفعة كما خُزّنت (`STREAMPAY`، `OFFLINE`، …) */
  provider: string;
  title: string;
}

/**
 * المشتري كما نعرفه **فعلاً** — لا حقل يُملأ بقيمة مصطنعة. بوابات التقسيط
 * (تابي) تشترطه؛ بوابات البطاقة تتجاهله.
 */
export interface PaymentBuyer {
  userId: string;
  name: string;
  email: string;
  /** بصيغة `+9665XXXXXXXX` */
  phone: string;
  registeredSince: Date;
  emailVerified: boolean;
  /** دخل بحساب قوقل */
  socialConnected: boolean;
  /** الأحدث أولاً، بلا الدفعة الحالية، عشر على الأكثر */
  history: PaymentHistoryEntry[];
}

/**
 * بند الشراء بسعر قائمته وخصمه منفصلين.
 * `listPrice − discount` يساوي `CreatePaymentParams.amount` حرفياً — من
 * `checkout-pricing.ts` لا من حساب ثانٍ.
 */
export interface PaymentLineItem {
  title: string;
  listPrice: number;
  discount: number;
  productUrl?: string;
  imageUrl?: string;
}

/**
 * مرجع لما يُباع بمصطلحات إترا. تحتاجه البوابات القائمة على كتالوج منتجات
 * (مثل StreamPay) لتوفير/مطابقة منتج مقابل قبل إنشاء رابط الدفع.
 * البوابات الأخرى (Moyasar/Mock) تتجاهله.
 */
export interface PaymentProductRef {
  kind: 'course' | 'subscription' | 'guidance_package' | 'bootcamp_seats';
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
  /** المشتري وتاريخه — لبوابات التقسيط */
  buyer?: PaymentBuyer;
  /** البند بسعره وخصمه — لبوابات تفصّل الطلب */
  lineItem?: PaymentLineItem;
  /**
   * آخر لحظة يقبل فيها الرابط دفعاً جديداً. البوابة التي تدعمه تفرضه بنفسها
   * (`valid_until` لدى StreamPay)، فلا يبقى رابطٌ قديم صالحاً بشروط قديمة.
   */
  expiresAt?: Date;
}

export interface CreatePaymentResult {
  providerPaymentId: string;
  /** رابط صفحة الدفع لإعادة توجيه المستخدم */
  paymentUrl: string;
}

export interface VerifiedWebhook {
  providerPaymentId: string;
  /** A payment identifier verified as such, never an invoice/link event identifier. */
  verifiedPaymentId?: string;
  /**
   * `authorized`: المال محجوز لدى البوابة ولم يُؤكَّد تحصيله. لا يُمنح وصول
   * عليه — `PaymentsService` يطلب التحصيل (`capture`) أولاً ثم يسوّي.
   */
  status: 'paid' | 'failed' | 'pending' | 'refunded' | 'authorized';
  amount: number;
  /** رمز ISO كما أعلنته البوابة — يُطابَق بعملة الدفعة حين يوجد */
  currency?: string;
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
  /** Trusted payment-only reference saved from a verified gateway event. */
  verifiedPaymentId?: string;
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
  /** مفتاح التكرار لدى البوابات التي تدعمه — معرّف دفعة إترا */
  referenceId?: string;
}

export interface CaptureParams {
  providerPaymentId: string;
  /** بالريال — المبلغ كاملاً */
  amount: number;
  /** مفتاح التكرار: مشتقّ من الدفعة لا من الوقت */
  referenceId: string;
}

export interface RefundResult {
  /** معرّف عملية الاسترداد لدى البوابة، إن أعادته */
  providerRefundId?: string;
  /** Explicit full-refund confirmation from the provider, never inferred from HTTP acceptance. */
  confirmed?: boolean;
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
  /**
   * تأكيد تحصيل مال محجوز (`authorized`). اختياري: بوابات البطاقة تحصّل
   * فوراً. يجب أن يكون آمناً عند التكرار بالمفتاح نفسه.
   */
  capture?(params: CaptureParams): Promise<void>;
  /**
   * حالة الدفعة من البوابة نفسها — مصدر الحقيقة للمزامنة عند العودة وللمهمة
   * المجدولة، حين لا يصل الـwebhook.
   */
  fetchPayment?(providerPaymentId: string): Promise<VerifiedWebhook>;
  /**
   * للبوابات التي نخزّن لها معرّف **رابط الدفع** لا معرّف الدفعة (StreamPay):
   * الدفعة المحصَّلة على هذا الرابط كما تعلنها البوابة، أو `null` إن لم
   * يُحصَّل عليه شيء بعد. قراءة فقط.
   *
   * منفصلة عن `fetchPayment` عمداً: وجود تلك يفعّل مطابقة معرّف الدفعة
   * بالمحفوظ (`identityMismatch`)، وأحداث StreamPay تحمل معرّف الدفعة لا الرابط
   * فكانت ستُرفض كلها.
   */
  fetchLinkPayment?(providerLinkId: string): Promise<VerifiedWebhook | null>;
  /**
   * يوقف رابط الدفع فلا يقبل دفعاً **جديداً**. آمن عند التكرار، ويعيد الحالة
   * التي أعلنتها البوابة في ردّها — الإرسال وحده ليس تأكيداً.
   *
   * ⚠️ لا يعني أن الرابط لن يُسوّى أبداً: الدفعات الجارية لحظة الإيقاف تكتمل
   * (توثيق StreamPay)، ولذلك لا يُحرَّر حجزٌ إلا بعد مهلة من الإيقاف.
   * يرمي `GatewayRequestRejectedError` حين ترفض البوابة الإيقاف (4xx).
   */
  deactivatePaymentLink?(providerPaymentId: string): Promise<PaymentLinkState>;
  /**
   * قراءة حالة الرابط لدى البوابة — لا يعدّل شيئاً. مصدر التأكيد قبل تحرير أي
   * حجز: هل ما زال يقبل دفعاً، وهل حُصّل عليه مال.
   */
  inspectPaymentLink?(providerPaymentId: string): Promise<PaymentLinkState>;
  /**
   * Every payment attempt the provider holds for this link, whatever its status.
   * Read-only; used as finality evidence for wallet holds, never to settle by itself.
   */
  listLinkPayments?(providerLinkId: string): Promise<LinkPaymentObservation[]>;
  /**
   * One provider payment as the provider sees it now: status, amount and the cumulative
   * refunded amount. Read-only; the source of truth for partial refunds and late payments.
   */
  inspectPayment?(providerPaymentId: string): Promise<ProviderPaymentState>;
}

export interface ProviderPaymentState {
  id: string;
  status: string;
  /** null when the provider's figure is missing or not exact to the halala */
  amountMinor: bigint | null;
  refundedMinor: bigint | null;
}

/** One provider payment on a link. `amountMinor` is null when the amount is not exact. */
export interface LinkPaymentObservation {
  id: string;
  /** PaymentStatusEnum as the provider spells it; unknown values are kept verbatim. */
  status: string;
  amountMinor: bigint | null;
}

/** ما تعلنه البوابة عن رابط دفع. `null`/`UNKNOWN` = لم تُعلنه (لا يُفترض). */
export interface PaymentLinkState {
  /**
   * PaymentLinkStatus الموثَّق لدى StreamPay. `UNKNOWN` حين يغيب الحقل أو تأتي
   * قيمة غير موثَّقة أو بنية ردّ غير البنية الموثَّقة — لا يُقرأ «فعّالاً» ولا «مغلقاً».
   */
  status: 'ACTIVE' | 'INACTIVE' | 'COMPLETED' | 'UNKNOWN';
  /** `valid_until` كما تحفظه البوابة */
  validUntil: Date | null;
  /** المحصَّل فعلاً على الرابط بالريال (`/insights`) */
  amountCollected: number | null;
  paymentUrl?: string;
}
