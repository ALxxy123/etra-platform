/**
 * تسعير المنتج — **قاعدة واحدة لكل ما يُباع** في المنصة.
 *
 * كانت لكل سطح قاعدته: بطاقة المعسكر تنسّق بـ`Intl` بعملة `SAR` ولا تعرض
 * الخصم، وصفحة التفاصيل تعرضه بالنسبة، وبطاقة المتجر لا تعرف الخصم أصلاً
 * فتُظهر السعر المخفَّض وحده وكأنّه السعر الكامل. فالمنتج الواحد يظهر بثلاثة
 * أشكال في ثلاث شاشات، والأدمن الذي يضبط «السعر قبل الخصم» لا يرى أثره إلا
 * في واحدة منها.
 */

export type ProductPricing =
  | {
      kind: 'free';
      /**
       * السعر قبل التجنين — يُعرض مشطوباً بجانب «مجاناً».
       *
       * المجاني كان يفقد سعره القديم: الأدمن يضبط «قبل الخصم: ٤٠٠» ثم ينزل
       * بالسعر إلى صفر فتُظهر الواجهة «مجاناً» عارية — والمشتري لا يرى قيمة
       * ما أُعطي له. وهو أقوى خصم في المتجر وأقلّه ظهوراً.
       */
      compareAt: number | null;
      /** الموفَّر بالريال — للمجاني هو السعر القديم كلّه. */
      savings: number | null;
    }
  /** السعر لم يُضبط بعد — لا يُعرض صفراً ولا «مجاني». */
  | { kind: 'unknown' }
  | {
      kind: 'paid';
      price: number;
      /** السعر قبل الخصم — يُعرض مشطوباً، وغائب حين لا خصم. */
      compareAt: number | null;
      discountPercent: number | null;
      /**
       * الموفَّر بالريال.
       *
       * يُعرض بدل النسبة: «وفّرت ٢٠٠ ريال» مبلغ يعرفه القارئ في جيبه، و«خصم
       * ٤٠٪» يطلب منه أن يحسب. والرقمان صحيحان، لكن أحدهما يُقنع والآخر
       * يُشغل.
       */
      savings: number | null;
    };

export type PricedProduct = {
  price: string | number | null | undefined;
  compareAtPrice?: string | number | null;
  isFree?: boolean;
};

/** الأرقام تصل من Prisma كسلاسل (Decimal) أحياناً وكأرقام أحياناً. */
function toNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function productPricing(product: PricedProduct): ProductPricing {
  const value = toNumber(product.price);

  if (value === null) return { kind: 'unknown' };

  if (product.isFree || value === 0) {
    const before = toNumber(product.compareAtPrice);
    // سعرٌ «قبل» صفر أو أقلّ ليس خصماً بل حقل لم يُملأ.
    const hadPrice = before !== null && before > 0;
    return {
      kind: 'free',
      compareAt: hadPrice ? before : null,
      savings: hadPrice ? before : null,
    };
  }

  const compareAt = toNumber(product.compareAtPrice);
  // خصم حقيقي فقط: سعر «قبل» أقل من الحالي أو مساوٍ له ليس خصماً بل خطأ إدخال.
  const hasDiscount = compareAt !== null && compareAt > value;

  return {
    kind: 'paid',
    price: value,
    compareAt: hasDiscount ? compareAt : null,
    discountPercent: hasDiscount
      ? Math.round(((compareAt - value) / compareAt) * 100)
      : null,
    savings: hasDiscount ? compareAt - value : null,
  };
}
