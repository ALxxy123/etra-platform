/**
 * منطق عرض محادثات السفراء — نقيّ يُختبر بلا متصفّح.
 *
 * الخادم مصدر الحقيقة: الترتيب بتسلسله (`seq`)، و«رسالتي» وحجب هوية المرسل
 * يأتيان جاهزين في كل رسالة. ما هنا: الدمج بلا تكرار، الرسائل المعلّقة،
 * تحويل النص إلى مقاطع آمنة، وتجميع الرسائل للعرض.
 */

export type ChatSender = {
  kind: 'AMBASSADOR' | 'ADMIN' | 'OFFICIAL'
  name: string
  avatarUrl: string | null
  ref: string
  /** للمسؤول فقط. */
  userId?: string
  actualName?: string
}

export type ChatMessage = {
  id: string
  seq: number
  createdAt: string
  body: string
  mine: boolean
  clientMessageId: string | null
  sender: ChatSender
  official: boolean
  pinned: boolean
  state: 'VISIBLE' | 'HIDDEN' | 'DELETED'
  hiddenReason?: string | null
  replyTo: { id: string; senderName: string; excerpt: string } | null
}

export type PendingMessage = {
  clientMessageId: string
  body: string
  createdAt: string
  replyTo: ChatMessage['replyTo']
  asOfficial: boolean
  state: 'sending' | 'failed'
  error: string | null
}

export const MESSAGE_MAX_LENGTH = 2000
export const AMBASSADOR_CHAT_READ = 'etra:ambassador-chat-read'

/** مفتاح تكرار لكل رسالة: إعادة المحاولة بالمفتاح نفسه لا تُنشئ رسالة ثانية. */
export function newClientMessageId(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return `m-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`
}

/**
 * يدمج رسائل واردة (صفحة، بثّ لحظي، استعادة بعد انقطاع) في القائمة: المعرّف
 * نفسه يُستبدل لا يُكرَّر — فالرسالة التي تصل بالبثّ وبالاستعادة معاً تظهر مرة
 * واحدة، والتحديث (إخفاء/تثبيت/حذف) يحلّ محلّ النسخة القديمة. الترتيب بالتسلسل.
 */
export function mergeMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (!incoming.length) return existing
  const byId = new Map(existing.map((message) => [message.id, message]))
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => a.seq - b.seq)
}

/** المعلّقات التي لم تُؤكَّد بعد: تسقط متى وصلت رسالتها المحفوظة بالمفتاح نفسه. */
export function dropConfirmed(pending: PendingMessage[], confirmed: ChatMessage[]): PendingMessage[] {
  if (!pending.length) return pending
  const keys = new Set(confirmed.map((message) => message.clientMessageId).filter(Boolean))
  const kept = pending.filter((item) => !keys.has(item.clientMessageId))
  return kept.length === pending.length ? pending : kept
}

export function lastSeq(messages: ChatMessage[]): number {
  return messages.length ? messages[messages.length - 1]!.seq : 0
}

/** أول رسالة غير مقروءة من غيري — موضع فاصل «رسائل جديدة». */
export function firstUnreadSeq(messages: ChatMessage[], lastReadSeq: number): number | null {
  const first = messages.find(
    (message) => message.seq > lastReadSeq && !message.mine && message.state === 'VISIBLE',
  )
  return first ? first.seq : null
}

export function countUnread(messages: ChatMessage[], lastReadSeq: number): number {
  return messages.filter(
    (message) => message.seq > lastReadSeq && !message.mine && message.state === 'VISIBLE',
  ).length
}

// ───────────────────────────── الروابط ─────────────────────────────

export type TextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; value: string; href: string; host: string }

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi
const TRAILING = /[)\].,،؛!؟?:;]+$/

/**
 * يقسم النص إلى نصّ وروابط. **الروابط http/https فقط**: أي مخطّط آخر
 * (`javascript:` وغيره) يبقى نصاً لا يُنقر. والنص نفسه يُعرض عبر React مهرَّباً،
 * فلا HTML من رسالة يُفسَّر أبداً.
 */
export function linkify(text: string): TextSegment[] {
  const segments: TextSegment[] = []
  let cursor = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0
    let raw = match[0]
    const trailing = TRAILING.exec(raw)
    if (trailing) raw = raw.slice(0, -trailing[0].length)
    let url: URL
    try {
      url = new URL(raw.startsWith('www.') ? `https://${raw}` : raw)
    } catch {
      continue
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') continue
    if (url.username || url.password || !url.hostname.includes('.')) continue
    if (start > cursor) segments.push({ type: 'text', value: text.slice(cursor, start) })
    segments.push({ type: 'link', value: raw, href: url.href, host: url.hostname })
    cursor = start + raw.length
  }
  if (cursor < text.length) segments.push({ type: 'text', value: text.slice(cursor) })
  return segments
}

// ───────────────────────────── التجميع والتواريخ ─────────────────────────────

const DAY_KEY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** `YYYY-MM-DD` بتوقيت الرياض — مفتاح فاصل اليوم. */
export function dayKey(iso: string): string {
  return DAY_KEY.format(new Date(iso))
}

export function dayLabel(iso: string, now: Date = new Date()): string {
  const key = dayKey(iso)
  if (key === dayKey(now.toISOString())) return 'اليوم'
  if (key === dayKey(new Date(now.getTime() - 86_400_000).toISOString())) return 'أمس'
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso))
}

export function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(iso))
}

export function fullTimestamp(iso: string): string {
  return new Intl.DateTimeFormat('ar-SA', {
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(iso))
}

const GROUP_GAP_MS = 5 * 60_000

export type MessageRow = {
  message: ChatMessage
  /** أول رسالة في يوم جديد — يسبقها فاصل التاريخ. */
  newDay: boolean
  /** أول رسالة في مجموعة متتالية من الكاتب نفسه — يظهر معها الاسم والصورة. */
  head: boolean
  /** آخر رسالة في المجموعة — يظهر تحتها الوقت. */
  tail: boolean
}

/**
 * يجمع الرسائل المتتالية من الكاتب نفسه خلال خمس دقائق: الاسم والصورة مرة
 * واحدة أعلى المجموعة، كما في تطبيقات المراسلة.
 */
export function buildRows(messages: ChatMessage[]): MessageRow[] {
  return messages.map((message, index) => {
    const previous = messages[index - 1]
    const next = messages[index + 1]
    const sameAsPrevious =
      Boolean(previous) &&
      previous!.sender.ref === message.sender.ref &&
      previous!.mine === message.mine &&
      dayKey(previous!.createdAt) === dayKey(message.createdAt) &&
      new Date(message.createdAt).getTime() - new Date(previous!.createdAt).getTime() < GROUP_GAP_MS
    const sameAsNext =
      Boolean(next) &&
      next!.sender.ref === message.sender.ref &&
      next!.mine === message.mine &&
      dayKey(next!.createdAt) === dayKey(message.createdAt) &&
      new Date(next!.createdAt).getTime() - new Date(message.createdAt).getTime() < GROUP_GAP_MS
    return {
      message,
      newDay: !previous || dayKey(previous.createdAt) !== dayKey(message.createdAt),
      head: !sameAsPrevious,
      tail: !sameAsNext,
    }
  })
}

/** اتجاه النص من أول حرف قويّ: العربية يميناً والإنجليزية يساراً في المحادثة نفسها. */
export function textDirection(text: string): 'rtl' | 'ltr' {
  for (const char of text) {
    if (/[֑-ࣿיִ-﷽ﹰ-ﻼ]/.test(char)) return 'rtl'
    if (/[A-Za-z]/.test(char)) return 'ltr'
  }
  return 'rtl'
}

/** «باقي ٤٥ دقيقة» / «باقي ٣ ساعات» / «باقي يومان» لمدة التقييد. */
export function remainingLabel(untilIso: string, now: Date = new Date()): string {
  const minutes = Math.max(1, Math.ceil((new Date(untilIso).getTime() - now.getTime()) / 60_000))
  if (minutes < 60) return `${minutes.toLocaleString('ar-SA')} دقيقة`
  const hours = Math.ceil(minutes / 60)
  if (hours < 24) return `${hours.toLocaleString('ar-SA')} ساعة`
  return `${Math.ceil(hours / 24).toLocaleString('ar-SA')} يوماً`
}

/** عدّاد الشارة: «٩٩+» فوق ٩٩. */
export function badgeCount(count: number): string {
  if (count <= 0) return ''
  return count > 99 ? '+٩٩' : count.toLocaleString('ar-SA')
}
