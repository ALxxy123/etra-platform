import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  CreatePaymentParams,
  CreatePaymentResult,
  IPaymentProvider,
  PaymentLinkState,
  RefundParams,
  RefundResult,
  VerifiedWebhook,
} from './payment-provider.interface';

@Injectable()
export class MockPaymentProvider implements IPaymentProvider {
  readonly name = 'MOCK' as const;
  /** لا بوابة حقيقية ولا حدّ — أي مبلغ يمرّ في التطوير والاختبارات. */
  readonly minAmount = 0;

  constructor(private readonly config: ConfigService) {}

   
  async createPayment(
    _params: CreatePaymentParams,
  ): Promise<CreatePaymentResult> {
    const providerPaymentId = `mock_${randomUUID()}`;
    return {
      providerPaymentId,
      paymentUrl: `${this.apiBase()}/payments/mock/checkout/${providerPaymentId}`,
    };
  }

  /** لا رابط حقيقي يُوقَف — تنجح لتعمل دورة إغلاق العمليات محلياً. */
  async deactivatePaymentLink(_providerPaymentId: string): Promise<PaymentLinkState> {
    return { status: 'INACTIVE', validUntil: null, amountCollected: 0 };
  }

  /** بوابة وهمية: لا مال يُحصَّل، والرابط موقوف بعد صلاحيته. */
  async inspectPaymentLink(_providerPaymentId: string): Promise<PaymentLinkState> {
    return { status: 'INACTIVE', validUntil: null, amountCollected: 0 };
  }

  // Useful for automated local tests or future mock webhooks.
   
  /** لا بوابة حقيقية هنا — ينجح دائماً ليعمل مسار الاسترداد كاملاً محلياً. */
  async refund(params: RefundParams): Promise<RefundResult> {
    return { providerRefundId: `mock_refund_${params.providerPaymentId}` };
  }

  async verifyWebhook(rawBody: string): Promise<VerifiedWebhook> {
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new Error('Mock payment webhooks are disabled in production');
    }
    const body = JSON.parse(rawBody || '{}') as {
      id?: string;
      status?: string;
      amount?: number;
      metadata?: Record<string, string>;
    };
    return {
      providerPaymentId: body.id ?? '',
      status:
        body.status === 'paid'
          ? 'paid'
          : body.status === 'failed'
            ? 'failed'
            : 'pending',
      amount: body.amount ?? 0,
      metadata: body.metadata ?? {},
    };
  }

  private apiBase(): string {
    return (
      this.config.get<string>('API_PUBLIC_URL') ?? 'http://localhost:4000/api'
    ).replace(/\/+$/, '');
  }
}
