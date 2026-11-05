import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowRight, Lock, MessagesSquare, Pin, Search, Send, ShieldCheck } from 'lucide-react'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import {
  BackendError,
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
  useBackendUser,
} from '../lib/backendClient'
import {
  formatDateTime,
  formatDay,
  formatRelative,
  formatTime,
  useLoadable,
  SESSION_STATUS_LABEL,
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
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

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
    if (!id || !(await confirmDialog('هل تريد الانسحاب من هذه الجلسة؟'))) return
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

  const messages = useLoadable<ChatMessage[]>(
    activeId ? `/chat/conversations/${activeId}/messages` : null,
    [],
  )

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
  useEffect(() => {
    const box = scrollRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [messages.data, threadOpen])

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

  async function send() {
    if (!activeId || !draft.trim() || busy) return
    setBusy(true)
    setSendError('')
    try {
      await backendPost(`/chat/conversations/${activeId}/messages`, {
        body: draft.trim(),
      })
      setDraft('')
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
                          {last
                            ? `${last.sender.id === user?.id ? 'أنت: ' : ''}${last.body}`
                            : 'لا رسائل بعد'}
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

        <section className="collab-chat-thread" aria-label={active ? `محادثتك مع ${otherName}` : 'المحادثة'}>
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
                  return (
                    <Fragment key={message.id}>
                      {newDay ? (
                        <div className="collab-chat-day">
                          <span>{dayDivider(message.createdAt)}</span>
                        </div>
                      ) : null}
                      <div
                        className={`collab-bubble${mine ? ' is-mine' : ''}${grouped ? ' is-grouped' : ''}`}
                      >
                        <p>{message.body}</p>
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
                  <form
                    className="collab-chat-input"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void send()
                    }}
                  >
                    <textarea
                      ref={inputRef}
                      rows={1}
                      value={draft}
                      maxLength={5000}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        // Enter يرسل، وShift+Enter سطر جديد؛ ولا إرسال أثناء تركيب حروف لوحة المفاتيح.
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          void send()
                        }
                      }}
                      placeholder="اكتب رسالتك..."
                      aria-label={`رسالة إلى ${otherName}`}
                      aria-invalid={sendError ? true : undefined}
                    />
                    <button
                      type="submit"
                      className="collab-chat-send"
                      disabled={busy || !draft.trim()}
                      aria-label="إرسال"
                      title="إرسال (Enter)"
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
    </Page>
  )
}


export function StudentChat() {
  return <ChatScreen audience="student" />
}

export function MentorChat() {
  return <ChatScreen audience="mentor" />
}
