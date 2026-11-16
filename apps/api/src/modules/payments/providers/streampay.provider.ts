import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  GatewayRequestRejectedError,
  GatewayUnavailableError,
} from './gateway-errors';
import type {
  CreatePaymentParams,
  CreatePaymentResult,
  IPaymentProvider,
  LinkPaymentObservation,
  ProviderPaymentState,
  PaymentLinkState,
  PaymentProductRef,
  RefundParams,
  RefundResult,
  VerifiedWebhook,
} from './payment-provider.interface';

const DEFAULT_API_BASE = 'https://stream-app-service.streampay.sa/api/v2';
// One deadline includes connection, headers and the entire response body.
const REQUEST_TIMEOUT_MS = 15_000;
/** نافذة سماح لطابع الوقت لمنع إعادة التشغيل (replay) */
const SIGNATURE_TOLERANCE_SEC = 300;

interface StreamPayProduct {
  id: string;
  price: string | number;
  type?: string;
}
interface StreamPayPaymentLink {
  id: string;
  url: string;
}
/** The fields of StreamPay's PaymentLink object this integration reads. */
interface StreamPayLinkDetails {
  id?: string;
  url?: string;
  status?: string | null;
  valid_until?: string | null;
}

/**
 * Only the documented shape is trusted: the PaymentLink object at the top
 * level of the response, with `status` one of the documented
 * PaymentLinkStatus values. Anything else — a wrapper object, a missing or
 * unrecognised field — is `UNKNOWN`, never a guess at ACTIVE or CLOSED.
 */
const LINK_STATUSES = new Set(['ACTIVE', 'INACTIVE', 'COMPLETED'] as const);

function linkStatus(link: unknown): PaymentLinkState['status'] {
  const status = (link as StreamPayLinkDetails | null)?.status;
  return typeof status === 'string' && LINK_STATUSES.has(status as 'ACTIVE')
    ? (status as 'ACTIVE' | 'INACTIVE' | 'COMPLETED')
    : 'UNKNOWN';
}

function linkValidUntil(link: unknown): Date | null {
  const value = (link as StreamPayLinkDetails | null)?.valid_until;
  return typeof value === 'string' ? (parseDate(value) ?? null) : null;
}

/** `/insights` → `amount_collected` (decimal string). Unparseable = unknown. */
function collectedAmount(insights: unknown): number | null {
  const value = (insights as { amount_collected?: unknown } | null)?.amount_collected;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (typeof value === 'string' && !/^\d+(\.\d+)?$/.test(value.trim())) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}
interface StreamPayInvoice {
  id: string;
  payment_link_id?: string | null;
  subscription_id?: string | null;
  period_end?: string | null;
  total_amount?: string | number | null;
}
/** `GET /invoices` → `data[]` with `include_payments=true` (StreamPay v2 OpenAPI). */
interface StreamPayInvoicePayment {
  id?: string | null;
  amount?: string | number | null;
  currency?: string | null;
  current_status?: string | null;
}
interface StreamPayInvoiceListItem {
  id?: string | null;
  payment_link_id?: string | null;
  currency?: string | null;
  payments?: StreamPayInvoicePayment[] | null;
}
/** PaymentStatusEnum values that mean the money was collected. */
const COLLECTED_PAYMENT_STATUSES = new Set(['SUCCEEDED', 'SETTLED']);

interface StreamPaySubscription {
  id: string;
  latest_invoice_id?: string | null;
  current_period_end?: string | null;
  amount?: string | number | null;
}

/** أحداث تعني «وصلنا مال» */
const PAID_EVENTS = new Set([
  'PAYMENT_SUCCEEDED',
  'PAYMENT_MARKED_AS_PAID',
  // اكتمال الفاتورة = دورة الاشتراك تجدّدت بنجاح (توثيق StreamPay)
  'INVOICE_COMPLETED',
  // موجود في لوحة StreamPay وغير موثّق — ندعمه احتياطاً لأن التجديد
  // يجب أن يعمل أياً كان الحدث الذي ترسله البوابة فعلياً
  'SUBSCRIPTION_CYCLE_RENEWED_SUCCESSFULLY',
]);

/** أحداث تعني فشل/إلغاء الدفع */
const FAILED_EVENTS = new Set([
  'PAYMENT_FAILED',
  'PAYMENT_CANCELED',
  'PAYMENT_LINK_PAY_ATTEMPT_FAILED',
  'SUBSCRIPTION_CYCLE_RENEWAL_FAILED',
]);

interface StreamPayWebhookBody {
  event_type?: string;
  entity_id?: string;
  entity_type?: string;
  data?: {
    payment?: { id?: string; amount?: string | number };
    invoice?: {
      id?: string;
      total_amount?: string | number | null;
      payment_link_id?: string | null;
      subscription_id?: string | null;
      period_end?: string | null;
      custom_metadata?: Record<string, unknown>;
    };
    subscription?: {
      id?: string;
      current_period_end?: string | null;
      custom_metadata?: Record<string, unknown>;
    };
    payment_link?: { id?: string; custom_metadata?: Record<string, unknown> };
    custom_metadata?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
  };
}

/**
 * يدمج كل أوعية الميتاداتا الممكنة في خريطة نصّية.
 * الأخير يفوز، والقيم غير البدائية (كائنات متداخلة) تُتجاهل.
 */
function flattenMetadata(
  ...sources: Array<Record<string, unknown> | undefined>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const source of sources) {
    if (!source) continue;
    for (const [key, value] of Object.entries(source)) {
      if (value === null || value === undefined) continue;
      if (typeof value === 'object') continue;
      out[key] = String(value);
    }
  }
  return out;
}

function parseDate(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

/** "100", "100.5", "100.0000" → halalas; anything not exactly representable → null. */
export function exactMinor(value?: string | number | null): bigint | null {
  const text = typeof value === 'number' ? String(value) : value;
  const match = typeof text === 'string' ? /^(\d{1,15})(?:\.(\d+))?$/.exec(text.trim()) : null;
  if (!match) return null;
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (fraction.length > 2) return null;
  return BigInt(match[1]!) * 100n + BigInt(fraction.padEnd(2, '0'));
}

function toNumber(value?: string | number | null): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** خريطة خطط إترا إلى دورة فوترة StreamPay */
const PLAN_INTERVALS: Record<string, { interval: string; count: number }> = {
  MONTHLY: { interval: 'MONTH', count: 1 },
  YEARLY: { interval: 'YEAR', count: 1 },
};

/**
 * تحقق نقيّ من توقيع webhook الخاص بـ StreamPay.
 * الترويسة: `t={timestamp},v1={hmac}` — HMAC-SHA256 لـ `"{t}.{rawBody}"` بالمفتاح السري.
 * منفصل عن الـ class ليكون قابلاً للاختبار مباشرة.
 */
export function verifyStreamPaySignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowSec: number = Math.floor(Date.now() / 1000),
): boolean {
  if (!header || !secret) return false;

  const fields = new Map<string, string>();
  for (const part of header.split(',')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    fields.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  const t = fields.get('t');
  const v1 = fields.get('v1');
  if (!t || !v1) return false;

  const ts = Number(t);
  if (!Number.isFinite(ts)) return false;
  if (Math.abs(nowSec - ts) > SIGNATURE_TOLERANCE_SEC) return false;

  const expected = createHmac('sha256', secret)
    .update(`${t}.${rawBody}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(v1, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

/**
 * بوابة StreamPay (streampay.sa).
 * نموذجها قائم على كتالوج منتجات: كل عنصر في رابط الدفع يشير لمنتج موجود.
 * لذا نعكس دورات/خطط إترا كمنتجات StreamPay تلقائياً ونخزّن معرّفاتها.
 */
@Injectable()
export class StreamPayProvider implements IPaymentProvider {
  readonly name = 'STREAMPAY' as const;
  /**
   * ردّ البوابة الحرفيّ على ما دونه:
   * `422 {"msg":"Value error, greater than or equal to 1","input":{"price":0.5}}`
   */
  readonly minAmount = 1;
  private readonly logger = new Logger(StreamPayProvider.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async createPayment(
    params: CreatePaymentParams,
  ): Promise<CreatePaymentResult> {
    if (!params.productRef) {
      throw new Error('StreamPay يتطلب productRef لتحديد المنتج المُباع');
    }
    const productId = await this.ensureProduct(params.productRef, params);

    const link = await this.request<StreamPayPaymentLink>(
      'POST',
      '/payment_links',
      {
        name: params.description,
        currency: params.currency,
        items: [{ product_id: productId, quantity: 1 }],
        custom_metadata: params.metadata,
        success_redirect_url: params.callbackUrl,
        failure_redirect_url: this.withStatus(params.callbackUrl, 'failed'),
        max_number_of_payments: 1,
        // بلا تاريخ انتهاء كان الرابط يقبل الدفع إلى الأبد بالسعر والكوبون
        // اللذين أُنشئ بهما (P-01). البوابة نفسها تفرضه.
        ...(params.expiresAt ? { valid_until: params.expiresAt.toISOString() } : {}),
      },
    );

    return { providerPaymentId: link.id, paymentUrl: link.url };
  }

  /**
   * `PATCH /payment_links/{id}/status` بـ`INACTIVE` (توثيق StreamPay v2):
   * الرابط لا يقبل دفعاً جديداً، والدفعات الجارية لحظتها لا تتأثّر.
   */
  async deactivatePaymentLink(providerPaymentId: string): Promise<PaymentLinkState> {
    const link = await this.request<StreamPayLinkDetails>(
      'PATCH',
      `/payment_links/${encodeURIComponent(providerPaymentId)}/status`,
      {
        status: 'INACTIVE',
        deactivate_message: 'انتهت صلاحية رابط الدفع — ابدأ عملية شراء جديدة من صفحة المعسكر.',
      },
    );
    // The PATCH response is the PaymentLink object (StreamPay v2 docs); its
    // `status` is the confirmation, not the fact that the request was sent.
    return {
      status: linkStatus(link),
      validUntil: linkValidUntil(link),
      amountCollected: null,
    };
  }

  /**
   * Read-only: `GET /payment_links/{id}` (status, valid_until) and
   * `GET /payment_links/{id}/insights` (amount_collected).
   */
  async inspectPaymentLink(providerPaymentId: string): Promise<PaymentLinkState> {
    const id = encodeURIComponent(providerPaymentId);
    const [link, insights] = await Promise.all([
      this.request<StreamPayLinkDetails>('GET', `/payment_links/${id}`),
      this.request<{ amount_collected?: string | number | null }>(
        'GET',
        `/payment_links/${id}/insights`,
      ),
    ]);
    if (typeof link?.id === 'string' && link.id !== providerPaymentId) {
      throw new Error('StreamPay response for another payment link');
    }
    return {
      status: linkStatus(link),
      validUntil: linkValidUntil(link),
      amountCollected: collectedAmount(insights),
      ...(link?.id === providerPaymentId && typeof link.url === 'string' && link.url.startsWith('https://')
        ? { paymentUrl: link.url } : {}),
    };
  }

  /**
   * الدفعة المحصَّلة على رابط الدفع كما تعلنها البوابة — شبكة الأمان حين لا
   * يصل الـwebhook (عنوان قديم، انقطاع، تعطيل من لوحة البوابة). قراءة فقط:
   * `GET /invoices?payment_link_id=…&include_payments=true`.
   *
   * لا يُقبل إلا ما تعلنه البوابة صراحةً: فاتورة **لهذا الرابط** (الفلتر من
   * الخادم، وردٌّ يتجاهله لا يُسوّي رابطاً آخر) فيها دفعة `SUCCEEDED`/`SETTLED`.
   * المحاولة الفاشلة والمستردّة والجارية ليست دفعاً ⇒ `null`، فلا تُقلب دفعتنا
   * فشلاً من هنا: المشتري قد يعيد المحاولة على الرابط نفسه.
   */
  async fetchLinkPayment(providerLinkId: string): Promise<VerifiedWebhook | null> {
    const page = await this.request<{ data?: unknown }>(
      'GET',
      `/invoices?payment_link_id=${encodeURIComponent(providerLinkId)}&include_payments=true&limit=10`,
    );
    const invoices = Array.isArray(page?.data)
      ? (page.data as Array<StreamPayInvoiceListItem | null>)
      : [];
    for (const invoice of invoices) {
      if (!invoice?.id || invoice.payment_link_id !== providerLinkId) continue;
      const collected = (invoice.payments ?? []).filter(
        (payment): payment is StreamPayInvoicePayment & { id: string } =>
          typeof payment?.id === 'string' &&
          COLLECTED_PAYMENT_STATUSES.has(payment.current_status ?? ''),
      );
      const first = collected[0];
      if (!first) continue;
      return {
        providerPaymentId: first.id,
        verifiedPaymentId: first.id,
        status: 'paid',
        // المجموع لا الأولى: دفعتان على فاتورة واحدة تُبلَّغان كعدم تطابق مبلغ.
        amount: collected.reduce((sum, payment) => sum + toNumber(payment.amount), 0),
        currency: first.currency ?? invoice.currency ?? undefined,
        metadata: {},
        eventType: 'GATEWAY_RECONCILIATION',
        providerLinkId,
        providerInvoiceId: invoice.id,
      };
    }
    return null;
  }

  /**
   * All attempts on the link, any status (`GET /invoices?payment_link_id=…&include_payments=true`,
   * the endpoint `fetchLinkPayment` already relies on). An invoice for another link is ignored.
   */
  async listLinkPayments(providerLinkId: string): Promise<LinkPaymentObservation[]> {
    const limit = 100;
    const page = await this.request<{ data?: unknown; pagination?: { has_next_page?: boolean } }>(
      'GET',
      `/invoices?payment_link_id=${encodeURIComponent(providerLinkId)}&include_payments=true&limit=${limit}`,
    );
    if (!Array.isArray(page?.data)) throw new Error('StreamPay invoices response without data[]');
    if (page.pagination?.has_next_page || page.data.length >= limit) {
      throw new Error('StreamPay invoice results may be incomplete');
    }
    const observations: LinkPaymentObservation[] = [];
    for (const invoice of page.data as Array<StreamPayInvoiceListItem | null>) {
      if (invoice?.payment_link_id !== providerLinkId) continue;
      if (!invoice.id || !Array.isArray(invoice.payments)) throw new Error('StreamPay invoice missing payment attempts');
      for (const payment of invoice.payments) {
        if (typeof payment?.id !== 'string') throw new Error('StreamPay payment attempt missing id');
        observations.push({
          id: payment.id,
          status: typeof payment.current_status === 'string' ? payment.current_status : 'UNKNOWN',
          amountMinor: exactMinor(payment.amount),
        });
      }
    }
    if (!observations.length && page.data.some(invoice => invoice?.payment_link_id !== providerLinkId)) {
      throw new Error('StreamPay returned invoices for another link');
    }
    return observations;
  }

  /** `GET /payments/{id}`: `current_status`, `amount`, `amount_refunded` (sum of refund rows). */
  async inspectPayment(providerPaymentId: string): Promise<ProviderPaymentState> {
    const payment = await this.request<{
      id?: string; current_status?: string | null; amount?: string | number | null; amount_refunded?: string | number | null;
    }>('GET', `/payments/${encodeURIComponent(providerPaymentId)}`);
    if (payment?.id !== providerPaymentId) throw new Error('StreamPay payment response for another id');
    return {
      id: payment.id,
      status: typeof payment.current_status === 'string' ? payment.current_status : 'UNKNOWN',
      amountMinor: exactMinor(payment.amount),
      // A missing refunded figure is unknown, never zero.
      refundedMinor: payment.amount_refunded === undefined || payment.amount_refunded === null ? null : exactMinor(payment.amount_refunded),
    };
  }

  async verifyWebhook(
    rawBody: string,
    signature?: string,
  ): Promise<VerifiedWebhook> {
    const secret = this.config.get<string>('STREAMPAY_WEBHOOK_SECRET');
    if (!secret) {
      // بدون سرّ لا يمكن التحقق → نرفض بدل الوثوق بالجسم
      throw new UnauthorizedException('STREAMPAY_WEBHOOK_SECRET غير مهيّأ');
    }
    if (!verifyStreamPaySignature(rawBody, signature, secret)) {
      throw new UnauthorizedException('توقيع webhook غير صالح');
    }

    const body = JSON.parse(rawBody) as StreamPayWebhookBody;
    const data = body.data ?? {};
    const event = body.event_type ?? '';

    const status: VerifiedWebhook['status'] =
      event === 'PAYMENT_REFUNDED'
        ? 'refunded'
        : PAID_EVENTS.has(event)
          ? 'paid'
          : FAILED_EVENTS.has(event)
            ? 'failed'
            : 'pending';

    // StreamPay يمرّر custom_metadata الخاص برابط الدفع تحت `data.metadata`
    // (كما في التوثيق)؛ نقبل كل الأشكال الممكنة حتى لا نفقد paymentId.
    const metadata = flattenMetadata(
      data.invoice?.custom_metadata,
      data.subscription?.custom_metadata,
      data.payment_link?.custom_metadata,
      data.custom_metadata,
      data.metadata,
    );

    let providerInvoiceId =
      data.invoice?.id ??
      (body.entity_type === 'INVOICE' ? body.entity_id : undefined);
    let providerLinkId = data.payment_link?.id ?? data.invoice?.payment_link_id;
    let providerSubscriptionId =
      data.subscription?.id ??
      data.invoice?.subscription_id ??
      (body.entity_type === 'SUBSCRIPTION' ? body.entity_id : undefined);
    let periodEnd = parseDate(
      data.invoice?.period_end ?? data.subscription?.current_period_end,
    );
    let amount = toNumber(data.payment?.amount ?? data.invoice?.total_amount);

    // حدث تجديد على مستوى الاشتراك لا يحمل فاتورة — نجلب الاشتراك لنأخذ
    // آخر فاتورة (مفتاح تفرّد الدورة) ونهاية الدورة.
    if (status === 'paid' && !providerInvoiceId && providerSubscriptionId) {
      const subscription = await this.getSubscription(providerSubscriptionId);
      if (subscription) {
        providerInvoiceId = subscription.latest_invoice_id ?? undefined;
        periodEnd = periodEnd ?? parseDate(subscription.current_period_end);
        if (!amount) amount = toNumber(subscription.amount);
      }
    }

    // حمولة أحداث الفواتير مختصرة ({id, url}) — نجلب الفاتورة لنعرف
    // رابط الدفع الأصلي والاشتراك ونهاية الدورة (مفاتيح ربط التجديد).
    if (
      providerInvoiceId &&
      (!providerLinkId || !providerSubscriptionId || !periodEnd)
    ) {
      const invoice = await this.getInvoice(providerInvoiceId);
      if (invoice) {
        providerLinkId = providerLinkId ?? invoice.payment_link_id ?? undefined;
        providerSubscriptionId =
          providerSubscriptionId ?? invoice.subscription_id ?? undefined;
        periodEnd = periodEnd ?? parseDate(invoice.period_end);
        if (!amount) amount = toNumber(invoice.total_amount);
      }
    }

    return {
      providerPaymentId: data.payment?.id ?? body.entity_id ?? '',
      verifiedPaymentId:
        data.payment?.id ??
        (body.entity_type === 'PAYMENT' ? body.entity_id : undefined),
      status,
      amount,
      metadata,
      eventType: event,
      providerLinkId: providerLinkId ?? undefined,
      providerSubscriptionId: providerSubscriptionId ?? undefined,
      providerInvoiceId: providerInvoiceId ?? undefined,
      periodEnd,
    };
  }

  private async getSubscription(
    id: string,
  ): Promise<StreamPaySubscription | null> {
    try {
      return await this.request<StreamPaySubscription>(
        'GET',
        `/subscriptions/${id}`,
      );
    } catch (err) {
      this.logger.warn(`تعذّر جلب اشتراك StreamPay ${id}: ${String(err)}`);
      return null;
    }
  }

  private async getInvoice(id: string): Promise<StreamPayInvoice | null> {
    try {
      return await this.request<StreamPayInvoice>('GET', `/invoices/${id}`);
    } catch (err) {
      this.logger.warn(`تعذّر جلب فاتورة StreamPay ${id}: ${String(err)}`);
      return null;
    }
  }

  // ----- المنتجات (عكس دورات/خطط إترا في StreamPay) -----

  private async ensureProduct(
    ref: PaymentProductRef,
    params: CreatePaymentParams,
  ): Promise<string> {
    // الاشتراكات منتجات متكررة (تولّد subscription في StreamPay وتُجدَّد تلقائياً)،
    // والدورات منتجات لمرة واحدة.
    const recurring = ref.kind === 'subscription';
    const desiredType = recurring ? 'RECURRING' : 'ONE_OFF';
    const cacheKey = this.productKey(ref, params.amount);

    // أعِد استخدام المنتج فقط إن طابق السعر **والنوع**؛ وإلا أنشئ منتجاً صحيحاً
    // (منتجات الاشتراك القديمة أُنشئت ONE_OFF فلا تُجدَّد — يجب استبدالها).
    for (const candidate of [
      await this.settingProductId(cacheKey),
      ...(await this.legacyProductIds(ref)),
    ]) {
      if (!candidate) continue;
      const existing = await this.getProduct(candidate);
      if (
        existing &&
        Number(existing.price) === params.amount &&
        (existing.type ?? desiredType) === desiredType
      ) {
        // ترحيل صامت: ما وُجد بالمسار القديم يُقيَّد بالمفتاح الجديد فلا
        // يُبحث عنه مرّتين ولا يُنشأ له بديل.
        await this.saveSettingProductId(cacheKey, candidate);
        return candidate;
      }
    }

    const interval = recurring ? PLAN_INTERVALS[ref.id] : undefined;
    if (recurring && !interval) {
      throw new Error(`خطة اشتراك غير معروفة لـ StreamPay: ${ref.id}`);
    }

    const created = await this.request<StreamPayProduct>('POST', '/products', {
      name: ref.name,
      price: params.amount,
      currency: params.currency,
      type: desiredType,
      ...(interval
        ? {
            recurring_interval: interval.interval,
            recurring_interval_count: interval.count,
          }
        : {}),
      external_metadata: { etra_kind: ref.kind, etra_id: ref.id },
    });

    await this.saveSettingProductId(cacheKey, created.id);

    // العمود يبقى مرجعاً بشرياً لمنتج الدورة، ويُملأ مرّة واحدة فقط.
    // الكتابة فوقه هي ما كان يمحو منتج السعر الكامل عند أول شراء بخصم.
    if (ref.kind === 'course' && !(await this.courseProductId(ref.id))) {
      await this.prisma.course.update({
        where: { id: ref.id },
        data: { streampayProductId: created.id },
      });
    }
    return created.id;
  }

  /**
   * مفتاح المخبَّأ يحوي **المبلغ** عمداً.
   *
   * كتالوج StreamPay لا يعرف خصماً: كل سعر منتجٌ مستقل. وحين كان المعرّف
   * يُخزَّن للدورة وحدها كان شراءٌ بكوبون يكتب المنتج المخفَّض فوق منتج السعر
   * الكامل، فيُنشئ المشتري التالي منتجاً ثالثاً، وهكذا — كتالوج ينمو بعدد
   * المبيعات لا بعدد الأسعار.
   */
  private productKey(ref: PaymentProductRef, amount: number): string {
    const kind = ref.kind === 'bootcamp_seats' ? 'bootcamp-seats' : ref.kind === 'course' ? 'course' : 'sub';
    return `streampay:product:${kind}:${ref.id}:${amount}`;
  }

  /** ما خُزّن قبل إدخال المفتاح المتضمِّن للسعر — يُقبل إن طابق سعره ونوعه. */
  private async legacyProductIds(
    ref: PaymentProductRef,
  ): Promise<Array<string | null>> {
    if (ref.kind === 'bootcamp_seats') return [];
    return ref.kind === 'course'
      ? [await this.courseProductId(ref.id)]
      : [await this.settingProductId(`streampay:product:sub:${ref.id}`)];
  }

  private async courseProductId(courseId: string): Promise<string | null> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { streampayProductId: true },
    });
    return course?.streampayProductId ?? null;
  }

  private async settingProductId(key: string): Promise<string | null> {
    const setting = await this.prisma.setting.findUnique({ where: { key } });
    return typeof setting?.value === 'string' ? setting.value : null;
  }

  private async saveSettingProductId(
    key: string,
    productId: string,
  ): Promise<void> {
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: productId, group: 'streampay' },
      update: { value: productId },
    });
  }

  private async getProduct(id: string): Promise<StreamPayProduct | null> {
    try {
      return await this.request<StreamPayProduct>('GET', `/products/${id}`);
    } catch (err) {
      this.logger.warn(`تعذّر جلب منتج StreamPay ${id}: ${String(err)}`);
      return null;
    }
  }

  /**
   * استرداد دفعة.
   *
   * ⚠️ ما نخزّنه في `moyasarPaymentId` هو معرّف **رابط الدفع** لا معرّف
   * الدفعة، ومسار الاسترداد يقبل معرّف الدفعة وحده. فنحلّه أولاً عبر الفاتورة
   * المرتبطة، ثم نستردّ.
   */
  async refund(params: RefundParams): Promise<RefundResult> {
    const paymentId = await this.resolvePaymentId(params);
    if (!paymentId) {
      throw new Error(
        'تعذّر تحديد الدفعة لدى StreamPay — نفّذ الاسترداد من لوحة StreamPay.',
      );
    }

    const refunded = await this.request<Record<string, unknown>>('POST', `/payments/${encodeURIComponent(paymentId)}/refund`, {
      refund_reason: params.reason,
      ...(params.note ? { refund_note: params.note.slice(0, 512) } : {}),
    });

    const confirmed = refunded?.id === paymentId && refunded.current_status === 'REFUNDED'
      && typeof refunded.currency === 'string' && refunded.currency.toUpperCase() === 'SAR'
      && (typeof refunded.amount === 'number' || typeof refunded.amount === 'string')
      && exactMinor(refunded.amount) === exactMinor(params.amount);
    return { providerRefundId: paymentId, ...(confirmed ? { confirmed: true } : {}) };
  }

  /** يحوّل ما نخزّنه إلى معرّف الدفعة لدى StreamPay. */
  private async resolvePaymentId(params: RefundParams): Promise<string | null> {
    if (params.verifiedPaymentId) return params.verifiedPaymentId;
    if (!params.providerInvoiceId) return null;
    try {
      const page = await this.request<{ items?: Array<{ id?: string }> }>(
        'GET',
        `/payments?invoice_id=${encodeURIComponent(params.providerInvoiceId)}&limit=1`,
      );
      return page.items?.[0]?.id ?? null;
    } catch (err) {
      this.logger.warn(`تعذّر حلّ معرّف دفعة StreamPay: ${String(err)}`);
      return null;
    }
  }

  // ----- عميل REST -----

  private apiBase(): string {
    return (
      this.config.get<string>('STREAMPAY_API_BASE') ?? DEFAULT_API_BASE
    ).replace(/\/+$/, '');
  }

  private authHeader(): string {
    const key = this.config.get<string>('STREAMPAY_API_KEY');
    const secret = this.config.get<string>('STREAMPAY_API_SECRET');
    if (!key || !secret) {
      throw new Error('STREAMPAY_API_KEY / STREAMPAY_API_SECRET غير مهيّأة');
    }
    return Buffer.from(`${key}:${secret}`).toString('base64');
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const controller = new AbortController();
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      deadlineTimer = setTimeout(() => {
        const error = new GatewayUnavailableError('انتهت مهلة طلب StreamPay');
        // Settle independently of fetch/body abort cooperation, then cancel I/O.
        reject(error);
        controller.abort(error);
      }, REQUEST_TIMEOUT_MS);
    });
    try {
      return await Promise.race([
        (async () => {
          const res = await fetch(`${this.apiBase()}${path}`, {
            method,
            headers: {
              'Content-Type': 'application/json',
              'x-api-key': this.authHeader(),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: controller.signal,
          });
          if (!res.ok) {
            const text = await res.text();
            this.logger.error(`StreamPay ${method} ${path} → ${res.status} ${text}`);
            if (res.status >= 400 && res.status < 500 && res.status !== 408) {
              throw new GatewayRequestRejectedError(`فشل طلب StreamPay (${res.status})`, res.status);
            }
            throw new GatewayUnavailableError(`فشل طلب StreamPay (${res.status})`, res.status);
          }
          return (await res.json()) as T;
        })(),
        deadline,
      ]);
    } finally {
      clearTimeout(deadlineTimer);
    }
  }

  private withStatus(url: string, status: string): string {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}status=${status}`;
  }
}
