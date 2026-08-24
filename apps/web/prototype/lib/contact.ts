/**
 * بيانات التواصل الرسمية — مصدر واحد.
 *
 * كانت مكرّرة نصّاً في الفوتر وصفحتَي القانونية وشاشة الخطأ وودجت الدعم؛
 * تغيير الرقم أو البريد كان يعني تتبّعه في خمسة مواضع، وما يُنسى منها يظهر
 * للعميل رقماً خاطئاً.
 */
export const CONTACT_EMAIL = 'etrahub@gmail.com'

/** بصيغة E.164 بلا رموز — هي ما يقبله رابط `wa.me`. */
export const CONTACT_PHONE_E164 = '966551459985'

/** للعرض للبشر. */
export const CONTACT_PHONE_DISPLAY = '+966 55 145 9985'

export const WHATSAPP_URL = `https://wa.me/${CONTACT_PHONE_E164}`

export function mailtoUrl(subject?: string): string {
  return subject
    ? `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}`
    : `mailto:${CONTACT_EMAIL}`
}
