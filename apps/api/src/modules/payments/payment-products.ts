import { Injectable } from '@nestjs/common';
import type { Payment } from '@prisma/client';

/**
 * منتجٌ يُباع بالدفعة العامة دون أن يعرفه `PaymentsService` (الإرشاد أولاً).
 *
 * ## لماذا سجلّ لا فرعٌ في خطّ التسوية
 *
 * `Payment` يبقى عاماً بلا عمود لكل منتج، ووحدة الدفع لا تستورد وحدات
 * المنتجات (وإلا صارت التبعية دائرية: المنتج ينشئ الدفعة، والدفعة تمنح
 * المنتج). نوع المنتج في `metadata.product`، ووحدته تسجّل معالجها هنا.
 *
 * ## العقد
 *
 * كل دالة **idempotent**: خطّ التسوية يعيد المحاولة حتى تنجح
 * (`settlementPending`)، والـwebhook قد يتكرّر.
 */
export interface PaymentProductHandler {
  readonly kind: string;
  /** منح ما اشتُري بعد تأكيد الدفع. */
  grant(payment: Payment): Promise<void>;
  /** سحب ما مُنح عند الاسترداد. */
  revoke(payment: Payment): Promise<void>;
  /** فشل الدفع نهائياً — لتحرير ما حُجز له. */
  failed?(payment: Payment): Promise<void>;
}

export function paymentProductKind(payment: Pick<Payment, 'metadata'>): string | null {
  const meta = payment.metadata;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const kind = (meta as Record<string, unknown>).product;
  return typeof kind === 'string' && kind.length > 0 ? kind : null;
}

/** مسار العودة بعد الدفع — داخل الموقع وحده (لا `//host` ولا رابط كامل). */
export function paymentReturnPath(payment: Pick<Payment, 'metadata'>): string | null {
  const meta = payment.metadata;
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
  const path = (meta as Record<string, unknown>).returnPath;
  return typeof path === 'string' && isSafeReturnPath(path) ? path : null;
}

export function isSafeReturnPath(path: string): boolean {
  return /^\/[a-z0-9][a-z0-9/_-]*$/i.test(path) && !path.includes('//');
}

@Injectable()
export class PaymentProductRegistry {
  private readonly handlers = new Map<string, PaymentProductHandler>();

  register(handler: PaymentProductHandler): void {
    if (this.handlers.has(handler.kind)) {
      throw new Error(`معالج منتج الدفع «${handler.kind}» مسجّل مسبقاً`);
    }
    this.handlers.set(handler.kind, handler);
  }

  has(kind: string): boolean {
    return this.handlers.has(kind);
  }

  /**
   * معالج منتج الدفعة، أو `null` لدفعة دورة/اشتراك. نوعٌ بلا معالج **يرمي**:
   * تخطّيه بصمت يعني دفعة مسوّاة لم يُمنح صاحبها شيئاً — والرمي يُبقيها
   * معلّقة فتُعاد المحاولة ويُنبَّه الأدمن.
   */
  forPayment(payment: Pick<Payment, 'metadata'>): PaymentProductHandler | null {
    const kind = paymentProductKind(payment);
    if (!kind) return null;
    const handler = this.handlers.get(kind);
    if (!handler) throw new Error(`لا معالج لمنتج الدفعة «${kind}»`);
    return handler;
  }
}
