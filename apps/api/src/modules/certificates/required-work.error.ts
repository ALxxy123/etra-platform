import { BadRequestException } from '@nestjs/common';

/**
 * الشهادة لا تُصدر والواجبات والمشاريع المطلوبة ناقصة.
 *
 * صنف مستقلّ لا `BadRequestException` عامّة: التوليد التلقائي عند إتمام الدروس
 * يصطدم به طبيعياً (أتمّ المحتوى قبل تسليم مشروعه)، فعامل الطابور يتخطّاه
 * بهدوء بدل ثلاث محاولات فاشلة. ويُعاد التوليد عند آخر تسليم مطلوب.
 */
export class RequiredWorkOutstandingError extends BadRequestException {
  constructor(readonly outstanding: number) {
    super('أكمل تسليم جميع الواجبات والمشاريع المطلوبة قبل إصدار الشهادة');
  }
}

/**
 * المعسكر بلا شهادة إتمام (`Course.hasCertificate = false`).
 *
 * صنف مستقلّ للسبب نفسه: الإتمام التلقائي يصطدم به طبيعياً، وإعادة المحاولة
 * لن تغيّر قرار الأدمن — فالطابور يتخطّاه بهدوء.
 */
export class CertificateDisabledError extends BadRequestException {
  constructor() {
    super('هذا المعسكر بلا شهادة إتمام — فعّلها من إعدادات المعسكر أولاً');
  }
}
