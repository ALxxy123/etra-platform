/**
 * تفاصيل برنامج خصم الطالب كما يعرضها الخادم.
 *
 * ⚠️ **للعرض فقط.** لا يُحسب من `discountPct` أي مبلغ في المتصفّح: المبلغ
 * المستحقّ كلّه من `POST /payments/quote`. وجود الرقم هنا لإشهار العرض
 * («لك خصم كذا») لا لطرحه من سعر.
 */
export type StudentProgram = {
  discountPct: number
  verificationMonths: number
  universities: Array<{ id: string; name: string }>
}

export const NO_PROGRAM: StudentProgram = {
  discountPct: 0,
  verificationMonths: 0,
  universities: [],
}

/**
 * هل يستحقّ البرنامج أن يُشهَر؟
 *
 * نسبة صفر تعني أن الأدمن أوقف الخصم — وإشهار «خصم ٠٪» أسوأ من الصمت.
 * والقيم خارج [0,100] لا تأتي من إعدادٍ صحيح، فتُعامل كإيقاف لا كخصم غريب.
 */
export function programIsLive(program: StudentProgram): boolean {
  return program.discountPct > 0 && program.discountPct <= 100
}

/** مدة السريان بصيغة عربية سليمة — «شهراً» لا تصلح لكل عدد. */
export function verificationPeriodLabel(months: number): string {
  if (months <= 0) return ''
  if (months === 12) return 'سنة'
  if (months === 24) return 'سنتين'
  if (months % 12 === 0) return `${months / 12} سنوات`
  if (months === 1) return 'شهر'
  if (months === 2) return 'شهرين'
  if (months <= 10) return `${months} أشهر`
  return `${months} شهراً`
}
