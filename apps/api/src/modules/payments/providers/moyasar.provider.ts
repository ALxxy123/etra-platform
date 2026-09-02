import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CreatePaymentParams,
  CreatePaymentResult,
  IPaymentProvider,
  RefundParams,
  RefundResult,
  VerifiedWebhook,
} from './payment-provider.interface';

interface MoyasarInvoice {
  id: string;
  status: string;
  amount: number;
  url: string;
  metadata?: Record<string, string>;
}

/** تنفيذ بوابة Moyasar (Apple Pay + مدى + STC Pay + بطاقات) */
@Injectable()
export class MoyasarProvider implements IPaymentProvider {
  readonly name = 'MOYASAR' as const;
  /** Moyasar يحصّل بالهللة وأقلّ فاتورة عنده ريال واحد (١٠٠ هللة). */
  readonly minAmount = 1;
  private readonly logger = new Logger(MoyasarProvider.name);
  private readonly apiBase = 'https://api.moyasar.com/v1';

  constructor(private readonly config: ConfigService) {}

  async createPayment(
    params: CreatePaymentParams,
  ): Promise<CreatePaymentResult> {
    const secret = this.config.get<string>('MOYASAR_SECRET_KEY');
    if (!secret) {
      throw new Error('MOYASAR_SECRET_KEY غير مهيّأ');
    }

    // Moyasar يستخدم أصغر وحدة (هللة)
    const res = await fetch(`${this.apiBase}/invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${secret}:`).toString('base64')}`,
      },
      body: JSON.stringify({
        amount: Math.round(params.amount * 100),
        currency: params.currency,
        description: params.description,
        callback_url: params.callbackUrl,
        metadata: params.metadata,
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`Moyasar createPayment failed: ${res.status} ${text}`);
      throw new Error('فشل إنشاء عملية الدفع');
    }

    const invoice = (await res.json()) as MoyasarInvoice;
    return { providerPaymentId: invoice.id, paymentUrl: invoice.url };
  }

   
  async refund(params: RefundParams): Promise<RefundResult> {
    const key = this.config.get<string>('MOYASAR_SECRET_KEY');
    if (!key) throw new Error('MOYASAR_SECRET_KEY غير مهيّأ');

    const res = await fetch(
      `${this.apiBase}/payments/${params.providerPaymentId}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
          'Content-Type': 'application/json',
        },
        // مويسر يحسب بالهللات؛ إغفال المبلغ يعني استرداداً كاملاً.
        body: JSON.stringify({ amount: Math.round(params.amount * 100) }),
      },
    );
    if (!res.ok) {
      const text = await res.text();
      this.logger.error(`Moyasar refund → ${res.status} ${text}`);
      throw new Error(`فشل استرداد مويسر (${res.status})`);
    }
    const body = (await res.json()) as { id?: string };
    return { providerRefundId: body.id };
  }

  async verifyWebhook(rawBody: string): Promise<VerifiedWebhook> {
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new Error(
        'Moyasar webhooks are disabled in production until signature verification is implemented',
      );
    }
    // ⚠️ Moyasar بوابة غير نشطة حالياً (البوابة النشطة StreamPay مع تحقق توقيع كامل).
    // لا تفعّل Moyasar في الإنتاج قبل تطبيق التحقق من التوقيع عبر MOYASAR_WEBHOOK_SECRET.
    const body = JSON.parse(rawBody || '{}') as {
      data?: { id: string; status: string; amount: number; metadata?: Record<string, string> };
      id?: string;
      status?: string;
      amount?: number;
      metadata?: Record<string, string>;
    };
    const data = body.data ?? body;
    const status =
      data.status === 'paid'
        ? 'paid'
        : data.status === 'failed'
          ? 'failed'
          : 'pending';
    return {
      providerPaymentId: data.id ?? '',
      status,
      amount: (data.amount ?? 0) / 100,
      metadata: data.metadata ?? {},
    };
  }
}
