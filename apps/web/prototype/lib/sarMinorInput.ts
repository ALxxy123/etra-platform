/**
 * إدخال مبلغ بالريال لإعدادٍ مخزَّن بالهللة (مثل `payments.tabby.minAmountMinor`).
 *
 * الأدمن يكتب «101» أو «101.50» ويرى ما سيُحفظ؛ والتحويل بالدالة المشتركة
 * `sarToMinor` نفسها التي يقارن بها الخادم — فلا يُحفظ 101 حيث المقصود 10100.
 *
 * صارم عمداً: أكثر من منزلتين عشريتين يُرفض ولا يُقرَّب بصمت، لأن حدّاً مالياً
 * مقرّباً دون علم من أدخله ليس ما أدخله.
 */
import { formatMinorAsSar, sarToMinor } from '@etra/validators'

const SAR_INPUT = /^\d{1,9}(?:\.\d{1,2})?$/

/** نصّ ريال ⇒ هللات صحيحة، أو `null` لإدخال غير صالح أو دون الحدّ الأدنى. */
export function sarInputToMinor(raw: string, minMinor = 100): number | null {
  const text = raw.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  if (!SAR_INPUT.test(text)) return null
  const minor = sarToMinor(Number(text))
  return minor !== null && minor >= minMinor ? minor : null
}

/** هللات ⇒ نصّ ريال للحقل: 10100 ⇒ «101»، 10150 ⇒ «101.50». */
export function minorToSarInput(minor: unknown): string {
  return typeof minor === 'number' && Number.isSafeInteger(minor) ? formatMinorAsSar(minor) : ''
}
