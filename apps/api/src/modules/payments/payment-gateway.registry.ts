import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  PAYMENT_PROVIDER,
  type IPaymentProvider,
} from './providers/payment-provider.interface';
import { TabbyProvider } from './providers/tabby/tabby.provider';
import { PAYMENT_ERROR_CODES } from '@etra/validators';

export type CheckoutMethod = 'card' | 'tabby';

export const TABBY_UNAVAILABLE_MESSAGE =
  'التقسيط غير متاح حالياً — اختر الدفع بالبطاقة.';

/**
 * أيّ بوابة تخدم هذه الدفعة؟
 *
 * كان للموقع بوابة واحدة (`PAYMENT_PROVIDER`)، فكان الاسترداد ينادي البوابة
 * الحالية أياً كانت بوابة الدفعة. مع تابي صار للدفعة بوابتها: الإنشاء بحسب
 * اختيار المشتري (ومن يُتاح له تابي)، وكل ما بعده (استرداد، مزامنة، webhook)
 * بحسب `payment.provider`.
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

  /** تابي مهيّأ على الخادم — للمزامنة والمهمة المجدولة، لا للعرض. */
  tabbyEnabled(): boolean {
    return this.tabby.isConfigured;
  }

  /** هل يبدأ هذا الحساب دفعة بتابي؟ (الوضع التجريبي محصور في قائمة الفحص) */
  tabbyAvailableTo(email: string | null | undefined): boolean {
    return this.tabby.availableTo(email);
  }

  /** المفتاح العام ورمز التاجر — لمن يُتاح له تابي وحده. */
  tabbyPublicConfig(
    email: string | null | undefined,
  ): { publicKey: string; merchantCode: string } | null {
    return this.tabby.availableTo(email) ? this.tabby.publicConfig : null;
  }

  forMethod(method: CheckoutMethod, email?: string | null): IPaymentProvider {
    if (method === 'card') return this.card;
    if (!this.tabby.availableTo(email)) {
      throw new BadRequestException({
        message: TABBY_UNAVAILABLE_MESSAGE,
        code: PAYMENT_ERROR_CODES.TABBY_UNAVAILABLE,
      });
    }
    return this.tabby;
  }

  /**
   * بوابة دفعة قائمة. `null` لما لا بوابة له (`OFFLINE`) أو لبوابة أُطفئت.
   * لا قيد قائمة الفحص هنا: الدفعة القائمة تُتابَع أياً كان صاحبها.
   */
  forProvider(name: string): IPaymentProvider | null {
    if (name === this.card.name) return this.card;
    if (name === this.tabby.name && this.tabby.isConfigured) return this.tabby;
    return null;
  }
}
