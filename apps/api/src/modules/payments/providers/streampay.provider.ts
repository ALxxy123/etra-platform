import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../database/prisma/prisma.service';
import type {
  CreatePaymentParams,
  CreatePaymentResult,
  IPaymentProvider,
  PaymentProductRef,
  VerifiedWebhook,
} from './payment-provider.interface';

const DEFAULT_API_BASE = 'https://stream-app-service.streampay.sa/api/v2';
/** نافذة سماح لطابع الوقت لمنع إعادة التشغيل (replay) */
const SIGNATURE_TOLERANCE_SEC = 300;

interface StreamPayProduct {
  id: string;
  price: string | number;
}
interface StreamPayPaymentLink {
  id: string;
  url: string;
}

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
      },
    );

    return { providerPaymentId: link.id, paymentUrl: link.url };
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

    const body = JSON.parse(rawBody) as {
      event_type?: string;
      entity_id?: string;
      data?: {
        payment?: { id?: string; amount?: number };
        invoice?: { total_amount?: number };
        payment_link?: { custom_metadata?: Record<string, string> };
        custom_metadata?: Record<string, string>;
      };
    };

    const event = body.event_type ?? '';
    const status: VerifiedWebhook['status'] =
      event === 'PAYMENT_SUCCEEDED' || event === 'PAYMENT_MARKED_AS_PAID'
        ? 'paid'
        : event === 'PAYMENT_FAILED' ||
            event === 'PAYMENT_CANCELED' ||
            event === 'PAYMENT_LINK_PAY_ATTEMPT_FAILED'
          ? 'failed'
          : 'pending';

    const metadata =
      body.data?.custom_metadata ??
      body.data?.payment_link?.custom_metadata ??
      {};
    const amount =
      body.data?.payment?.amount ?? body.data?.invoice?.total_amount ?? 0;

    return {
      providerPaymentId: body.data?.payment?.id ?? body.entity_id ?? '',
      status,
      amount,
      metadata,
    };
  }

  // ----- المنتجات (عكس دورات/خطط إترا في StreamPay) -----

  private async ensureProduct(
    ref: PaymentProductRef,
    params: CreatePaymentParams,
  ): Promise<string> {
    const cachedId =
      ref.kind === 'course'
        ? await this.courseProductId(ref.id)
        : await this.settingProductId(ref.id);

    // أعِد استخدام المنتج فقط إن طابق السعر الحالي؛ وإلا أنشئ منتجاً بالسعر الصحيح
    if (cachedId) {
      const existing = await this.getProduct(cachedId);
      if (existing && Number(existing.price) === params.amount) {
        return cachedId;
      }
    }

    const created = await this.request<StreamPayProduct>('POST', '/products', {
      name: ref.name,
      price: params.amount,
      currency: params.currency,
      type: 'ONE_OFF',
      external_metadata: { etra_kind: ref.kind, etra_id: ref.id },
    });

    if (ref.kind === 'course') {
      await this.prisma.course.update({
        where: { id: ref.id },
        data: { streampayProductId: created.id },
      });
    } else {
      await this.saveSettingProductId(ref.id, created.id);
    }
    return created.id;
  }

  private async courseProductId(courseId: string): Promise<string | null> {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { streampayProductId: true },
    });
    return course?.streampayProductId ?? null;
  }

  private async settingProductId(plan: string): Promise<string | null> {
    const setting = await this.prisma.setting.findUnique({
      where: { key: this.planKey(plan) },
    });
    return typeof setting?.value === 'string' ? setting.value : null;
  }

  private async saveSettingProductId(
    plan: string,
    productId: string,
  ): Promise<void> {
    const key = this.planKey(plan);
    await this.prisma.setting.upsert({
      where: { key },
      create: { key, value: productId, group: 'streampay' },
      update: { value: productId },
    });
  }

  private planKey(plan: string): string {
    return `streampay:product:sub:${plan}`;
  }

  private async getProduct(id: string): Promise<StreamPayProduct | null> {
    try {
      return await this.request<StreamPayProduct>('GET', `/products/${id}`);
    } catch (err) {
      this.logger.warn(`تعذّر جلب منتج StreamPay ${id}: ${String(err)}`);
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
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const res = await fetch(`${this.apiBase()}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.authHeader(),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`StreamPay ${method} ${path} → ${res.status} ${text}`);
      throw new Error(`فشل طلب StreamPay (${res.status})`);
    }
    return (await res.json()) as T;
  }

  private withStatus(url: string, status: string): string {
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}status=${status}`;
  }
}
