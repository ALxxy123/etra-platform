import { useCallback, useEffect, useState } from 'react'
import { backendErrorMessage, backendGet } from './backendClient'

// ---------------------------------------------------------------------------
// عقود الباكند لوحدات الجلسات والمجتمع والمحادثات ومحرر الأكواد.
// مصدر واحد للأنواع تشترك فيه شاشات الطالب والمرشد بدل تكرارها في كل ملف.
// ---------------------------------------------------------------------------

export type PublicUser = {
  id: string
  fullName: string
  avatarUrl?: string | null
  role?: string
}

export type SessionActionItem = {
  id: string
  text: string
  done: boolean
  order: number
}

export type SessionParticipant = {
  id: string
  studentId: string
  goals?: string | null
  attended: boolean
  student: PublicUser
}

export type LiveSession = {
  id: string
  mentorId: string
  title: string
  description?: string | null
  kind: 'ONE_ON_ONE' | 'GROUP'
  status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW'
  startAt: string
  endAt: string
  meetingUrl?: string | null
  delivery?: "EXTERNAL" | "ETRA_LIVE"
  /** للطالب: رابط جلسة معسكر موجود ومقفل حتى ربع ساعة قبل الموعد. */
  hasMeetingLink?: boolean
  capacity: number
  summary?: string | null
  recordingUrl?: string | null
  mentor: PublicUser
  course?: { id: string; title: string } | null
  participants: SessionParticipant[]
  actionItems: SessionActionItem[]
  /** يُضاف في `/sessions/group-open` فقط */
  seatsLeft?: number
  /**
   * يُضاف في `/sessions/group-open` فقط — وهناك `participants` فارغة عمداً:
   * المسار عامّ لكل مستخدم فلا يحمل أسماء المشاركين ولا أهدافهم.
   */
  seatsTaken?: number
}

export type ScheduleSlot = {
  id: string
  mentorId: string
  title: string
  description?: string | null
  startAt: string
  endAt: string
  meetingUrl?: string | null
  mentor?: PublicUser
  session?: { id: string; status: string } | null
}

export type ForumCategory = {
  id: string
  name: string
  slug: string
  description?: string | null
  order: number
  isActive: boolean
  /**
   * المعسكر الذي تخصّه هذه المساحة — يعيده الخادم دائماً، وكان النوع يُسقطه.
   * فبدا للمشرف أن كل صفّ «فئة» عامة، بينما هي مساحة مشتركي معسكر: `name`
   * عنوانه و`slug` مشتقّ من معرّفه (`bootcamp-<uuid>`). وإسقاطه أخفى أن
   * تعطيل الصفّ يُغلق مساحة معسكر مباع.
   */
  courseId?: string | null
}

export type ForumThreadSummary = {
  id: string
  title: string
  body: string
  status: 'OPEN' | 'LOCKED' | 'HIDDEN'
  isPinned: boolean
  viewCount: number
  replyCount: number
  lastReplyAt?: string | null
  createdAt: string
  author: PublicUser
  category: { id: string; name: string; slug: string }
}

export type ForumReply = {
  id: string
  body: string
  parentId?: string | null
  isAnswer: boolean
  createdAt: string
  authorId: string
  author: PublicUser
}

export type ForumThreadDetail = ForumThreadSummary & {
  authorId: string
  replies: ForumReply[]
}

/**
 * صورة أو مقطع في رسالة. الروابط موقّعة ومؤقّتة (ست ساعات على الأقل) —
 * لا تُحفظ ولا تُنسخ، وكل تحميل للمحادثة يجدّدها.
 */
export type ChatAttachment = {
  id: string
  kind: 'IMAGE' | 'VIDEO'
  contentType: string
  size: number
  fileName: string
  width: number | null
  height: number | null
  durationMs: number | null
  url: string
  downloadUrl: string
}

export type ChatMessage = {
  id: string
  conversationId: string
  senderId: string
  body: string
  createdAt: string
  sender: PublicUser
  /** غائب في ردود الخادم القديمة — يُعامَل كقائمة فارغة. */
  attachments?: ChatAttachment[]
}

export type Conversation = {
  id: string
  subject?: string | null
  lastMessageAt?: string | null
  participants: Array<{ userId: string; lastReadAt?: string | null; user: PublicUser }>
  messages: Array<{
    id: string
    body: string
    createdAt: string
    sender: PublicUser
    attachments?: Array<{ kind: 'IMAGE' | 'VIDEO' }>
  }>
  unreadCount: number
  /**
   * هل يُكتب فيها الآن. `false` حين انتهت علاقة الإرشاد (سحب وصول، استرداد،
   * نقل مرشد): السجلّ يبقى للقراءة والخادم يرفض الإرسال.
   */
  canSend: boolean
}

/** مرشد يستطيع الطالب أن يبدأ مراسلته — `GET /chat/contacts`. */
export type ChatContact = {
  userId: string
  fullName: string
  avatarUrl: string | null
  /** معسكراته المشتركة مع الطالب — سبب ظاهر لوجوده في القائمة. */
  bootcamps: string[]
}

// ---------------------------------------------------------------------------
// خطّاف تحميل موحّد يُبقي الخطأ ظاهراً بدل ابتلاعه
// ---------------------------------------------------------------------------

export type Loadable<T> = {
  data: T
  loading: boolean
  error: string
  reload: () => void
}

/**
 * يحمّل من الباكند ويحتفظ بآخر قيمة صالحة أثناء إعادة التحميل.
 * `useBackendData` يعيد القيمة الابتدائية عند أي خطأ فتبدو الشاشة فارغة بدل
 * أن تشرح ما جرى؛ هنا نفصل الخطأ عن البيانات.
 */
export function useLoadable<T>(
  path: string | null,
  initial: T,
  fallbackMessage = 'تعذّر تحميل البيانات',
): Loadable<T> {
  const [data, setData] = useState<T>(initial)
  const [loading, setLoading] = useState(Boolean(path))
  const [error, setError] = useState('')
  const [nonce, setNonce] = useState(0)

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  useEffect(() => {
    if (!path) {
      setData(initial)
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    backendGet<T>(path)
      .then((value) => {
        if (cancelled) return
        setData(value)
        setError('')
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(backendErrorMessage(err, fallbackMessage))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce])

  return { data, loading, error, reload }
}

// ---------------------------------------------------------------------------
// تنسيق التواريخ بالعربية
// ---------------------------------------------------------------------------

export function formatDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

export function formatDay(value: string | Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(value))
}

export function formatTime(value: string | Date): string {
  return new Intl.DateTimeFormat('ar-SA', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value))
}

/** «قبل ٣ دقائق» — للرسائل وقوائم النقاش. */
export function formatRelative(value: string | Date): string {
  const diffMs = Date.now() - new Date(value).getTime()
  const minutes = Math.round(diffMs / 60_000)
  const rtf = new Intl.RelativeTimeFormat('ar', { numeric: 'auto' })
  if (Math.abs(minutes) < 60) return rtf.format(-minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return rtf.format(-hours, 'hour')
  const days = Math.round(hours / 24)
  if (Math.abs(days) < 30) return rtf.format(-days, 'day')
  return formatDateTime(value)
}

export const SESSION_STATUS_LABEL: Record<LiveSession['status'], string> = {
  SCHEDULED: 'مجدولة',
  COMPLETED: 'منتهية',
  CANCELLED: 'ملغاة',
  NO_SHOW: 'لم تُحضر',
}
