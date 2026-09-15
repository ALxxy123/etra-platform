import { backendDelete, backendGet, backendPost } from './backendClient'

/**
 * تكامل Discord في الواجهة.
 *
 * الواجهة لا تعرف أي معرّف Discord (سيرفر، دور، قناة) ولا تحمل رابط قناة
 * البث: ترسل معرّف المعسكر وحده، والخادم يقرّر الصلاحية ويعيد الرابط بعد
 * منح الدور فعلاً.
 */

export type DiscordCourseStatus = {
  enabled: boolean
  available: boolean
  connected: boolean
}

export type DiscordAccountView = {
  available: boolean
  connected: boolean
  account: {
    username: string
    displayName: string
    avatarUrl: string | null
    connectedAt: string
  } | null
}

export type LiveAccessResult =
  | { status: 'READY'; url: string }
  | { status: 'CONNECT_REQUIRED' }
  | { status: 'RECONNECT_REQUIRED' }

const base = '/integrations/discord'

export const discordApi = {
  courseStatus: (courseId: string) =>
    backendGet<DiscordCourseStatus>(`${base}/bootcamps/${courseId}/status`),
  liveAccess: (courseId: string) =>
    backendPost<LiveAccessResult>(`${base}/bootcamps/${courseId}/live-access`, {}),
  connect: (courseId?: string) =>
    backendPost<{ url: string }>(`${base}/connect`, courseId ? { courseId } : {}),
  account: () => backendGet<DiscordAccountView>(`${base}/account`),
  resync: () =>
    backendPost<{ status: 'SYNCED' | 'CONNECT_REQUIRED' | 'RECONNECT_REQUIRED' }>(
      `${base}/account/resync`,
      {},
    ),
  unlink: () => backendDelete<{ connected: false }>(`${base}/account`),
}

export type DiscordReturnOutcome =
  | 'connected'
  | 'reconnect'
  | 'denied'
  | 'invalid_state'
  | 'already_linked'
  | 'unlink_failed'
  | 'discord_error'
  | 'disabled'

type Notice = { tone: 'success' | 'error' | 'info'; text: string }

const OUTCOME_NOTICES: Record<DiscordReturnOutcome, Notice> = {
  connected: { tone: 'success', text: 'تم ربط حساب Discord بنجاح.' },
  reconnect: {
    tone: 'error',
    text: 'رُبط حسابك لكن تعذّر ضمّه إلى سيرفر إترا. أعد الربط، وتأكد أنك لست محظوراً من السيرفر.',
  },
  denied: { tone: 'info', text: 'أُلغي ربط Discord — يمكنك المحاولة متى شئت.' },
  invalid_state: { tone: 'error', text: 'انتهت صلاحية طلب الربط. ابدأ الربط من جديد.' },
  already_linked: {
    tone: 'error',
    text: 'حساب Discord هذا مربوط بحساب آخر في إترا. استخدم حساب Discord مختلفاً أو تواصل مع الدعم.',
  },
  unlink_failed: {
    tone: 'error',
    text: 'تعذّر فصل حساب Discord السابق الآن، فلم يُربط الحساب الجديد. أعد المحاولة بعد قليل.',
  },
  discord_error: { tone: 'error', text: 'تعذّر إكمال الربط مع Discord الآن. أعد المحاولة بعد قليل.' },
  disabled: { tone: 'error', text: 'ربط Discord غير متاح حالياً.' },
}

/** يقرأ نتيجة العودة من الرابط — من قائمة مغلقة وحدها، وما عداها يُتجاهل. */
export function discordReturnNotice(search: string): { outcome: DiscordReturnOutcome; notice: Notice } | null {
  const value = new URLSearchParams(search).get('discord')
  if (!value || !Object.hasOwn(OUTCOME_NOTICES, value)) return null
  const outcome = value as DiscordReturnOutcome
  return { outcome, notice: OUTCOME_NOTICES[outcome] }
}

/** الرابط بلا معامل `discord` — كي لا تتكرّر الرسالة عند التحديث. */
export function withoutDiscordParam(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('discord')
  const rest = params.toString()
  return rest ? `?${rest}` : ''
}

/**
 * قناة Discord تُفتح بهذا الشكل وحده. تحقّقٌ دفاعي ثانٍ — الرابط من الخادم —
 * كي لا يصير الزرّ إعادة توجيه مفتوحة لو تغيّر الرد يوماً.
 */
export function isDiscordChannelUrl(url: string): boolean {
  return /^https:\/\/discord\.com\/channels\/\d{17,20}\/\d{17,20}$/.test(url)
}

/** رابط تفويض Discord الرسمي وحده. */
export function isDiscordAuthorizeUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && parsed.host === 'discord.com' && parsed.pathname === '/oauth2/authorize'
  } catch {
    return false
  }
}

/** رابط جلسة يشير إلى Discord — يُمرَّر عبر مسار البث المحروس بدل فتحه مباشرة. */
export function isDiscordLink(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const host = new URL(url).host.toLowerCase()
    return host === 'discord.com' || host.endsWith('.discord.com') || host === 'discord.gg'
  } catch {
    return false
  }
}

/**
 * يفتح تبويباً فارغاً **داخل الضغطة** (قبل انتظار الخادم) كي لا يحجبه مانع
 * النوافذ، ثم يوجّهه. بلا `opener`: الصفحة المفتوحة لا تصل إلى إترا.
 */
export function openPendingTab(): Window | null {
  if (typeof window === 'undefined') return null
  const tab = window.open('about:blank', '_blank')
  if (tab) tab.opener = null
  return tab
}

export function startDiscordConnect(courseId?: string): Promise<void> {
  return discordApi.connect(courseId).then(({ url }) => {
    if (!isDiscordAuthorizeUrl(url)) throw new Error('unexpected_authorize_url')
    window.location.assign(url)
  })
}
