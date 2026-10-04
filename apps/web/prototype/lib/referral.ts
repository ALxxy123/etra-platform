/**
 * التقاط رابط السفير (`?ref=CODE`) وحمله حتى الشراء.
 *
 * - آخر رابط يُفتح هو المعتمد (last click)، ويبقى ٣٠ يوماً في هذا المتصفّح.
 * - الرمز يُرسل مع طلب الدفع فقط، والخادم وحده يقرّر صلاحيته: سفير نشط،
 *   ليس المشتري نفسه، ومنتج مؤهَّل. رمز غير صالح لا يعطّل الشراء أبداً.
 * - لا شيء يُرسل للخادم عند الزيارة: لا تتبّع ولا ملف تعريف.
 */

const KEY = 'etra-ref'
export const REFERRAL_DAYS = 30
const DAY_MS = 86_400_000

type Stored = { code: string; at: number }

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toUpperCase()
  return /^[A-Z0-9]{4,32}$/.test(code) ? code : null
}

export function captureReferral(search: string, now = Date.now()): string | null {
  let code: string | null = null
  try {
    code = normalizeReferralCode(new URLSearchParams(search).get('ref'))
  } catch {
    return null
  }
  if (!code) return null
  try {
    localStorage.setItem(KEY, JSON.stringify({ code, at: now } satisfies Stored))
  } catch {
    /* تخزين محجوب — لا نعطّل الصفحة */
  }
  return code
}

export function readReferral(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const stored = JSON.parse(raw) as Partial<Stored>
    const code = normalizeReferralCode(stored.code)
    if (!code || typeof stored.at !== 'number') return null
    if (now - stored.at > REFERRAL_DAYS * DAY_MS) {
      localStorage.removeItem(KEY)
      return null
    }
    return code
  } catch {
    return null
  }
}

/** حقل يُدمج في جسم طلب الدفع — فارغ حين لا رابط. */
export function referralPayload(): { ambassadorCode?: string } {
  const code = readReferral()
  return code ? { ambassadorCode: code } : {}
}

/** رابط مشاركة: صفحة المنصة أو معسكر بعينه، ومعه رمز السفير. */
export function referralLink(origin: string, code: string, path = '/'): string {
  const url = new URL(path, origin)
  url.searchParams.set('ref', code)
  return url.toString()
}
