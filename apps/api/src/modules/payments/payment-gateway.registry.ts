import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
} from './providers/payment-provider.interface';
import { TabbyProvider } from './providers/tabby/tabby.provider';

export type CheckoutMethod = 'card' | 'tabby';

/**
 * أيّ بوابة تخدم هذه الدفعة؟
 *
 * كان للموقع بوابة واحدة (`PAYMENT_PROVIDER`)، فكان الاسترداد ينادي البوابة
 * الحالية أياً كانت بوابة الدفعة. مع تابي صار للدفعة بوابتها: الإنشاء بحسب
 * اختيار المشتري، وكل ما بعده (استرداد، مزامنة، webhook) بحسب
 * `payment.provider`.
 */
@Injectable()
export class PaymentGatewayRegistry {
  constructor(
    @Inject(PAYMENT_PROVIDER) private readonly card: IPaymentProvider,
    private readonly tabby: TabbyProvider,
  ) {}

  get primary(): IPaymentProvider {
    return this.card;
  }

  tabbyEnabled(): boolean {
    return this.tabby.isConfigured;
  }

  /** المفتاح العام ورمز التاجر — ما يحتاجه المتصفّح لنافذة «اعرف المزيد». */
  tabbyPublicConfig(): { publicKey: string; merchantCode: string } | null {
    return this.tabby.publicConfig;
  }

  forMethod(method: CheckoutMethod): IPaymentProvider {
    if (method === 'card') return this.card;
    if (!this.tabby.isConfigured) {
      throw new BadRequestException('التقسيط غير متاح حالياً — اختر الدفع بالبطاقة.');
    }
    return this.tabby;
  }

  /** `null` لما لا بوابة له (`OFFLINE`) أو لبوابة لم تعد مهيّأة. */
  forProvider(name: string): IPaymentProvider | null {
    if (name === this.card.name) return this.card;
    if (name === this.tabby.name && this.tabby.isConfigured) return this.tabby;
    return null;
  }
}
