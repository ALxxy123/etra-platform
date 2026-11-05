/** Arabic-Indic numerals and locale-aware formatting (Section 12). */

export function formatArNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return value.toLocaleString('ar-SA', { maximumFractionDigits: 0, ...options })
}

/**
 * صياغة عربية صحيحة لعدد الدروس.
 *
 * ١  → «درس واحد»
 * ٢  → «درسان»
 * ٣–١٠ → «٣ دروس»
 * ١١+ → «١١ درسًا»
 *
 * يُستخدم في القائمة الجانبية للدروس داخل كل وحدة.
 */
export function formatLessonsCount(count: number): string {
  if (count === 1) return 'درس واحد'
  if (count === 2) return 'درسان'
  if (count >= 3 && count <= 10) return `${formatArNumber(count)} دروس`
  return `${formatArNumber(count)} درسًا`
}

export function formatArPercent(value: number): string {
  return `${value.toLocaleString('ar-SA', { maximumFractionDigits: 0 })}٪`
}

/**
 * منازل المبلغ المعروضة: المطلوبة ما لم يكن في المبلغ هللات.
 *
 * طلب صفر منازل معناه «لا تُظهر ‎.00‎ زائدة» لا «قرّب السعر». وكان
 * `maximumFractionDigits: 0` يقرّب ٢٩٩٫٥٠ إلى ٣٠٠ في البطاقة بينما يُحصَّل
 * ٢٩٩٫٥٠ عند الدفع — فيبدو أن المنصة رفعت السعر من نفسها. فالمبلغ ذو الهللات
 * يُعرض بمنزلتين دائماً، والصحيح يبقى بلا كسور.
 */
export function moneyFractionDigits(value: number, requested: number): number {
  if (requested >= 2) return requested
  const halalas = Math.round(Math.abs(value) * 100) % 100
  return halalas === 0 ? requested : 2
}

export function formatArCurrency(value: number): string {
  const digits = moneyFractionDigits(value, 0)
  return `${value.toLocaleString('ar-SA', { minimumFractionDigits: digits, maximumFractionDigits: digits })} ريال`
}

export function formatArCurrencyText(
  value: number,
  fractionDigits = 0,
): string {
  const digits = moneyFractionDigits(value, fractionDigits)
  const amount = value.toLocaleString('ar-SA', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
  return `${amount} ريال سعودي`
}
