/**
 * نسخ نصّ إلى الحافظة.
 *
 * `navigator.clipboard` **غير متاح على أصل غير آمن** (http على غير localhost)،
 * وهناك يرمي أو يعود `undefined` فيفشل النسخ بصمت. الاحتياط بـ`execCommand`
 * مهجور في المواصفة لكنه يظلّ الطريق الوحيد العامل في تلك الحالة.
 *
 * كان هذا المنطق مكرّراً في `studentScreens`، وفي `publicScreens` نسخة أضعف
 * تنادي `navigator.clipboard` مباشرة بلا احتياط.
 *
 * @returns هل نُسخ فعلاً — لتُظهر الواجهة تأكيداً صادقاً لا متفائلاً.
 */
export async function copyText(text: string): Promise<boolean> {
  if (!text) return false

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }

    const field = document.createElement('textarea')
    field.value = text
    field.setAttribute('readonly', '')
    field.style.position = 'fixed'
    field.style.opacity = '0'
    document.body.appendChild(field)
    field.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(field)
    return ok
  } catch {
    return false
  }
}
