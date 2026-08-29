/**
 * بيانات التواصل الرسمية.
 *
 * انتقل المصدر إلى `@etra/constants` ليراه الخادم أيضاً (القوالب البريدية
 * والصفحات القانونية المحقونة)، وبقي هذا الملف غلافاً لإعادة التصدير حتى لا
 * تتغيّر مواضع الاستيراد الاثنا عشر دفعة واحدة.
 *
 * **الجديد يستورد من `@etra/constants` مباشرة.**
 */
export { CONTACT, WHATSAPP_URL, mailtoUrl } from '@etra/constants'

import { CONTACT } from '@etra/constants'

export const CONTACT_EMAIL = CONTACT.email

/** بصيغة E.164 بلا رموز — هي ما يقبله رابط `wa.me`. */
export const CONTACT_PHONE_E164 = CONTACT.phoneE164

/** للعرض للبشر. */
export const CONTACT_PHONE_DISPLAY = CONTACT.phoneDisplay
