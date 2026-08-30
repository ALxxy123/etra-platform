import type { Bootcamp } from './bootcamps'

/**
 * تسعير المعسكر — **حساب واحد** تستهلكه البطاقة والتفاصيل ولوحة الأدمن.
 *
 * كانت البطاقة تنسّق السعر بنفسها بـ`Intl` و`currency: 'SAR'` فتطبع «ر.س»
 * بدل رمز الريال الرسمي، **ولا تعرض الخصم إطلاقاً** بينما تعرضه صفحة
 * التفاصيل. فالسعر نفسه كان يظهر بشكلين مختلفين في شاشتين متجاورتين.
 */

export type BootcampPricing =
  | { kind: 'free' }
  /** السعر لم يُضبط بعد — لا يُعرض صفراً ولا «مجاني». */
  | { kind: 'unknown' }
  | {
      kind: 'paid'
      price: number
      /** السعر قبل الخصم — يُعرض مشطوباً، وغائب حين لا خصم. */
      compareAt: number | null
      discountPercent: number | null
      /**
       * الموفَّر بالريال.
       *
       * يُعرض بدل النسبة: «وفّرت ٢٠٠ ريال» مبلغ يعرفه القارئ في جيبه، و«خصم
       * ٤٠٪» يطلب منه أن يحسب. والرقمان صحيحان، لكن أحدهما يُقنع والآخر
       * يُشغل.
       */
      savings: number | null
    }

/** الأرقام تصل من Prisma كسلاسل (Decimal) أحياناً وكأرقام أحياناً. */
function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export function bootcampPricing(bootcamp: Bootcamp): BootcampPricing {
  const { isFree, price, compareAtPrice } = bootcamp.course
  const value = toNumber(price)

  if (value === null) return { kind: 'unknown' }
  if (isFree || value === 0) return { kind: 'free' }

  const compareAt = toNumber(compareAtPrice)
  // خصم حقيقي فقط: سعر «قبل» أقل من الحالي أو مساوٍ له ليس خصماً بل خطأ إدخال.
  const hasDiscount = compareAt !== null && compareAt > value

  return {
    kind: 'paid',
    price: value,
    compareAt: hasDiscount ? compareAt : null,
    discountPercent: hasDiscount
      ? Math.round(((compareAt - value) / compareAt) * 100)
      : null,
    savings: hasDiscount ? compareAt - value : null,
  }
}
