import { timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_CURRENCY } from '@etra/constants';
import { GatewayDeclinedError } from '../gateway-errors';
import type {
  CaptureParams,
  CreatePaymentParams,
  CreatePaymentResult,
  IPaymentProvider,
  PaymentBuyer,
  RefundParams,
  RefundResult,
  VerifiedWebhook,
} from '../payment-provider.interface';
import {
  tabbyRejectionMessage,
  toRejectionReason,
  type TabbyRejectionReason,
} from './tabby.messages';
import {
  buildPrescorePayload,
  buildSessionPayload,
  mapTabbyPayment,
  money,
  type TabbyPayment,
} from './tabby.payload';

const DEFAULT_API_BASE = 'https://api.tabby.sa';
const REQUEST_TIMEOUT_MS = 15_000;
/** الفحص المسبق يسبق عرض خيارات الدفع — لا يُنتظر طويلاً (يفشل مفتوحاً). */
const PRESCORE_TIMEOUT_MS = 5_000;
/** معرّفات تابي UUID — لا شرطة مائلة ولا نقطة تُلصق في مسار الطلب. */
const PAYMENT_ID = /^[a-z0-9-]{1,64}$/i;

interface TabbySessionResponse {
  status?: string;
  configuration?: {
    available_products?: { installments?: Array<{ web_url?: string | null }> };
    products?: { installments?: { rejection_reason?: string | null } };
  };
  payment?: { id?: string };
}

export interface PrescoreParams {
  amount: number;
  buyer: PaymentBuyer;
}

export type PrescoreResult =
  | { available: true }
  | { available: false; reason: TabbyRejectionReason };

class TabbyHttpError extends Error {
  constructor(
    readonly status: number,
    readonly errorType: string | undefined,
    path: string,
  ) {
    super(`فشل طلب تابي ${path} (${status}${errorType ? ` ${errorType}` : ''})`);
    this.name = 'TabbyHttpError';
  }
}

/**
 * تقسيط تابي (Pay-in-4) — https://docs.tabby.ai/pay-in-4-custom-integration
 *
 * بخلاف StreamPay: الدفع **يُحجز** أولاً (`AUTHORIZED`) ولا يُسوَّى لنا إلا
 * بعد أن نطلب تحصيله (`capture`). ولا نثق بجسم الـwebhook: الترويسة تثبت
 * مصدره، والحالة تُقرأ من واجهة تابي نفسها.
 */
@Injectable()
export class TabbyProvider implements IPaymentProvider {
  readonly name = 'TABBY' as const;
  readonly minAmount = 1;
  private readonly logger = new Logger(TabbyProvider.name);

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return Boolean(this.secretKey && this.config.get<string>('TABBY_PUBLIC_KEY'));
  }

  get isSandbox(): boolean {
    return (this.secretKey ?? '').startsWith('sk_test_');
  }

  /** ما يُسلَّم للمتصفّح — المفتاح العام ورمز التاجر فقط. */
  get publicConfig(): { publicKey: string; merchantCode: string } | null {
    const publicKey = this.config.get<string>('TABBY_PUBLIC_KEY');
    if (!this.isConfigured || !publicKey) return null;
    return { publicKey, merchantCode: this.merchantCode };
  }

  async createPayment(params: CreatePaymentParams): Promise<CreatePaymentResult> {
    this.assertConfigured();
    const paymentId = params.metadata.paymentId;
    if (!params.buyer || !params.lineItem || !paymentId) {
      throw new Error('جلسة تابي تتطلب المشتري والبند ومعرّف الدفعة');
    }

    const session = await this.request<TabbySessionResponse>('POST', '/api/v2/checkout', {
      body: buildSessionPayload({
        paymentId,
        merchantCode: this.merchantCode,
        callbackUrl: params.callbackUrl,
        currency: params.currency,
        buyer: params.buyer,
        lineItem: params.lineItem,
      }),
    });

    const webUrl = session.configuration?.available_products?.installments?.[0]?.web_url;
    const tabbyPaymentId = session.payment?.id;
    if (session.status !== 'created' || !webUrl || !tabbyPaymentId) {
      throw this.declined(session);
    }
    return { providerPaymentId: tabbyPaymentId, paymentUrl: webUrl };
  }

  /**
   * الفحص المسبق (Background pre-scoring).
   *
   * **يفشل مفتوحاً**: خطأ أو مهلة ⇒ «متاح» كما توصي تابي. الجلسة الكاملة عند
   * الشراء تفحص من جديد، فلا يمرّ مرفوضٌ إلى صفحة الدفع.
   */
  async prescore(params: PrescoreParams): Promise<PrescoreResult> {
    this.assertConfigured();
    try {
      const session = await this.request<TabbySessionResponse>(
        'POST',
        '/api/v2/checkout',
        {
          body: buildPrescorePayload({
            merchantCode: this.merchantCode,
            currency: DEFAULT_CURRENCY,
            amount: params.amount,
            buyer: params.buyer,
          }),
          timeoutMs: PRESCORE_TIMEOUT_MS,
        },
      );
      if (session.status === 'rejected') {
        return {
          available: false,
          reason: toRejectionReason(
            session.configuration?.products?.installments?.rejection_reason,
          ),
        };
      }
      return { available: true };
    } catch (error) {
      this.logger.warn(`الفحص المسبق لتابي تعذّر — يُعرض الخيار: ${String(error)}`);
      return { available: true };
    }
  }

  async verifyWebhook(rawBody: string, signature?: string): Promise<VerifiedWebhook> {
    const secret = this.config.get<string>('TABBY_WEBHOOK_SECRET');
    if (!secret) {
      throw new UnauthorizedException('TABBY_WEBHOOK_SECRET غير مهيّأ');
    }
    if (!signature || !safeEqual(signature, secret)) {
      throw new UnauthorizedException('ترويسة webhook تابي غير صالحة');
    }

    let id: unknown;
    try {
      id = (JSON.parse(rawBody) as { id?: unknown }).id;
    } catch {
      throw new BadRequestException('جسم webhook غير صالح');
    }
    if (typeof id !== 'string' || !PAYMENT_ID.test(id)) {
      throw new BadRequestException('webhook تابي بلا معرّف دفعة');
    }
    // الحالة من المصدر لا من الجسم: الترتيب غير مضمون، والجسم قد يتأخّر.
    try {
      return await this.fetchPayment(id);
    } catch (error) {
      // معرّف لا تعرفه تابي: حدثٌ لا يخصّ دفعة حقيقية — ٤٠٤ لا ٥٠٠.
      if (error instanceof TabbyHttpError && error.status === 404) {
        throw new NotFoundException();
      }
      throw error;
    }
  }

  async fetchPayment(providerPaymentId: string): Promise<VerifiedWebhook> {
    this.assertConfigured();
    const payment = await this.request<TabbyPayment>(
      'GET',
      `/api/v2/payments/${this.pathId(providerPaymentId)}`,
    );
    return mapTabbyPayment(payment);
  }

  async capture(params: CaptureParams): Promise<void> {
    this.assertConfigured();
    await this.request('POST', `/api/v2/payments/${this.pathId(params.providerPaymentId)}/captures`, {
      body: { amount: money(params.amount), reference_id: params.referenceId },
    });
  }

  /**
   * استرداد كامل. المفتاح مشتقّ من دفعة إترا: إعادة المحاولة تُعيد الاسترداد
   * نفسه لا ثانياً (تابي تعيد أوّل استرداد بالمفتاح نفسه).
   */
  async refund(params: RefundParams): Promise<RefundResult> {
    this.assertConfigured();
    const reference = params.referenceId ?? params.providerPaymentId;
    const payment = await this.request<TabbyPayment>(
      'POST',
      // `/refunds` بالجمع (OpenAPI تابي) — المفرد يردّ ٤٠٤.
      `/api/v2/payments/${this.pathId(params.providerPaymentId)}/refunds`,
      {
        body: {
          amount: money(params.amount),
          reference_id: `refund-${reference}`,
          reason: (params.note ? `${params.reason}: ${params.note}` : params.reason).slice(0, 255),
        },
      },
    );
    const newest = [...(payment.refunds ?? [])].sort((a, b) =>
      (b.created_at ?? '').localeCompare(a.created_at ?? ''),
    )[0];
    return { providerRefundId: newest?.id };
  }

  // ----- داخلي -----

  private get secretKey(): string | undefined {
    return this.config.get<string>('TABBY_SECRET_KEY') || undefined;
  }

  private get merchantCode(): string {
    return this.config.get<string>('TABBY_MERCHANT_CODE') ?? 'ETRA';
  }

  private assertConfigured(): void {
    if (!this.isConfigured) throw new Error('Tabby غير مهيّأ');
  }

  private pathId(id: string): string {
    if (!PAYMENT_ID.test(id)) throw new BadRequestException('معرّف دفعة تابي غير صالح');
    return id;
  }

  private declined(session: TabbySessionResponse): GatewayDeclinedError {
    const reason = toRejectionReason(
      session.configuration?.products?.installments?.rejection_reason,
    );
    // نتيجة تجارية لا عطل (قائمة تابي): سجلّ معلومات فقط.
    this.logger.log(`تابي رفض الجلسة (${session.status ?? '-'}/${reason})`);
    return new GatewayDeclinedError(reason, tabbyRejectionMessage(reason));
  }

  private apiBase(): string {
    return (this.config.get<string>('TABBY_API_BASE') ?? DEFAULT_API_BASE).replace(/\/+$/, '');
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    options: { body?: unknown; timeoutMs?: number } = {},
  ): Promise<T> {
    const res = await fetch(`${this.apiBase()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) {
      let errorType: string | undefined;
      try {
        const body = (await res.json()) as { errorType?: string; error?: string };
        errorType = body.errorType;
        // نصّ الخطأ للمشغّل في السجلّ، لا في رسالة تصل العميل.
        this.logger.error(`Tabby ${method} ${path} → ${res.status} ${body.errorType ?? ''} ${body.error ?? ''}`);
      } catch {
        this.logger.error(`Tabby ${method} ${path} → ${res.status}`);
      }
      throw new TabbyHttpError(res.status, errorType, path);
    }
    return (await res.json()) as T;
  }
}

function safeEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
