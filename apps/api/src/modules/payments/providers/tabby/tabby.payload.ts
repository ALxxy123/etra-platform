import { roundSar } from '../../../coupons/coupon-discount';
import type {
  PaymentBuyer,
  PaymentHistoryEntry,
  PaymentLineItem,
  VerifiedWebhook,
} from '../payment-provider.interface';

/**
 * حمولات تابي — دوال خالصة بلا شبكة ولا Nest، ليُختبر كل حقل يفحصه فريق
 * اعتماد تابي دون خادم.
 *
 * مرجع الحقول: https://docs.tabby.ai/api-reference/checkout/session-payload-model
 */

/**
 * ⚠️ منتجات إترا رقمية ولا نعرف عنوان الطالب — ولا نحتاجه.
 *
 * `shipping_address` إلزامي في مخطط تابي، والبيئة التجريبية تقبل حذفه. لم
 * نختلق عنواناً للطالب: هذا ثابت واحد صريح يقول «توصيل رقمي»، وهو سؤال مفتوح
 * مع فريق تكامل تابي. تغييره هنا وحده.
 */
export const DIGITAL_DELIVERY_ADDRESS = {
  city: 'Online',
  address: 'Digital delivery — etra.sa',
  zip: '00000',
} as const;

const CATEGORY = 'Education';
const LANG = 'ar';

/** مبلغ تابي: نصّ بمنزلتين، بالتقريب نفسه الذي تُحسب به أسعار إترا. */
export function money(value: number): string {
  return roundSar(value).toFixed(2);
}

interface TabbyBuyer {
  name: string;
  email: string;
  phone: string;
}

interface TabbyItem {
  title: string;
  quantity: number;
  unit_price: string;
  category: string;
  reference_id?: string;
  product_url?: string;
  image_url?: string;
  is_refundable?: boolean;
}

interface TabbyOrderHistoryEntry {
  purchased_at: string;
  amount: string;
  status: 'new' | 'complete' | 'refunded' | 'canceled';
  payment_method?: 'card';
  buyer: TabbyBuyer;
  shipping_address: typeof DIGITAL_DELIVERY_ADDRESS;
  items: TabbyItem[];
}

interface TabbyBuyerHistory {
  registered_since: string;
  loyalty_level: number;
  is_email_verified: boolean;
  is_social_networks_connected: boolean;
}

interface PaymentHistorySimple {
  unique_account_identifier: string;
  paid_before_flag: boolean;
  date_of_last_paid_purchase?: string;
  date_of_first_paid_purchase?: string;
}

export interface TabbySessionRequest {
  payment: {
    amount: string;
    currency: string;
    description: string;
    buyer: TabbyBuyer;
    shipping_address: typeof DIGITAL_DELIVERY_ADDRESS;
    order: {
      reference_id: string;
      tax_amount: string;
      shipping_amount: string;
      discount_amount: string;
      items: TabbyItem[];
    };
    buyer_history: TabbyBuyerHistory;
    order_history: TabbyOrderHistoryEntry[];
    meta: { order_id: string; customer: string };
    attachment?: {
      body: { payment_history_simple: PaymentHistorySimple };
      content_type: string;
    };
  };
  lang: typeof LANG;
  merchant_code: string;
  merchant_urls: { success: string; cancel: string; failure: string };
}

export interface TabbyPrescoreRequest {
  payment: {
    amount: string;
    currency: string;
    buyer: TabbyBuyer;
    buyer_history: TabbyBuyerHistory;
    order_history: TabbyOrderHistoryEntry[];
  };
  lang: typeof LANG;
  merchant_code: string;
}

const HISTORY_LIMIT = 10;

const HISTORY_STATUS: Record<
  PaymentHistoryEntry['status'],
  TabbyOrderHistoryEntry['status']
> = {
  PAID: 'complete',
  REFUNDED: 'refunded',
  FAILED: 'canceled',
  PENDING: 'new',
};

/**
 * تعداد تابي لا يعرف إلا `card` و`cod`. التحويل البنكي وتابي نفسه ليسا منهما،
 * فيُحذف الحقل (وهو اختياري) بدل وسم كاذب.
 */
const CARD_PROVIDERS = new Set(['STREAMPAY', 'MOYASAR']);

function tabbyBuyer(buyer: PaymentBuyer): TabbyBuyer {
  return { name: buyer.name, email: buyer.email, phone: buyer.phone };
}

function buyerHistory(buyer: PaymentBuyer): TabbyBuyerHistory {
  return {
    registered_since: buyer.registeredSince.toISOString(),
    // تعريف تابي: عدد المشتريات الناجحة بأي طريقة دفع.
    loyalty_level: buyer.history.filter((h) => h.status === 'PAID').length,
    is_email_verified: buyer.emailVerified,
    is_social_networks_connected: buyer.socialConnected,
  };
}

function orderHistory(buyer: PaymentBuyer): TabbyOrderHistoryEntry[] {
  return buyer.history.slice(0, HISTORY_LIMIT).map((entry) => ({
    purchased_at: entry.purchasedAt.toISOString(),
    amount: money(entry.amount),
    status: HISTORY_STATUS[entry.status],
    ...(CARD_PROVIDERS.has(entry.provider) ? { payment_method: 'card' as const } : {}),
    buyer: tabbyBuyer(buyer),
    shipping_address: DIGITAL_DELIVERY_ADDRESS,
    items: [
      {
        title: entry.title,
        quantity: 1,
        unit_price: money(entry.amount),
        category: CATEGORY,
      },
    ],
  }));
}

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

function paymentHistorySimple(buyer: PaymentBuyer): PaymentHistorySimple {
  const paid = buyer.history
    .filter((h) => h.status === 'PAID')
    .map((h) => h.purchasedAt.getTime());
  if (paid.length === 0) {
    return { unique_account_identifier: buyer.userId, paid_before_flag: false };
  }
  return {
    unique_account_identifier: buyer.userId,
    paid_before_flag: true,
    date_of_last_paid_purchase: isoDate(new Date(Math.max(...paid))),
    date_of_first_paid_purchase: isoDate(new Date(Math.min(...paid))),
  };
}

function withQuery(url: string, params: Record<string, string>): string {
  const parsed = new URL(url);
  for (const [key, value] of Object.entries(params)) {
    parsed.searchParams.set(key, value);
  }
  return parsed.toString();
}

export interface SessionInput {
  paymentId: string;
  merchantCode: string;
  /** صفحة النتيجة عندنا — يُضاف إليها `outcome` لكل رابط عودة */
  callbackUrl: string;
  currency: string;
  buyer: PaymentBuyer;
  lineItem: PaymentLineItem;
}

/**
 * جلسة الدفع الكاملة — تُنشأ عند ضغط «إكمال الطلب» وحده.
 *
 * الخصم (طالب + كوبون) على مستوى الطلب والبند بسعر قائمته، فتتحقق ثابتة تابي
 * `amount = Σ(unit_price × qty) − discount_amount` بالتقريب نفسه الذي حسب به
 * `checkout-pricing.ts` الإجمالي.
 */
export function buildSessionPayload(input: SessionInput): TabbySessionRequest {
  const { buyer, lineItem } = input;
  const item: TabbyItem = {
    title: lineItem.title,
    quantity: 1,
    unit_price: money(lineItem.listPrice),
    category: CATEGORY,
    reference_id: input.paymentId,
    is_refundable: true,
    ...(lineItem.productUrl ? { product_url: lineItem.productUrl } : {}),
    ...(lineItem.imageUrl ? { image_url: lineItem.imageUrl } : {}),
  };

  return {
    payment: {
      amount: money(lineItem.listPrice - lineItem.discount),
      currency: input.currency,
      description: lineItem.title,
      buyer: tabbyBuyer(buyer),
      shipping_address: DIGITAL_DELIVERY_ADDRESS,
      order: {
        reference_id: input.paymentId,
        tax_amount: '0.00',
        shipping_amount: '0.00',
        discount_amount: money(lineItem.discount),
        items: [item],
      },
      buyer_history: buyerHistory(buyer),
      order_history: orderHistory(buyer),
      meta: { order_id: input.paymentId, customer: buyer.userId },
      attachment: {
        body: { payment_history_simple: paymentHistorySimple(buyer) },
        content_type: 'application/vnd.tabby.v1+json',
      },
    },
    lang: LANG,
    merchant_code: input.merchantCode,
    merchant_urls: {
      success: withQuery(input.callbackUrl, { outcome: 'success' }),
      cancel: withQuery(input.callbackUrl, { outcome: 'cancel' }),
      failure: withQuery(input.callbackUrl, { outcome: 'failure' }),
    },
  };
}

export interface PrescoreInput {
  merchantCode: string;
  currency: string;
  amount: number;
  buyer: PaymentBuyer;
}

/**
 * الفحص المسبق (Background pre-scoring): الحمولة نفسها بلا طلب ولا روابط.
 * تابي توصي بإرسال أكثر من الحدّ الأدنى لرفع نسبة القبول.
 */
export function buildPrescorePayload(input: PrescoreInput): TabbyPrescoreRequest {
  return {
    payment: {
      amount: money(input.amount),
      currency: input.currency,
      buyer: tabbyBuyer(input.buyer),
      buyer_history: buyerHistory(input.buyer),
      order_history: orderHistory(input.buyer),
    },
    lang: LANG,
    merchant_code: input.merchantCode,
  };
}

/** دفعة تابي كما يعيدها `GET /api/v2/payments/{id}` (الحقول التي نقرؤها). */
export interface TabbyPayment {
  id: string;
  status: string;
  amount: string;
  currency?: string | null;
  order?: { reference_id?: string | null } | null;
  captures?: Array<{ amount: string; created_at?: string }> | null;
  refunds?: Array<{ id?: string; amount: string; created_at?: string }> | null;
  meta?: { order_id?: string | null; customer?: string | null } | null;
}

/** مجموع بالهللة — المصفوفات لا يُعتمد على ترتيبها (توصية تابي). */
function sumHalalas(entries: Array<{ amount: string }> | null | undefined): number {
  return (entries ?? []).reduce(
    (sum, entry) => sum + Math.round(Number(entry.amount) * 100),
    0,
  );
}

/**
 * حالة تابي ⇒ حالتنا. الحالات تتقدّم ولا ترجع؛ و`PaymentsService` هو من
 * يرفض النكوص، لا هذه الدالة.
 */
export function mapTabbyPayment(payment: TabbyPayment): VerifiedWebhook {
  const status = payment.status.toUpperCase();
  const captured = sumHalalas(payment.captures);
  const refunded = sumHalalas(payment.refunds);

  let mapped: VerifiedWebhook['status'];
  let amount = Number(payment.amount);
  switch (status) {
    case 'AUTHORIZED':
      // تحصيل أُرسل ولم يُغلق بعد: الحدث `closed` التالي يسوّيه.
      mapped = captured > 0 ? 'pending' : 'authorized';
      break;
    case 'CLOSED':
      if (captured === 0) {
        // إغلاق بلا تحصيل = إلغاء كامل وإعادة المال للعميل.
        mapped = 'failed';
      } else {
        mapped = refunded >= captured ? 'refunded' : 'paid';
        amount = captured / 100;
      }
      break;
    case 'REJECTED':
    case 'EXPIRED':
      mapped = 'failed';
      break;
    default:
      mapped = 'pending';
  }

  const paymentId = payment.order?.reference_id || payment.meta?.order_id || undefined;

  return {
    providerPaymentId: payment.id,
    providerLinkId: payment.id,
    status: mapped,
    amount: Number.isFinite(amount) ? amount : 0,
    ...(payment.currency ? { currency: payment.currency.toUpperCase() } : {}),
    metadata: paymentId ? { paymentId } : {},
    eventType: `TABBY_${status}`,
  };
}
