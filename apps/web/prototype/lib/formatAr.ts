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

export function formatArCurrency(value: number): string {
  return `${value.toLocaleString('ar-SA', { maximumFractionDigits: 0 })} ريال`
}

export function formatArCurrencyText(
  value: number,
  fractionDigits = 0,
): string {
  const amount = value.toLocaleString('ar-SA', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  })
  return `${amount} ريال سعودي`
}
