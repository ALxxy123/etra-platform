import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  Film,
  ImageIcon,
  ImagePlus,
  Lock,
  MessagesSquare,
  Pin,
  Search,
  Send,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react'
import { SOCKET_EVENTS } from '@etra/constants'
import { createAuthenticatedSocket } from '../../lib/socket'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { ChatComposerTray, type PendingMedia } from '../components/ChatMedia/ChatComposerTray'
import { ChatMediaGallery } from '../components/ChatMedia/ChatMediaGallery'
import { ChatMediaViewer } from '../components/ChatMedia/ChatMediaViewer'
import {
  API_URL,
  BackendError,
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
  useBackendUser,
} from '../lib/backendClient'
import { ETRA_AUTH_CHANGED, readBackendAccessToken } from '../lib/cartStorage'
import {
  CHAT_MAX_ATTACHMENTS,
  ChatMediaError,
  discardChatUpload,
  prepareChatFile,
  uploadChatFile,
} from '../lib/chatMedia'
import {
  formatDateTime,
  formatDay,
  formatRelative,
  formatTime,
  useLoadable,
  SESSION_STATUS_LABEL,
  type ChatAttachment,
  type ChatContact,
  type ChatMessage,
  type Conversation,
  type ForumCategory,
  type ForumThreadDetail,
  type ForumThreadSummary,
  type LiveSession,
  type ScheduleSlot,
} from '../lib/collaborationApi'
import { formatArNumber } from '../lib/formatAr'
import './student-dashboard.css'
import './collaboration.css'

const NO_SESSIONS: LiveSession[] = []
const NO_SLOTS: ScheduleSlot[] = []
const NO_CATEGORIES: ForumCategory[] = []
const NO_CONVERSATIONS: Conversation[] = []
const NO_CONTACTS: ChatContact[] = []
const EMPTY_THREADS = { items: [] as ForumThreadSummary[], total: 0 }

type Notice = { tone: 'ok' | 'error'; text: string } | null

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null
  return (
    <p className={notice.tone === 'error' ? 'collab-notice is-error' : 'collab-notice'} role="status">
      {notice.text}
    </p>
  )
}

function Page({
  title,
  eyebrow,
  action,
  children,
}: {
  title: string
  eyebrow?: string
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="student-page">
      <div className="student-page__header">
        <div>
          {eyebrow ? <p className="student-page__eyebrow">{eyebrow}</p> : null}
          <h1>{title}</h1>
        </div>
        {action ? <div className="student-page__action">{action}</div> : null}
      </div>
      {children}
    </section>
  )
}

function Panel({
  title,
  children,
  className = '',
}: {
  title?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <article className={`student-panel ${className}`.trim()}>
      {title ? <h2 className="student-panel__title">{title}</h2> : null}
      {children}
    </article>
  )
}

/**
 * سطر الحالة الواحد لشاشات الجلسات والمجتمع والمحادثات.
 *
 * كان الخطأ يُعرض بنفس مظهر الفراغ حرفياً — سطرٌ رماديّ باهت — فانقطاع الشبكة
 * يُقرأ «لا توجد جلسات»، والمستخدم لا يعرف أن ثمّة ما يُعاد تحميله أصلاً. الآن
 * الخطأ له لونه وزرّه، و`onRetry` يأتي من `reload` في `useLoadable`.
 */
function StateLine({
  loading,
  error,
  empty,
  onRetry,
}: {
  loading: boolean
  error: string
  empty: string
  onRetry?: () => void
}) {
  if (loading) return <p className="student-empty-line">جارٍ التحميل...</p>
  if (error) {
    return (
      <p className="student-empty-line student-empty-line--error" role="alert">
        <span>{error}</span>
        {onRetry ? (
          <button type="button" className="student-retry-link" onClick={onRetry}>
            أعد المحاولة
          </button>
        ) : null}
      </p>
    )
  }
  return <p className="student-empty-line">{empty}</p>
}

// ===========================================================================
// الجلسات المباشرة
// ===========================================================================

function SessionCard({
  session,
  onJoin,
  busy,
}: {
  session: LiveSession
  onJoin?: () => void
  busy?: boolean
}) {
  const full = session.seatsLeft === 0
  return (
    <article className="collab-session-card">
      <div className="collab-session-card__when">
        <strong>{formatDay(session.startAt)}</strong>
        <span>
          {formatTime(session.startAt)} — {formatTime(session.endAt)}
        </span>
      </div>
      <div className="collab-session-card__body">
        <div className="collab-session-card__head">
          <h3>{session.title}</h3>
          <Badge
            tone={
              session.status === 'CANCELLED'
                ? 'error'
                : session.status === 'COMPLETED'
                  ? 'gray'
                  : 'success'
            }
          >
            {SESSION_STATUS_LABEL[session.status]}
          </Badge>
        </div>
        <p className="collab-muted">
          {session.mentor.fullName} ·{' '}
          {session.kind === 'GROUP'
            ? `جماعية · ${formatArNumber(session.seatsTaken ?? session.participants.length)}/${formatArNumber(session.capacity)}`
            : 'فردية'}
        </p>
        {session.description ? <p className="collab-muted">{session.description}</p> : null}
      </div>
      <div className="collab-session-card__actions">
        <Button to={`/student/sessions/${session.id}`} variant="secondary" size="sm">
          التفاصيل
        </Button>
        {onJoin ? (
          <Button variant="primary" size="sm" onClick={onJoin} disabled={busy || full}>
            {full ? 'اكتملت المقاعد' : 'انضم'}
          </Button>
        ) : null}
        {session.meetingUrl && session.status === 'SCHEDULED' ? (
          <a
            className="etra-btn etra-btn--discord etra-btn--sm"
            href={session.meetingUrl}
            target="_blank"
            rel="noreferrer"
          >
            دخول الجلسة
          </a>
        ) : session.hasMeetingLink && session.status === 'SCHEDULED' ? (
          <span className="collab-link-pending">رابط الدخول يُفتح قبل الموعد بربع ساعة</span>
        ) : null}
      </div>
    </article>
  )
}

export function StudentLiveSessions() {
  const upcoming = useLoadable('/sessions/mine?scope=upcoming', NO_SESSIONS)
  const past = useLoadable('/sessions/mine?scope=past', NO_SESSIONS)
  const groups = useLoadable('/sessions/group-open', NO_SESSIONS)
  const [notice, setNotice] = useState<Notice>(null)
  const [busy, setBusy] = useState(false)

  const mySessionIds = useMemo(
    () => new Set(upcoming.data.map((s) => s.id)),
    [upcoming.data],
  )

  async function join(sessionId: string) {
    setBusy(true)
    setNotice(null)
    try {
      await backendPost(`/sessions/${sessionId}/join`, {})
      upcoming.reload()
      groups.reload()
      setNotice({ tone: 'ok', text: 'انضممت للجلسة — ستجدها في جلساتك القادمة.' })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر الانضمام') })
    } finally {
      setBusy(false)
    }
  }

  const openGroups = groups.data.filter((s) => !mySessionIds.has(s.id))

  return (
    <Page
      title="الجلسات المباشرة"
      eyebrow="جلساتك مع المرشدين والورش المفتوحة"
      action={
        <Button to="/student/sessions-calendar" variant="primary">
          احجز جلسة جديدة
        </Button>
      }
    >
      <NoticeLine notice={notice} />

      <Panel title="جلساتي القادمة">
        {upcoming.data.length ? (
          <div className="collab-session-list">
            {upcoming.data.map((session) => (
              <SessionCard key={session.id} session={session} />
            ))}
          </div>
        ) : (
          <StateLine
            loading={upcoming.loading}
            error={upcoming.error}
            onRetry={upcoming.reload}
            empty="لا توجد جلسات قادمة — احجز موعداً من التقويم."
          />
        )}
      </Panel>

      <Panel title="ورش مفتوحة للانضمام">
        {openGroups.length ? (
          <div className="collab-session-list">
            {openGroups.map((session) => (
              <SessionCard
                key={session.id}
                session={session}
                busy={busy}
                onJoin={() => void join(session.id)}
              />
            ))}
          </div>
        ) : (
          <StateLine
            loading={groups.loading}
            error={groups.error}
            onRetry={groups.reload}
            empty="لا توجد ورش مفتوحة حالياً."
          />
        )}
      </Panel>

      <Panel title="جلسات سابقة">
        {past.data.length ? (
          <div className="collab-session-list">
            {past.data.map((session) => (
              <SessionCard key={session.id} session={session} />
            ))}
          </div>
        ) : (
          <StateLine
            loading={past.loading}
            error={past.error}
            onRetry={past.reload}
            empty="لا توجد جلسات سابقة."
          />
        )}
      </Panel>
    </Page>
  )
}

export function StudentSessionsCalendar() {
  const slots = useLoadable('/sessions/slots', NO_SLOTS)
  const [selected, setSelected] = useState<ScheduleSlot | null>(null)
  const [goals, setGoals] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const navigate = useNavigate()

  // تجميع الفتحات بيوم — التقويم يعرض أياماً لا فتحات متفرقة
  const byDay = useMemo(() => {
    const map = new Map<string, ScheduleSlot[]>()
    for (const slot of slots.data) {
      const key = new Date(slot.startAt).toDateString()
      map.set(key, [...(map.get(key) ?? []), slot])
    }
    return [...map.entries()]
  }, [slots.data])

  async function book() {
    if (!selected) return
    setBusy(true)
    setNotice(null)
    try {
      const session = await backendPost<{ id: string }>('/sessions/book', {
        scheduleId: selected.id,
        ...(goals.trim() ? { goals: goals.trim() } : {}),
      })
      setSelected(null)
      setGoals('')
      slots.reload()
      navigate(`/student/sessions/${session.id}`)
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر الحجز') })
      slots.reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page title="حجز جلسة" eyebrow="اختر موعداً متاحاً من تقويم المرشدين">
      <NoticeLine notice={notice} />

      {byDay.length ? (
        <div className="collab-calendar">
          {byDay.map(([day, daySlots]) => (
            <Panel key={day} title={formatDay(day)}>
              <div className="collab-slot-grid">
                {daySlots.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    className={selected?.id === slot.id ? 'is-selected' : ''}
                    onClick={() => setSelected(slot)}
                  >
                    <strong>{formatTime(slot.startAt)}</strong>
                    <span>{slot.title}</span>
                    <small>{slot.mentor?.fullName ?? 'مرشد إترا'}</small>
                  </button>
                ))}
              </div>
            </Panel>
          ))}
        </div>
      ) : (
        <Panel>
          <StateLine
            loading={slots.loading}
            error={slots.error}
            onRetry={slots.reload}
            empty="لا توجد مواعيد متاحة حالياً — عاود التحقق لاحقاً."
          />
        </Panel>
      )}

      {selected ? (
        <Panel title="تأكيد الحجز" className="collab-booking">
          <p>
            <strong>{selected.title}</strong> — {formatDateTime(selected.startAt)} مع{' '}
            {selected.mentor?.fullName ?? 'مرشد إترا'}
          </p>
          <label className="collab-field">
            ما الذي تريد تحقيقه من الجلسة؟ (اختياري)
            <textarea
              rows={4}
              value={goals}
              maxLength={2000}
              onChange={(e) => setGoals(e.target.value)}
              placeholder="مثال: مراجعة مشروع التخرج وخطة الأسبوع القادم"
            />
          </label>
          <div className="student-actions-row">
            <Button variant="primary" onClick={book} disabled={busy}>
              {busy ? 'جارٍ الحجز...' : 'تأكيد الحجز'}
            </Button>
            <Button variant="ghost" onClick={() => setSelected(null)} disabled={busy}>
              إلغاء
            </Button>
          </div>
        </Panel>
      ) : null}
    </Page>
  )
}

export function StudentSessionDetail() {
  const { id } = useParams<{ id: string }>()
  const session = useLoadable<LiveSession | null>(id ? `/sessions/${id}` : null, null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const navigate = useNavigate()

  const data = session.data

  async function leave() {
    if (!id || !window.confirm('هل تريد الانسحاب من هذه الجلسة؟')) return
    setBusy(true)
    try {
      await backendDelete(`/sessions/${id}/leave`)
      navigate('/student/live-sessions')
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر الانسحاب') })
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <Page title="تفاصيل الجلسة">
        <Panel>
          <StateLine
            loading={session.loading}
            error={session.error}
            onRetry={session.reload}
            empty="الجلسة غير موجودة."
          />
          <Link to="/student/live-sessions" className="student-text-link">
            العودة للجلسات
          </Link>
        </Panel>
      </Page>
    )
  }

  const upcoming = data.status === 'SCHEDULED' && new Date(data.startAt) > new Date()

  return (
    <Page
      title={data.title}
      eyebrow={`${formatDateTime(data.startAt)} · ${data.mentor.fullName}`}
      action={<Badge tone={data.status === 'CANCELLED' ? 'error' : 'success'}>
        {SESSION_STATUS_LABEL[data.status]}
      </Badge>}
    >
      <NoticeLine notice={notice} />

      <div className="student-layout">
        <Panel title="عن الجلسة">
          <p className="collab-muted">{data.description ?? 'لا يوجد وصف.'}</p>
          <dl className="collab-meta">
            <div>
              <dt>النوع</dt>
              <dd>{data.kind === 'GROUP' ? 'جماعية' : 'فردية'}</dd>
            </div>
            <div>
              <dt>الوقت</dt>
              <dd>
                {formatTime(data.startAt)} — {formatTime(data.endAt)}
              </dd>
            </div>
            <div>
              <dt>المشاركون</dt>
              <dd>{formatArNumber(data.participants.length)}</dd>
            </div>
          </dl>
          {data.meetingUrl && upcoming ? (
            <a
              className="etra-btn etra-btn--discord etra-btn--md"
              href={data.meetingUrl}
              target="_blank"
              rel="noreferrer"
            >
              دخول الجلسة
            </a>
          ) : data.hasMeetingLink && upcoming ? (
            <p className="collab-link-pending">رابط الدخول يُفتح قبل الموعد بربع ساعة.</p>
          ) : null}
        </Panel>

        <Panel title="أهداف الجلسة ومهامها">
          {data.actionItems.length ? (
            <ul className="collab-checklist">
              {data.actionItems.map((item) => (
                <li key={item.id} className={item.done ? 'is-done' : ''}>
                  <span aria-hidden="true">{item.done ? '✓' : '○'}</span>
                  {item.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="student-empty-line">لم يضف المرشد مهاماً بعد.</p>
          )}
        </Panel>
      </div>

      {data.summary ? (
        <Panel title="ملخّص الجلسة">
          <p className="collab-summary">{data.summary}</p>
          {data.recordingUrl ? (
            <a href={data.recordingUrl} target="_blank" rel="noreferrer" className="student-text-link">
              مشاهدة التسجيل
            </a>
          ) : null}
        </Panel>
      ) : null}

      {upcoming ? (
        <div className="student-actions-row">
          <Button variant="danger" onClick={leave} disabled={busy}>
            الانسحاب من الجلسة
          </Button>
        </div>
      ) : null}
    </Page>
  )
}

// ===========================================================================
// المجتمع
// ===========================================================================

export function StudentCommunity() {
  const categories = useLoadable('/community/categories', NO_CATEGORIES)
  const [categoryId, setCategoryId] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [composing, setComposing] = useState(false)
  const [draft, setDraft] = useState({ title: '', body: '' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const navigate = useNavigate()

  const path = `/community/threads?${new URLSearchParams({
    ...(categoryId ? { categoryId } : {}),
    ...(query ? { search: query } : {}),
  }).toString()}`
  const threads = useLoadable(path, EMPTY_THREADS)

  async function createThread() {
    const target = categoryId || categories.data[0]?.id
    if (!target) {
      setNotice({ tone: 'error', text: 'لا توجد فئات متاحة للنشر.' })
      return
    }
    setBusy(true)
    setNotice(null)
    try {
      const created = await backendPost<{ id: string }>('/community/threads', {
        categoryId: target,
        title: draft.title.trim(),
        body: draft.body.trim(),
      })
      navigate(`/student/community/${created.id}`)
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر نشر الموضوع') })
    } finally {
      setBusy(false)
    }
  }

  /*
   * المجتمع صار مساحات معسكرات: لكل معسكر مساحة يدخلها مشتركوه ومرشده.
   * فمن لا معسكر له لا يرى «فئات فارغة» — يرى دعوةً مفهومة إلى المعسكرات.
   */
  const hasSpaces = categories.data.length > 0
  const spacesSettled = !categories.loading && !categories.error

  if (spacesSettled && !hasSpaces) {
    return (
      <Page title="المجتمع" eyebrow="مساحات المعسكرات">
        <Panel title="مجتمعك يبدأ بمعسكرك">
          <p className="collab-empty">
            لكل معسكر في إترا مساحته الخاصة: تناقش فيها زملاءك في الدفعة نفسها،
            ويشاركك مرشد المعسكر والإدارة. تفتح المساحة تلقائياً فور اشتراكك.
          </p>
          <Link
            className="etra-btn etra-btn--primary etra-btn--md"
            to="/bootcamps"
          >
            استعرض المعسكرات
          </Link>
        </Panel>
      </Page>
    )
  }

  return (
    <Page
      title="المجتمع"
      eyebrow="مساحات معسكراتك"
      action={
        hasSpaces ? (
          <Button variant="primary" onClick={() => setComposing((v) => !v)}>
            {composing ? 'إغلاق' : 'موضوع جديد'}
          </Button>
        ) : null
      }
    >
      <NoticeLine notice={notice} />

      {composing ? (
        <Panel title="موضوع جديد">
          <div className="collab-form-grid">
            <label className="collab-field">
              المساحة
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.data.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="collab-field">
              العنوان
              <input
                value={draft.title}
                maxLength={200}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="اكتب سؤالاً واضحاً"
              />
            </label>
          </div>
          <label className="collab-field">
            التفاصيل
            <textarea
              rows={6}
              value={draft.body}
              maxLength={20000}
              onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              placeholder="اشرح ما جرّبته وما الذي تعثّرت فيه"
            />
          </label>
          <Button variant="primary" onClick={createThread} disabled={busy}>
            {busy ? 'جارٍ النشر...' : 'نشر الموضوع'}
          </Button>
        </Panel>
      ) : null}

      <div className="collab-community-layout">
        <Panel title="مساحاتك">
          <button
            type="button"
            className={`collab-category ${categoryId === '' ? 'is-active' : ''}`}
            onClick={() => setCategoryId('')}
          >
            كل مساحاتي
          </button>
          {categories.data.map((category) => (
            <button
              key={category.id}
              type="button"
              className={`collab-category ${categoryId === category.id ? 'is-active' : ''}`}
              onClick={() => setCategoryId(category.id)}
            >
              {category.name}
            </button>
          ))}
          {!categories.data.length ? (
            <StateLine
              loading={categories.loading}
              error={categories.error}
              onRetry={categories.reload}
              empty="لا مساحات بعد."
            />
          ) : null}
        </Panel>

        <div>
          <form
            className="collab-search"
            onSubmit={(e) => {
              e.preventDefault()
              setQuery(search.trim())
            }}
          >
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث في المواضيع..."
            />
            <Button variant="secondary" type="submit">
              بحث
            </Button>
          </form>

          {threads.data.items.length ? (
            <div className="collab-thread-list">
              {threads.data.items.map((thread) => (
                <Link
                  key={thread.id}
                  to={`/student/community/${thread.id}`}
                  className="collab-thread-row"
                >
                  {/*
                    `avatarUrl` كان يصل من الخادم في كل صفّ ولا يُقرأ: كل
                    وجه في المجتمع حرفٌ واحد ولو رفع صاحبه صورته.
                  */}
                  <Avatar
                    name={thread.author.fullName}
                    src={thread.author.avatarUrl ?? undefined}
                    size="sm"
                  />
                  <div>
                    <h3>
                      {thread.isPinned ? <span aria-label="مثبّت"><Pin size={14} strokeWidth={1.8} aria-hidden /> </span> : null}
                      {thread.title}
                      {thread.status === 'LOCKED' ? <em> · مقفل</em> : null}
                    </h3>
                    <p className="collab-muted">
                      {thread.author.fullName} · {thread.category.name} ·{' '}
                      {formatRelative(thread.lastReplyAt ?? thread.createdAt)}
                    </p>
                  </div>
                  <div className="collab-thread-row__stats">
                    <span>{formatArNumber(thread.replyCount)} ردّ</span>
                    <span>{formatArNumber(thread.viewCount)} مشاهدة</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <Panel>
              <StateLine
                loading={threads.loading}
                error={threads.error}
                onRetry={threads.reload}
                empty="لا توجد مواضيع بعد — كن أول من ينشر."
              />
            </Panel>
          )}
        </div>
      </div>
    </Page>
  )
}

export function StudentThreadDetail() {
  const { id } = useParams<{ id: string }>()
  const user = useBackendUser()
  const thread = useLoadable<ForumThreadDetail | null>(
    id ? `/community/threads/${id}` : null,
    null,
  )
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const data = thread.data
  const isAuthor = Boolean(user && data && data.authorId === user.id)

  async function reply() {
    if (!id || body.trim().length < 2) return
    setBusy(true)
    setNotice(null)
    try {
      await backendPost(`/community/threads/${id}/replies`, { body: body.trim() })
      setBody('')
      thread.reload()
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر إرسال الردّ') })
    } finally {
      setBusy(false)
    }
  }

  async function accept(replyId: string) {
    setBusy(true)
    try {
      await backendPost(`/community/replies/${replyId}/accept`, {})
      thread.reload()
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر اعتماد الإجابة') })
    } finally {
      setBusy(false)
    }
  }

  if (!data) {
    return (
      <Page title="الموضوع">
        <Panel>
          <StateLine
            loading={thread.loading}
            error={thread.error}
            onRetry={thread.reload}
            empty="الموضوع غير موجود."
          />
          <Link to="/student/community" className="student-text-link">
            العودة للمجتمع
          </Link>
        </Panel>
      </Page>
    )
  }

  return (
    <Page
      title={data.title}
      eyebrow={`${data.category.name} · ${data.author.fullName} · ${formatRelative(data.createdAt)}`}
      action={data.status === 'LOCKED' ? <Badge tone="warning">مقفل</Badge> : null}
    >
      <NoticeLine notice={notice} />

      <Panel>
        <p className="collab-post-body">{data.body}</p>
      </Panel>

      <h2 className="collab-section-title">
        {formatArNumber(data.replies.length)} ردّ
      </h2>

      <div className="collab-reply-list">
        {data.replies.map((item) => (
          <article key={item.id} className={`collab-reply ${item.isAnswer ? 'is-answer' : ''}`}>
            <Avatar
              name={item.author.fullName}
              src={item.author.avatarUrl ?? undefined}
              size="md"
              viewable
            />
            <div>
              <div className="collab-reply__head">
                <strong>{item.author.fullName}</strong>
                <span className="collab-muted">{formatRelative(item.createdAt)}</span>
                {item.isAnswer ? <Badge tone="success">إجابة معتمدة</Badge> : null}
              </div>
              <p className="collab-post-body">{item.body}</p>
              {isAuthor && !item.isAnswer && item.authorId !== data.authorId ? (
                <button
                  type="button"
                  className="collab-link-btn"
                  onClick={() => void accept(item.id)}
                  disabled={busy}
                >
                  اعتماد كإجابة
                </button>
              ) : null}
            </div>
          </article>
        ))}
        {!data.replies.length ? (
          <p className="student-empty-line">لا ردود بعد.</p>
        ) : null}
      </div>

      {data.status === 'OPEN' ? (
        <Panel title="أضف ردّك">
          <textarea
            className="collab-textarea"
            rows={5}
            value={body}
            maxLength={10000}
            onChange={(e) => setBody(e.target.value)}
            placeholder="شارك ما تعرفه..."
          />
          <Button variant="primary" onClick={reply} disabled={busy || body.trim().length < 2}>
            {busy ? 'جارٍ الإرسال...' : 'إرسال الردّ'}
          </Button>
        </Panel>
      ) : (
        <Panel>
          <p className="student-empty-line">هذا الموضوع مقفل ولا يقبل ردوداً جديدة.</p>
        </Panel>
      )}
    </Page>
  )
}

// ===========================================================================
// المحادثات
// ===========================================================================

const CHAT_ROLE_LABEL: Record<string, string> = { MENTOR: 'مرشد', STUDENT: 'طالب', ADMIN: 'فريق إترا' }

const localDayKey = (value: string | Date) => new Date(value).toDateString()

/** وقت صفّ المحادثة: الساعة لرسائل اليوم، و«أمس»، ثم التاريخ. */
function listStamp(value: string): string {
  const key = localDayKey(value)
  if (key === localDayKey(new Date())) return formatTime(value)
  if (key === localDayKey(new Date(Date.now() - 86_400_000))) return 'أمس'
  return new Intl.DateTimeFormat('ar-SA', { day: 'numeric', month: 'short' }).format(new Date(value))
}

function dayDivider(value: string): string {
  const key = localDayKey(value)
  if (key === localDayKey(new Date())) return 'اليوم'
  if (key === localDayKey(new Date(Date.now() - 86_400_000))) return 'أمس'
  return formatDay(value)
}

/** معاينة صفّ المحادثة لرسالة وسائط بلا نصّ. */
function mediaPreview(attachments: Array<{ kind: 'IMAGE' | 'VIDEO' }> = []): string {
  if (!attachments.length) return ''
  const videos = attachments.filter((item) => item.kind === 'VIDEO').length
  const images = attachments.length - videos
  if (attachments.length === 1) return videos ? 'مقطع فيديو' : 'صورة'
  if (!videos) return `${formatArNumber(images)} صور`
  if (!images) return `${formatArNumber(videos)} مقاطع فيديو`
  return `${formatArNumber(attachments.length)} وسائط`
}

function MediaPreviewIcon({ attachments = [] }: { attachments?: Array<{ kind: 'IMAGE' | 'VIDEO' }> }) {
  if (!attachments.length) return null
  return attachments.some((item) => item.kind === 'VIDEO') ? (
    <Film size={14} aria-hidden className="collab-chat-row__media-icon" />
  ) : (
    <ImageIcon size={14} aria-hidden className="collab-chat-row__media-icon" />
  )
}

/** من الحافظة أو السحب: الملفات وحدها، بلا النص المصاحب. */
function filesFrom(list: DataTransferItemList | FileList | null | undefined): File[] {
  if (!list) return []
  if (list instanceof FileList) return [...list]
  return [...list]
    .filter((item) => item.kind === 'file')
    .map((item) => item.getAsFile())
    .filter((file): file is File => Boolean(file))
}

const MEDIA_ACCEPT = 'image/*,video/mp4,video/webm,video/quicktime,.mov,.heic,.heif'

function ChatScreen({ audience }: { audience: 'student' | 'mentor' }) {
  const user = useBackendUser()
  const { conversationId } = useParams<{ conversationId?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const conversations = useLoadable('/chat/conversations', NO_CONVERSATIONS)
  /*
   * مرشدو معسكرات الطالب. كان الطالب لا يستطيع مراسلة مرشده حتى يبدأ المرشد
   * — الخادم يسمح، لكن الشاشة لم تعرض مع من يبدأ. المرشد يبدأ من «طلابي».
   */
  const contacts = useLoadable<ChatContact[]>(
    audience === 'student' ? '/chat/contacts' : null,
    NO_CONTACTS,
  )
  const [activeId, setActiveId] = useState(conversationId ?? '')
  /**
   * على الجوال لوحة واحدة في كل مرة. فتح أول محادثة تلقائياً لا يقلب العرض —
   * وإلا لما رأى الطالب قائمته أبداً — إنما يقلبه اختيارٌ صريح أو رابط مباشر.
   */
  const [threadOpen, setThreadOpen] = useState(Boolean(conversationId))
  const [filter, setFilter] = useState('')
  const [startingWith, setStartingWith] = useState('')
  const [startError, setStartError] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  /** خطأ الإرسال يُعرض بجوار الخانة التي كُتب فيها — لا أعلى الصفحة. */
  const [sendError, setSendError] = useState('')
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const shellRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  /** وسائط الدرج — ترفع لحظة اختيارها وتُرسل مع الرسالة التالية. */
  const [pending, setPending] = useState<PendingMedia[]>([])
  const pendingRef = useRef<PendingMedia[]>([])
  pendingRef.current = pending
  const uploadsRef = useRef(new Map<string, AbortController>())
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const [viewer, setViewer] = useState<{
    items: ChatAttachment[]
    index: number
    title: string
    subtitle: string
  } | null>(null)

  const messages = useLoadable<ChatMessage[]>(
    activeId ? `/chat/conversations/${activeId}/messages` : null,
    [],
  )
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  const reloadMessages = messages.reload
  const reloadConversations = conversations.reload

  /*
   * رسائل لحظية: الخادم يبثّ `chat:message` لكل طرف، فتظهر الرسالة (وصورها)
   * دون تحديث الصفحة. وعودة التبويب للواجهة تحمّل ما فات إن انقطع الاتصال.
   */
  useEffect(() => {
    let stopSocket: (() => void) | undefined
    let socketToken: string | null = null
    const onMessage = (payload: { conversationId?: string }) => {
      if (payload?.conversationId && payload.conversationId === activeIdRef.current) reloadMessages()
      reloadConversations()
    }
    const syncSocket = () => {
      const token = readBackendAccessToken()
      if (token === socketToken) return
      stopSocket?.()
      stopSocket = undefined
      socketToken = token
      if (!token) return
      const connection = createAuthenticatedSocket(
        token,
        process.env.NEXT_PUBLIC_WS_URL ?? new URL(API_URL, window.location.origin).origin,
      )
      connection.socket.on(SOCKET_EVENTS.CHAT_MESSAGE_NEW, onMessage)
      connection.socket.on(SOCKET_EVENTS.CHAT_CONVERSATION_NEW, reloadConversations)
      stopSocket = () => {
        connection.socket.off(SOCKET_EVENTS.CHAT_MESSAGE_NEW, onMessage)
        connection.socket.off(SOCKET_EVENTS.CHAT_CONVERSATION_NEW, reloadConversations)
        connection.stop()
      }
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (activeIdRef.current) reloadMessages()
      reloadConversations()
    }
    syncSocket()
    window.addEventListener(ETRA_AUTH_CHANGED, syncSocket)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopSocket?.()
      window.removeEventListener(ETRA_AUTH_CHANGED, syncSocket)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [reloadMessages, reloadConversations])

  const releasePending = useCallback((items: PendingMedia[], { discard }: { discard: boolean }) => {
    for (const item of items) {
      uploadsRef.current.get(item.localId)?.abort()
      uploadsRef.current.delete(item.localId)
      if (discard && item.attachmentId) void discardChatUpload(item.attachmentId)
      URL.revokeObjectURL(item.prepared.previewUrl)
    }
  }, [])

  // الدرج يخصّ محادثته: الانتقال لمحادثة أخرى يلغي ما فيه. وكذا مغادرة الصفحة.
  useEffect(() => {
    return () => {
      releasePending(pendingRef.current, { discard: true })
      setPending([])
    }
  }, [activeId, releasePending])

  const patchPending = useCallback((localId: string, patch: Partial<PendingMedia>) => {
    setPending((items) => items.map((item) => (item.localId === localId ? { ...item, ...patch } : item)))
  }, [])

  const startUpload = useCallback(
    (item: PendingMedia, conversationId: string) => {
      const controller = new AbortController()
      uploadsRef.current.set(item.localId, controller)
      patchPending(item.localId, { status: 'uploading', progress: 0, error: undefined })
      uploadChatFile(conversationId, item.prepared, {
        signal: controller.signal,
        onProgress: (fraction) => patchPending(item.localId, { progress: fraction }),
      })
        .then((attachmentId) => patchPending(item.localId, { status: 'ready', progress: 1, attachmentId }))
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') return
          patchPending(item.localId, {
            status: 'error',
            error: backendErrorMessage(error, 'تعذّر رفع الملف'),
          })
        })
        .finally(() => uploadsRef.current.delete(item.localId))
    },
    [patchPending],
  )

  async function addFiles(files: File[]) {
    const conversationId = activeIdRef.current
    if (!files.length || !conversationId) return
    setSendError('')
    const room = CHAT_MAX_ATTACHMENTS - pendingRef.current.length
    if (room <= 0) {
      setSendError(`أقصى عدد في الرسالة الواحدة ${formatArNumber(CHAT_MAX_ATTACHMENTS)} ملفات — أرسل هذه أولاً`)
      return
    }
    const accepted = files.slice(0, room)
    const problems: string[] = []
    if (files.length > room) {
      problems.push(`أُضيف ${formatArNumber(room)} فقط — الحدّ ${formatArNumber(CHAT_MAX_ATTACHMENTS)} ملفات في الرسالة`)
    }
    for (const file of accepted) {
      try {
        const prepared = await prepareChatFile(file)
        // تبدّلت المحادثة أثناء التجهيز؟ لا يُرفع الملف إلى محادثة لم تعد مفتوحة.
        if (activeIdRef.current !== conversationId) {
          URL.revokeObjectURL(prepared.previewUrl)
          return
        }
        const item: PendingMedia = {
          localId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          prepared,
          status: 'uploading',
          progress: 0,
        }
        setPending((items) => [...items, item])
        startUpload(item, conversationId)
      } catch (error) {
        problems.push(error instanceof ChatMediaError ? error.message : `تعذّر تجهيز «${file.name}»`)
      }
    }
    if (problems.length) setSendError(problems.join(' · '))
    inputRef.current?.focus()
  }

  function removePending(localId: string) {
    const item = pendingRef.current.find((entry) => entry.localId === localId)
    if (!item) return
    releasePending([item], { discard: true })
    setPending((items) => items.filter((entry) => entry.localId !== localId))
  }

  function retryPending(localId: string) {
    const item = pendingRef.current.find((entry) => entry.localId === localId)
    if (item && activeIdRef.current) startUpload(item, activeIdRef.current)
  }

  const uploading = pending.some((item) => item.status === 'uploading')
  const failed = pending.some((item) => item.status === 'error')
  const readyIds = pending.flatMap((item) => (item.status === 'ready' && item.attachmentId ? [item.attachmentId] : []))

  function open(id: string) {
    setActiveId(id)
    setThreadOpen(true)
  }

  useEffect(() => {
    if (conversationId) open(conversationId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId])

  useEffect(() => {
    const first = conversations.data[0]
    if (!activeId && first && !searchParams.get('with')) setActiveId(first.id)
  }, [conversations.data, activeId, searchParams])

  /** المحادثة القائمة مع هذا الطرف إن وُجدت — الخادم يعيدها بدل نسخة ثانية. */
  function conversationWith(userId: string) {
    return conversations.data.find((conversation) =>
      conversation.participants.some((p) => p.userId === userId),
    )
  }

  async function startWith(contact: ChatContact) {
    const existing = conversationWith(contact.userId)
    if (existing) {
      open(existing.id)
      return
    }
    setStartingWith(contact.userId)
    setStartError('')
    try {
      const created = await backendPost<Conversation>('/chat/conversations', {
        userId: contact.userId,
      })
      open(created.id)
      conversations.reload()
    } catch (error) {
      setStartError(backendErrorMessage(error, 'تعذّر بدء المحادثة'))
    } finally {
      setStartingWith('')
    }
  }

  // «راسل مرشد المعسكر» من صفحة المعسكر يصل بـ`?with=<المرشد>`.
  const withId = searchParams.get('with')
  useEffect(() => {
    if (!withId || conversations.loading || contacts.loading) return
    const contact = contacts.data.find((row) => row.userId === withId)
    const existing = conversationWith(withId)
    if (existing) open(existing.id)
    else if (contact) void startWith(contact)
    else setStartError('لا تتيح علاقتك الحالية مراسلة هذا المرشد — تواصل مع الدعم.')
    setSearchParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withId, conversations.loading, contacts.loading])

  const peerIds = new Set(
    conversations.data.flatMap((conversation) =>
      conversation.participants.map((p) => p.userId),
    ),
  )
  const newContacts = contacts.data.filter((contact) => !peerIds.has(contact.userId))
  const needle = filter.trim().toLowerCase()
  const visible = needle
    ? conversations.data.filter((conversation) =>
        conversation.participants.some(
          (p) => p.userId !== user?.id && p.user.fullName.toLowerCase().includes(needle),
        ),
      )
    : conversations.data

  // تعليم المحادثة مقروءة عند فتحها — العدّاد يعكس ما لم يُقرأ فعلاً
  useEffect(() => {
    if (!activeId) return
    backendPatch(`/chat/conversations/${activeId}/read`, {})
      .then(() => conversations.reload())
      .catch(() => {
        // فشل التعليم لا يمنع القراءة — العدّاد يصحّ في التحميل التالي
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId])

  // على الجوال تملأ المحادثة المفتوحة الشاشة: رأسها تحت الشريط العلوي وخانة الكتابة فوق السفلي.
  useEffect(() => {
    if (threadOpen && window.matchMedia('(max-width: 960px)').matches) {
      shellRef.current?.scrollIntoView({ block: 'start' })
    }
  }, [threadOpen, activeId])

  /*
   * التمرير داخل صندوق الرسائل لا `scrollIntoView`: الأخيرة تمرّر الصفحة
   * كلّها أيضاً، فيقفز الجوال إلى أسفل الشاشة مع كل رسالة تصل.
   */
  const lastMessageId = messages.data[0]?.id
  useEffect(() => {
    const box = scrollRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [lastMessageId, activeId, threadOpen])

  /** صورة وصلت بعد التمرير وغيّرت الارتفاع: نبقى في الأسفل إن كنّا فيه. */
  const keepPinned = useCallback(() => {
    const box = scrollRef.current
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 240) box.scrollTop = box.scrollHeight
  }, [])

  const active = conversations.data.find((c) => c.id === activeId)
  const other = active?.participants.find((p) => p.userId !== user?.id)?.user
  const otherName = other?.fullName ?? 'إترا'
  // `!== false` لا `=== true`: ردٌّ قديم بلا الحقل يبقى قابلاً للكتابة، والخادم
  // هو الحَكَم على أي حال.
  const writable = active?.canSend !== false

  useEffect(() => {
    setSendError('')
  }, [activeId])

  // الخادم يعيد الأحدث أولاً للترحيل؛ العرض يحتاج الترتيب الزمني
  const ordered = useMemo(() => [...messages.data].reverse(), [messages.data])

  /** الخانة تتّسع مع النص حتى ستة أسطر تقريباً ثم تتمرّر. */
  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`
  }, [draft])

  const canSendNow = Boolean(draft.trim() || readyIds.length) && !uploading && !failed && !busy

  async function send() {
    if (!activeId || busy) return
    if (uploading) {
      setSendError('انتظر حتى يكتمل رفع الملفات ثم أرسل')
      return
    }
    if (failed) {
      setSendError('أعد رفع الملفات التي تعذّر رفعها أو أزلها قبل الإرسال')
      return
    }
    if (!draft.trim() && !readyIds.length) return
    setBusy(true)
    setSendError('')
    const sentItems = pendingRef.current
    try {
      await backendPost(`/chat/conversations/${activeId}/messages`, {
        body: draft.trim(),
        ...(readyIds.length ? { attachmentIds: readyIds } : {}),
      })
      setDraft('')
      // أُرسلت: لا تُحذف من التخزين — تُحرَّر المعاينات المحلية فقط.
      releasePending(sentItems, { discard: false })
      setPending([])
      messages.reload()
      conversations.reload()
      inputRef.current?.focus()
    } catch (error) {
      setSendError(backendErrorMessage(error, 'تعذّر إرسال الرسالة'))
      // ٤٠٣ = انتهت العلاقة منذ حُمّلت القائمة: إعادة تحميلها تُحوّل المحادثة
      // إلى القراءة فقط بدل أن يعيد المستخدم المحاولة بلا جدوى.
      if (error instanceof BackendError && error.status === 403) conversations.reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Page
      title="المحادثات"
      eyebrow={audience === 'mentor' ? 'تواصل مباشرةً مع طلابك المرتبطين بك' : 'تواصل مع مرشدك أو الدعم'}
    >
      <div ref={shellRef} className={`collab-chat-shell${threadOpen ? ' is-thread-open' : ''}`}>
        <aside className="collab-chat-sidebar" aria-label="قائمة المحادثات">
          {conversations.data.length > 4 ? (
            <label className="collab-chat-search">
              <Search size={17} aria-hidden />
              <input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="ابحث بالاسم"
                aria-label="ابحث في محادثاتك بالاسم"
              />
            </label>
          ) : null}

          <div className="collab-chat-list">
            {audience === 'student' && newContacts.length ? (
              <div className="collab-chat-contacts" aria-label="ابدأ محادثة مع مرشدك">
                <p className="collab-chat-contacts__title">ابدأ محادثة مع مرشدك</p>
                {newContacts.map((contact) => (
                  <button
                    key={contact.userId}
                    type="button"
                    className="collab-chat-contact"
                    disabled={Boolean(startingWith)}
                    onClick={() => void startWith(contact)}
                  >
                    <Avatar
                      name={contact.fullName}
                      src={contact.avatarUrl ?? undefined}
                      size="md"
                    />
                    <span className="collab-chat-row__main">
                      <strong>{contact.fullName}</strong>
                      <small>
                        {contact.bootcamps.length
                          ? `مرشد ${contact.bootcamps.join('، ')}`
                          : 'مرشدك'}
                      </small>
                    </span>
                    <span className="collab-chat-contact__cta">
                      {startingWith === contact.userId ? 'جارٍ الفتح...' : 'مراسلة'}
                    </span>
                  </button>
                ))}
                {startError ? (
                  <p className="collab-chat-error" role="alert">
                    {startError}
                  </p>
                ) : null}
              </div>
            ) : null}

            {visible.length ? (
              visible.map((conversation) => {
                const peer = conversation.participants.find((p) => p.userId !== user?.id)
                const last = conversation.messages[0]
                const unread = conversation.unreadCount > 0
                const stamp = conversation.lastMessageAt ?? last?.createdAt
                return (
                  <button
                    key={conversation.id}
                    type="button"
                    aria-current={conversation.id === activeId ? 'true' : undefined}
                    className={`collab-chat-row${conversation.id === activeId ? ' is-active' : ''}${unread ? ' is-unread' : ''}`}
                    onClick={() => open(conversation.id)}
                  >
                    <Avatar
                      name={peer?.user.fullName ?? 'إترا'}
                      src={peer?.user.avatarUrl ?? undefined}
                      size="md"
                    />
                    <span className="collab-chat-row__main">
                      <span className="collab-chat-row__top">
                        <strong>{peer?.user.fullName ?? 'إترا'}</strong>
                        {stamp ? <time dateTime={stamp}>{listStamp(stamp)}</time> : null}
                      </span>
                      <span className="collab-chat-row__bottom">
                        <small>
                          {last ? (
                            <>
                              {last.sender.id === user?.id ? 'أنت: ' : ''}
                              <MediaPreviewIcon attachments={last.attachments} />
                              {last.body || mediaPreview(last.attachments)}
                            </>
                          ) : (
                            'لا رسائل بعد'
                          )}
                        </small>
                        {unread ? (
                          <span className="collab-unread" aria-label={`${formatArNumber(conversation.unreadCount)} غير مقروءة`}>
                            {formatArNumber(conversation.unreadCount)}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                )
              })
            ) : needle && conversations.data.length ? (
              <p className="student-empty-line">لا محادثة باسمٍ يطابق «{filter.trim()}».</p>
            ) : (
              /*
                نصٌّ يصف الواقع.
                كان يقول «تبدأ المحادثة من صفحة مرشدك أو الدعم» بينما لا زرّ
                لبدء محادثة في أيّهما — يُرسل المستخدم يبحث عمّا لا وجود له.
                فيُقال ما يجري فعلاً، ويُعطى المسار الذي يعمل: تذكرة دعم.
              */
              <div className="collab-chat-empty">
                <StateLine
                  loading={conversations.loading}
                  error={conversations.error}
                  onRetry={conversations.reload}
                  empty={
                    audience === 'mentor'
                      ? 'لا توجد محادثات بعد — ابدأ محادثة من صفحة «طلابي».'
                      : newContacts.length
                        ? 'لا توجد محادثات بعد — اختر مرشدك أعلاه لتبدأ.'
                        : 'لا توجد محادثات بعد — تظهر هنا محادثاتك مع مرشد معسكرك وفريق الدعم.'
                  }
                />
                {audience === 'student' && !conversations.loading && !conversations.error ? (
                  <Button to="/student/support" variant="secondary" size="sm">
                    تواصل مع الدعم
                  </Button>
                ) : null}
              </div>
            )}
          </div>

          <p className="collab-chat-privacy">
            <ShieldCheck size={15} aria-hidden />
            <span>يمكن لإدارة إترا مراجعة المحادثات لضمان جودة الإرشاد والتواصل، بما فيها الرسائل المحذوفة.</span>
          </p>
        </aside>

        <section
          className={`collab-chat-thread${dragging ? ' is-dragging' : ''}`}
          aria-label={active ? `محادثتك مع ${otherName}` : 'المحادثة'}
          onDragEnter={(e) => {
            if (!active || !writable || !e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            dragDepth.current += 1
            setDragging(true)
          }}
          onDragOver={(e) => {
            if (!active || !writable || !e.dataTransfer.types.includes('Files')) return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'copy'
          }}
          onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1)
            if (!dragDepth.current) setDragging(false)
          }}
          onDrop={(e) => {
            if (!active || !writable) return
            e.preventDefault()
            dragDepth.current = 0
            setDragging(false)
            void addFiles(filesFrom(e.dataTransfer.files))
          }}
        >
          {dragging ? (
            <div className="collab-chat-dropzone" aria-hidden>
              <UploadCloud size={40} />
              <strong>أفلت الصور أو المقاطع هنا</strong>
              <span>حتى {formatArNumber(CHAT_MAX_ATTACHMENTS)} ملفات في الرسالة</span>
            </div>
          ) : null}
          {active ? (
            <>
              <header className="collab-chat-thread__head">
                <button
                  type="button"
                  className="collab-chat-back"
                  aria-label="العودة إلى المحادثات"
                  onClick={() => setThreadOpen(false)}
                >
                  <ArrowRight size={19} aria-hidden />
                </button>
                <Avatar
                  name={otherName}
                  src={other?.avatarUrl ?? undefined}
                  size="md"
                  viewable
                  caption={other?.role ? CHAT_ROLE_LABEL[other.role] : undefined}
                />
                <div className="collab-chat-thread__who">
                  <strong>{otherName}</strong>
                  {other?.role && CHAT_ROLE_LABEL[other.role] ? (
                    <small>{CHAT_ROLE_LABEL[other.role]}</small>
                  ) : null}
                </div>
              </header>

              <div className="collab-chat-messages" ref={scrollRef}>
                {ordered.map((message, index) => {
                  const previous = ordered[index - 1]
                  const newDay =
                    !previous || localDayKey(previous.createdAt) !== localDayKey(message.createdAt)
                  const grouped = !newDay && previous?.senderId === message.senderId
                  const mine = message.senderId === user?.id
                  const media = message.attachments ?? []
                  const senderName = mine ? 'أنت' : message.sender?.fullName ?? otherName
                  return (
                    <Fragment key={message.id}>
                      {newDay ? (
                        <div className="collab-chat-day">
                          <span>{dayDivider(message.createdAt)}</span>
                        </div>
                      ) : null}
                      <div
                        className={`collab-bubble${mine ? ' is-mine' : ''}${grouped ? ' is-grouped' : ''}${media.length ? ' has-media' : ''}${media.length && !message.body ? ' is-media-only' : ''}`}
                        onLoadCapture={keepPinned}
                      >
                        {media.length ? (
                          <ChatMediaGallery
                            attachments={media}
                            onBroken={messages.reload}
                            onOpen={(index) =>
                              setViewer({
                                items: media,
                                index,
                                title: senderName,
                                subtitle: formatDateTime(message.createdAt),
                              })
                            }
                          />
                        ) : null}
                        {message.body ? <p>{message.body}</p> : null}
                        <time dateTime={message.createdAt} title={formatDateTime(message.createdAt)}>
                          {formatTime(message.createdAt)}
                        </time>
                      </div>
                    </Fragment>
                  )
                })}
                {!ordered.length ? (
                  <div className="collab-chat-empty collab-chat-empty--thread">
                    {messages.loading || messages.error ? null : <MessagesSquare size={36} aria-hidden />}
                    <StateLine
                      loading={messages.loading}
                      error={messages.error}
                      onRetry={messages.reload}
                      empty={`ابدأ المحادثة برسالة إلى ${otherName}.`}
                    />
                  </div>
                ) : null}
              </div>

              {writable ? (
                <div className="collab-chat-compose">
                  {sendError ? (
                    <p className="collab-chat-error" role="alert">
                      {sendError}
                    </p>
                  ) : null}
                  <ChatComposerTray
                    items={pending}
                    onRemove={removePending}
                    onRetry={retryPending}
                    disabled={busy}
                  />
                  {uploading ? (
                    <p className="collab-chat-uploading" role="status">
                      جارٍ رفع {formatArNumber(pending.filter((item) => item.status === 'uploading').length)} من الملفات — يمكنك كتابة تعليق في الأثناء
                    </p>
                  ) : null}
                  <form
                    className="collab-chat-input"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void send()
                    }}
                  >
                    <input
                      ref={fileRef}
                      type="file"
                      accept={MEDIA_ACCEPT}
                      multiple
                      hidden
                      onChange={(e) => {
                        const files = filesFrom(e.currentTarget.files)
                        // تصفير القيمة يسمح باختيار الملف نفسه مرة أخرى بعد إزالته.
                        e.currentTarget.value = ''
                        void addFiles(files)
                      }}
                    />
                    <button
                      type="button"
                      className="collab-chat-attach"
                      onClick={() => fileRef.current?.click()}
                      disabled={busy || pending.length >= CHAT_MAX_ATTACHMENTS}
                      aria-label="إرفاق صور أو مقاطع فيديو"
                      title="إرفاق صور أو مقاطع فيديو"
                    >
                      <ImagePlus size={21} aria-hidden />
                    </button>
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={draft}
                      maxLength={5000}
                      onChange={(e) => setDraft(e.target.value)}
                      onPaste={(e) => {
                        // لقطة شاشة منسوخة تُرفق مباشرةً كما في تطبيقات المراسلة.
                        const files = filesFrom(e.clipboardData?.items)
                        if (!files.length) return
                        e.preventDefault()
                        void addFiles(files)
                      }}
                      onKeyDown={(e) => {
                        // Enter يرسل، وShift+Enter سطر جديد؛ ولا إرسال أثناء تركيب حروف لوحة المفاتيح.
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          void send()
                        }
                      }}
                      placeholder={pending.length ? 'أضف تعليقاً (اختياري)...' : 'اكتب رسالتك...'}
                      aria-label={`رسالة إلى ${otherName}`}
                      aria-invalid={sendError ? true : undefined}
                    />
                    <button
                      type="submit"
                      className="collab-chat-send"
                      disabled={!canSendNow}
                      aria-label="إرسال"
                      title={uploading ? 'انتظر اكتمال الرفع' : 'إرسال (Enter)'}
                    >
                      <Send size={19} aria-hidden />
                    </button>
                  </form>
                  {draft.length > 4500 ? (
                    <small className="collab-chat-limit">
                      {formatArNumber(5000 - draft.length)} حرفاً متبقياً
                    </small>
                  ) : null}
                </div>
              ) : (
                <p className="collab-chat-readonly" role="status">
                  <Lock size={16} aria-hidden />
                  <span>
                    <strong>المحادثة للقراءة فقط</strong>
                    {' '}انتهت علاقة الإرشاد بينكما — يبقى السجلّ متاحاً لك.
                    {audience === 'student' ? (
                      <>
                        {' '}للمساعدة <Link to="/student/support">تواصل مع الدعم</Link>.
                      </>
                    ) : null}
                  </span>
                </p>
              )}
            </>
          ) : (
            <div className="collab-chat-empty collab-chat-empty--thread">
              <MessagesSquare size={44} aria-hidden />
              <strong>اختر محادثة من القائمة</strong>
              <p className="collab-muted">رسائلك مع مرشدك وفريق إترا تظهر هنا.</p>
            </div>
          )}
        </section>
      </div>
      {viewer ? (
        <ChatMediaViewer
          items={viewer.items}
          startIndex={viewer.index}
          title={viewer.title}
          subtitle={viewer.subtitle}
          onClose={() => setViewer(null)}
        />
      ) : null}
    </Page>
  )
}


export function StudentChat() {
  return <ChatScreen audience="student" />
}

export function MentorChat() {
  return <ChatScreen audience="mentor" />
}
