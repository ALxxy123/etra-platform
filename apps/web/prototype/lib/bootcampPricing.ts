import type { Bootcamp } from './bootcamps'
import { productPricing, type ProductPricing } from './productPricing'

/**
 * تسعير المعسكر — غلاف رفيع حول `productPricing`.
 *
 * القاعدة واحدة لكل ما يُباع في المنصة؛ ما يخصّ المعسكر هنا مجرّد استخراج
 * حقوله من `bootcamp.course`. ولو نُسخت القاعدة لتفرّقت: هكذا بدأ الخلاف
 * الذي جعل السعر نفسه يظهر بثلاثة أشكال في ثلاث شاشات.
 */
export type BootcampPricing = ProductPricing

export function bootcampPricing(bootcamp: Bootcamp): BootcampPricing {
  return productPricing(bootcamp.course)
}
