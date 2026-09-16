/**
 * منطق نموذج إدارة التوثيق الطلابي — مستخرَج من `.tsx` ليكون قابلاً للاختبار.
 */

export type ProofStatus = 'PENDING' | 'APPROVED' | 'REJECTED'

export type ProofRequest = {
  id: string
  /** رابط قديم في التخزين العام — الطلبات الجديدة بلا رابط. */
  proofUrl: string | null
  /** الوثيقة الخاصة، تُجلب عبر `admin/requests/:id/proof` */
  file: { contentType: string } | null
  status: ProofStatus
  universityNameRaw: string | null
  reviewNote: string | null
  createdAt: string
  user: { id: string; fullName: string; email: string }
  university: { name: string } | null
}

export type AdminUniversity = {
  id: string
  name: string
  slug: string
  acceptedDomains: string[]
  active: boolean
}

export type UniversityForm = {
  name: string
  slug: string
  /** نصّ حرّ يكتبه الأدمن — يُفصَل بفواصل أو أسطر. */
  domains: string
  active: boolean
}

export const PROOF_STATUS_LABEL: Record<ProofStatus, string> = {
  PENDING: 'قيد المراجعة',
  APPROVED: 'مقبول',
  REJECTED: 'مرفوض',
}

export function proofStatusTone(
  status: string,
): 'warning' | 'success' | 'error' | 'gray' {
  if (status === 'PENDING') return 'warning'
  if (status === 'APPROVED') return 'success'
  if (status === 'REJECTED') return 'error'
  return 'gray'
}

/**
 * يفكّ نصّ النطاقات إلى قائمة.
 *
 * يقبل الفاصلة العربية والإنجليزية والسطر الجديد معاً: الأدمن يكتب بلوحة
 * مفاتيح عربية، وقصره على `,` كان سينتج نطاقاً واحداً طويلاً يقبل كل بريد
 * أو لا يقبل شيئاً — وكلاهما عطب صامت.
 */
export function parseDomains(raw: string): string[] {
  return raw
    .split(/[,،\n]/)
    .map((part) => part.trim().toLowerCase().replace(/^@/, ''))
    .filter((part) => part.length > 0)
}

export function validateUniversityForm(form: UniversityForm): string | null {
  if (form.name.trim().length < 2) return 'اسم الجامعة مطلوب.'
  if (!/^[a-z0-9-]{2,64}$/.test(form.slug.trim())) {
    return 'المعرّف يجب أن يكون أحرفاً إنجليزية صغيرة وأرقاماً وشرطات.'
  }

  const domains = parseDomains(form.domains)
  if (domains.length === 0) {
    // جامعة بلا نطاق تُحفظ بنجاح ثم لا يستطيع أحد التوثيق بها بلا سبب ظاهر.
    return 'أضف نطاقاً واحداً على الأقل، مثل ksu.edu.sa'
  }
  const bad = domains.find(
    (domain) => !domain.includes('.') || /\s/.test(domain) || domain.includes('@'),
  )
  if (bad) return `النطاق «${bad}» غير صالح — اكتبه بلا @ وبنقطة، مثل ksu.edu.sa`

  return null
}

export function universityPayload(form: UniversityForm) {
  return {
    name: form.name.trim(),
    slug: form.slug.trim(),
    acceptedDomains: parseDomains(form.domains),
    active: form.active,
  }
}
