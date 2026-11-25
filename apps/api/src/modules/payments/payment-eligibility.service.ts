import { Injectable, Optional, UnprocessableEntityException } from '@nestjs/common';
import {
  evaluatePaymentAmount,
  formatMinorAsSar,
  PAYMENT_ERROR_CODES,
  sarToMinor,
  UNBOUNDED_AMOUNT_RULE,
  type PaymentAmountEligibility,
  type PaymentAmountRule,
} from '@etra/validators';
import { SettingsService } from '../settings/settings.service';
import { SETTINGS_CATALOG } from '../settings/settings.catalog';
import type { CheckoutMethod } from './payment-gateway.registry';
import { GatewayDeclinedError } from './providers/gateway-errors';

/**
 * أهلية وسائل الدفع — المكان الوحيد الذي يقرّر «هل تُتاح هذه الوسيلة لهذا
 * المبلغ؟».
 *
 * ### ما يقرّره وما لا يقرّره
 *
 * قاعدة **المنصة** بالمبلغ النهائي المستحقّ عبر البوابة — بعد خصم الطالب
 * والكوبون، وبعد رصيد المحفظة إن موّل جزءاً (المبلغ الذي يصل البوابة لا سعر
 * القائمة). لا يقرّر قبول تابي للمشتري نفسه (الفحص المسبق وجلسة تابي)، ولا
 * إن كانت تابي مهيّأة (`PaymentGatewayRegistry`). الطبقات الثلاث مستقلة.
 *
 * ### أين يُستدعى (ولا يُستدعى غيره)
 *
 * ١. فحص الأهلية للواجهة (`PaymentsService.tabbyEligibility`) — قبل نداء تابي.
 * ٢. داخل معاملة إنشاء الدفعة، بالمبلغ الذي سيُحفظ — فالرفض يلغي المعاملة
 *    كلها (لا سجلّ يتيم ولا حجز كوبون).
 * ٣. `PaymentsService.openGateway` — المنفذ الوحيد لكل جلسة دفع لدى أي بوابة،
 *    بالمبلغ المُرسل حرفياً. فمنتجٌ يُضاف غداً ويوجَّه إلى تابي يخضع للقاعدة
 *    بلا سطر إضافي.
 *
 * ### لماذا تُفرض عند الفتح وحده
 *
 * الدفعات القائمة (محجوزة، تُحصَّل، تُسترد، يصل لها webhook) لا تُعاد
 * محاكمتها: رفعُ الحدّ غداً لا يجوز أن يمنع تحصيل مال حجزه عميلٌ اليوم.
 */

/** وسائل الدفع ومزوّداتها كما تُخزَّن في `payment.provider`. */
const METHOD_OF_PROVIDER: Readonly<Record<string, CheckoutMethod>> = { TABBY: 'tabby' };

export type PaymentMethodRules = Readonly<Record<CheckoutMethod, PaymentAmountRule>>;

export type MethodEligibility =
  | { method: CheckoutMethod; eligible: true }
  | {
      method: CheckoutMethod;
      eligible: false;
      reason: Exclude<PaymentAmountEligibility, { eligible: true }>['reason'];
      message: string;
      minAmountMinor: number | null;
    };

/** رمز ثابت تقرؤه الواجهة والاختبارات — النصّ للعرض قد يتغيّر. من الحزمة المشتركة. */
export const PAYMENT_METHOD_INELIGIBLE = PAYMENT_ERROR_CODES.METHOD_AMOUNT_INELIGIBLE;

type Ineligible = Extract<MethodEligibility, { eligible: false }>;

/**
 * ردّ ٤٢٢ واحد لعدم أهلية المبلغ في **كل** الطبقات (معاملة الشراء و`openGateway`):
 * رسالة عربية بالحدّ الفعلي، ورمز ثابت، ولا تفاصيل داخلية.
 */
export function ineligibleException(result: Ineligible): UnprocessableEntityException {
  return new UnprocessableEntityException({
    message: result.message,
    code: PAYMENT_METHOD_INELIGIBLE,
    method: result.method,
    reason: result.reason,
    minAmountMinor: result.minAmountMinor,
  });
}

/**
 * رفض أهلية في طبقة `openGateway`. يرث `GatewayDeclinedError` كي يمرّ بمعالجتها
 * («رفض تجاري لا عطل»: الدفعة `FAILED` بلا حجز كوبون ولا تنبيه)، ثم يُحوَّل
 * إلى الردّ الموحّد نفسه.
 */
export class PaymentMethodIneligibleError extends GatewayDeclinedError {
  constructor(readonly eligibility: Ineligible) {
    super(`method_${eligibility.reason.toLowerCase()}`, eligibility.message);
    this.name = 'PaymentMethodIneligibleError';
  }
}

/** طريقة قراءة الحدّ: المخزَّن مؤقتاً للعرض، أو من القاعدة الآن لنقاط الفرض. */
export type RuleReadOptions = { fresh?: boolean };

/** القيمة الافتراضية من الكتالوج نفسه — لا رقم ثانٍ يُكتب في الكود. */
export const DEFAULT_TABBY_MIN_AMOUNT_MINOR = SETTINGS_CATALOG['payments.tabby.minAmountMinor'].default;

const METHOD_LABEL: Readonly<Record<CheckoutMethod, string>> = {
  card: 'الدفع بالبطاقة',
  tabby: 'التقسيط مع تابي',
};

/**
 * قواعد ثابتة لا تُقرأ من الإعدادات. البطاقة بلا حدّ مبلغ، فحكمها لا يحتاج
 * قاعدة بيانات أصلاً — عطلٌ في قراءة الإعدادات لا يجوز أن يوقف الدفع بالبطاقة.
 */
const STATIC_RULES: Readonly<Partial<Record<CheckoutMethod, PaymentAmountRule>>> = {
  card: UNBOUNDED_AMOUNT_RULE,
};

@Injectable()
export class PaymentEligibilityService {
  /**
   * `settings` اختياري لاختبارات تبني `PaymentsService` يدوياً: غيابه يعني
   * **الحدّ الافتراضي** لا غياب الحدّ — القاعدة لا تُطفأ بنسيان حقن.
   */
  constructor(@Optional() private readonly settings?: SettingsService) {}

  /**
   * قاعدة وسيلة واحدة. الثابتة (البطاقة) بلا أي قراءة؛ وتابي من الإعدادات.
   *
   * `fresh` لنقاط **الفرض** (معاملة الشراء و`openGateway`): تُقرأ من القاعدة
   * متجاوزةً كاش الإعدادات (٣٠ ثانية)، فتعديل الأدمن على نسخة أخرى من التطبيق
   * يسري على أول جلسة بعده — لا إعداد قديم يفتح جلسة. والعرض (الأهلية للواجهة
   * و`/payments/methods`) يكتفي بالمخزَّن: أسوأ أثره عرضٌ يرفضه الفرض بعده.
   */
  async ruleFor(method: CheckoutMethod, options: RuleReadOptions = {}): Promise<PaymentAmountRule> {
    const fixed = STATIC_RULES[method];
    if (fixed) return fixed;
    const key = 'payments.tabby.minAmountMinor';
    const minAmountMinor = !this.settings
      ? DEFAULT_TABBY_MIN_AMOUNT_MINOR
      : options.fresh
        ? await this.settings.getFresh(key)
        : await this.settings.get(key);
    return { minAmountMinor, maxAmountMinor: null };
  }

  /** قواعد كل الوسائل معاً — للعرض والاختبارات. */
  async rules(): Promise<PaymentMethodRules> {
    const [card, tabby] = await Promise.all([this.ruleFor('card'), this.ruleFor('tabby')]);
    return { card, tabby };
  }

  /** الوسيلة التي يخدمها مزوّدٌ بعينه — `TABBY` ⇒ تابي، وما سواه بطاقة. */
  methodForProvider(providerName: string): CheckoutMethod {
    return METHOD_OF_PROVIDER[providerName] ?? 'card';
  }

  /**
   * حكمٌ متزامن بقاعدة قُرئت مسبقاً — يصلح داخل معاملة قاعدة البيانات بلا
   * قراءة إضافية فيها. `amountSar` هو ما سيُحاسَب به العميل عبر البوابة.
   */
  evaluate(rule: PaymentAmountRule, method: CheckoutMethod, amountSar: number): MethodEligibility {
    const minor = sarToMinor(amountSar);
    const verdict: PaymentAmountEligibility =
      minor === null ? { eligible: false, reason: 'INVALID_AMOUNT' } : evaluatePaymentAmount(minor, rule);
    if (verdict.eligible) return { method, eligible: true };
    return {
      method,
      eligible: false,
      reason: verdict.reason,
      message: ineligibleMessage(method, rule),
      minAmountMinor: rule.minAmountMinor,
    };
  }

  /** كالسابق، ويرمي ٤٢٢ برسالة قابلة للعرض ورمز ثابت. */
  assertEligible(rule: PaymentAmountRule, method: CheckoutMethod, amountSar: number): void {
    const result = this.evaluate(rule, method, amountSar);
    if (!result.eligible) throw ineligibleException(result);
  }

  /** للطبقة الأخيرة (`openGateway`): بالبوابة والمبلغ المُرسَل إليها حرفياً، وبحدّ طازج. */
  async evaluateForProvider(providerName: string, amountSar: number): Promise<MethodEligibility> {
    const method = this.methodForProvider(providerName);
    return this.evaluate(await this.ruleFor(method, { fresh: true }), method, amountSar);
  }
}

function ineligibleMessage(method: CheckoutMethod, rule: PaymentAmountRule): string {
  const label = METHOD_LABEL[method];
  if (rule.minAmountMinor !== null && rule.maxAmountMinor === null) {
    return `${label} متاح للطلبات بقيمة ${formatMinorAsSar(rule.minAmountMinor)} ريال أو أكثر. اختر وسيلة دفع أخرى.`;
  }
  return `${label} غير متاح لقيمة هذا الطلب. اختر وسيلة دفع أخرى.`;
}
