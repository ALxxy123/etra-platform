import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { CalendarPlus, CheckCircle2, Lock, PlayCircle, Radio, Sun, XCircle } from 'lucide-react'
import { Badge } from '../Badge/Badge'
import { PlainProse } from '../PlainProse/PlainProse'
import { AnalyticsEvent, track } from '../../../lib/analytics'
import { backendPost } from '../../lib/backendClient'
import { safeExternalUrl, isMissedSession } from '../../lib/bootcampLearning'
import {
  completedCount,
  formatCountdown,
  msUntilStart,
  roadmapState,
  sessionWeek,
  type BootcampSession,
  type RoadmapState,
} from '../../lib/bootcampSession'
import { formatArNumber } from '../../lib/formatAr'
import { buildIcs, downloadIcs, type CalendarEvent } from '../../lib/icsCalendar'
import { isDiscordLink } from '../../lib/discordIntegration'
import type { DiscordLive } from '../../lib/useDiscordLive'
import './BootcampRoadmap.css'

/**
 * خريطة المعسكر للمشترك: الجلسات مساراً عمودياً مجمّعاً بالأسابيع.
 *
 * كل عقدة تعرف حالتها من الوقت وحده (`roadmapState`) وتتبدّل أمام الطالب بلا
 * تحديث: مقفلة ⇐ اليوم ⇐ تبدأ قريباً ⇐ مباشر الآن ⇐ انتهت. والرابط نفسه مقفل في
 * الخادم حتى ربع ساعة قبل الموعد، فحين تبلغ جلسةٌ نافذتها يُعاد الجلب لفتحه.
 */

const WHEN = new Intl.DateTimeFormat('ar-SA', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Riyadh',
  calendar: 'gregory',
  numberingSystem: 'arab',
})
const TIME = new Intl.DateTimeFormat('ar-SA', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Riyadh',
  numberingSystem: 'arab',
})

function when(iso?: string | null): string {
  if (!iso) return 'الموعد يُعلن قريباً'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? 'الموعد يُعلن قريباً' : `${WHEN.format(date)} بتوقيت الرياض`
}

const STATE_BADGE: Record<RoadmapState, { text: string; tone: 'brand' | 'success' | 'warning' | 'gray' }> = {
  UNSCHEDULED: { text: 'بلا موعد', tone: 'gray' },
  LOCKED: { text: 'مقفلة', tone: 'gray' },
  TODAY: { text: 'اليوم', tone: 'brand' },
  SOON: { text: 'تبدأ قريباً', tone: 'warning' },
  LIVE: { text: 'مباشر الآن', tone: 'success' },
  ENDED: { text: 'انتهت', tone: 'gray' },
  CANCELLED: { text: 'أُلغيت', tone: 'gray' },
}

const STATE_ICON: Record<RoadmapState, typeof Lock> = {
  UNSCHEDULED: Lock,
  LOCKED: Lock,
  TODAY: Sun,
  SOON: PlayCircle,
  LIVE: Radio,
  ENDED: CheckCircle2,
  CANCELLED: XCircle,
}

function statusLine(session: BootcampSession, state: RoadmapState, now: Date): string {
  const left = msUntilStart(session, now)
  switch (state) {
    case 'LOCKED':
      return left === null ? '' : `باقي ${formatCountdown(left)}`
    case 'TODAY':
      return `اليوم الساعة ${TIME.format(new Date(session.startAt as string))} · باقي ${formatCountdown(left ?? 0)}`
    case 'SOON':
      return `تبدأ خلال ${formatCountdown(left ?? 0)} — الدخول مفتوح الآن`
    case 'LIVE':
      return 'بدأ البث المباشر — ادخل الآن'
    case 'ENDED':
      return safeExternalUrl(session.recordingUrl)
        ? 'انتهى وقت البث — تابع المسجّل'
        : 'انتهى وقت البث — التسجيل يُرفع قريباً ويصلك إشعار به'
    case 'CANCELLED':
      return 'ألغى المرشد هذه الجلسة'
    default:
      return 'يُعلن موعدها قريباً'
  }
}

function calendarEvent(session: BootcampSession, pageUrl: string): CalendarEvent | null {
  if (!session.startAt || !session.endAt) return null
  return {
    uid: session.id,
    title: session.title,
    startAt: session.startAt,
    endAt: session.endAt,
    description: `رابط الدخول يُفتح في صفحة المعسكر قبل الموعد بربع ساعة:\n${pageUrl}`,
    url: pageUrl,
  }
}

export function BootcampRoadmap({
  sessions,
  now,
  fallbackUrl,
  courseId,
  courseTitle,
  onLinkWindow,
  discord,
}: {
  sessions: BootcampSession[]
  now: Date
  fallbackUrl: string | null
  courseId: string
  courseTitle: string
  /** جلسةٌ بلغت نافذة الدخول ورابطها ما زال مقفلاً في الرد — أعد الجلب. */
  onLinkWindow: () => void
  discord?: DiscordLive
}) {
  const ordered = [...sessions].sort(
    (a, b) => new Date(a.startAt ?? 0).getTime() - new Date(b.startAt ?? 0).getTime(),
  )
  const firstStart = ordered.find((session) => session.startAt)?.startAt
  const done = completedCount(ordered, now)
  const active = ordered.filter((session) => session.status !== 'CANCELLED')
  const upcoming = active.filter((session) => ['LOCKED', 'TODAY', 'SOON', 'LIVE'].includes(roadmapState(session, now)))
  const pageUrl = typeof window === 'undefined' ? '' : `${window.location.origin}/student/bootcamps/${courseId}`

  // مرّة كل ٣٠ ثانية على الأكثر: ساعة جهاز متقدّمة قليلاً لا تُغرق الخادم.
  const lastRefresh = useRef(0)
  const waitingForLink = ordered.some((session) => {
    const state = roadmapState(session, now)
    return (state === 'SOON' || state === 'LIVE') && !session.meetingUrl && session.hasMeetingLink
  })
  useEffect(() => {
    if (!waitingForLink || Date.now() - lastRefresh.current < 30_000) return
    lastRefresh.current = Date.now()
    onLinkWindow()
  }, [waitingForLink, now, onLinkWindow])

  if (!ordered.length) {
    return (
      <section className="roadmap" id="sessions">
        <h2 className="roadmap__title">خريطة المعسكر</h2>
        <p className="roadmap__empty" role="status">
          لم يُنشر جدول الجلسات بعد — يصلك إشعار فور نشره من المرشد.
        </p>
      </section>
    )
  }

  const weeks = new Map<number, BootcampSession[]>()
  for (const session of ordered) {
    const week = sessionWeek(session, firstStart)
    weeks.set(week, [...(weeks.get(week) ?? []), session])
  }
  const percent = active.length ? Math.round((done / active.length) * 100) : 0

  function exportCalendar(rows: BootcampSession[], fileName: string) {
    const events = rows.map((session) => calendarEvent(session, pageUrl)).filter((event): event is CalendarEvent => event !== null)
    if (events.length) downloadIcs(buildIcs(events, courseTitle), fileName)
  }

  // الترقيم يتخطّى الملغاة: «الجلسة ٤» تبقى الرابعة التي ستُعقد فعلاً.
  const numberOf = new Map<string, number>()
  for (const session of ordered) {
    if (session.status !== 'CANCELLED') numberOf.set(session.id, numberOf.size + 1)
  }

  return (
    <section className="roadmap" id="sessions" aria-labelledby="roadmap-title">
      <header className="roadmap__head">
        <div>
          <h2 className="roadmap__title" id="roadmap-title">خريطة المعسكر</h2>
          <p>
            الجلسات المنتهية: {formatArNumber(done)} من {formatArNumber(active.length)}
            {upcoming[0] && roadmapState(upcoming[0], now) === 'LOCKED'
              ? ` · القادمة بعد ${formatCountdown(msUntilStart(upcoming[0], now) ?? 0)}`
              : ''}
          </p>
        </div>
        {upcoming.length ? (
          <button
            type="button"
            className="etra-btn etra-btn--secondary etra-btn--sm roadmap__calendar"
            onClick={() => exportCalendar(upcoming, 'etra-bootcamp-schedule.ics')}
          >
            <CalendarPlus size={16} aria-hidden="true" /> أضف الجدول إلى تقويمك
          </button>
        ) : null}
      </header>
      <div
        className="roadmap__progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-label={`انتهت ${formatArNumber(percent)}٪ من الجلسات`}
      >
        <span style={{ width: `${percent}%` }} />
      </div>

      {[...weeks.entries()].map(([week, rows]) => (
        <div className="roadmap__week" key={week}>
          <h3 className="roadmap__week-label">الأسبوع {formatArNumber(week)}</h3>
          <ol className="roadmap__path">
            {rows.map((session) => (
              <RoadmapNode
                key={session.id}
                session={session}
                index={numberOf.get(session.id) ?? null}
                now={now}
                fallbackUrl={fallbackUrl}
                discord={discord}
                onCalendar={() =>
                  exportCalendar([session], `etra-session-${numberOf.get(session.id) ?? 0}.ics`)
                }
              />
            ))}
          </ol>
        </div>
      ))}
    </section>
  )
}

function RoadmapNode({
  session,
  index,
  now,
  fallbackUrl,
  discord,
  onCalendar,
}: {
  session: BootcampSession
  index: number | null
  now: Date
  fallbackUrl: string | null
  discord?: DiscordLive
  onCalendar: () => void
}) {
  const state = roadmapState(session, now)
  const badge = STATE_BADGE[state]
  const Icon = STATE_ICON[state]
  const missed = isMissedSession(session, now)
  const recording = safeExternalUrl(session.recordingUrl)

  return (
    <li className={`roadmap-node roadmap-node--${state.toLowerCase()}`}>
      <span className="roadmap-node__marker" aria-hidden="true">
        <Icon size={18} strokeWidth={2.2} />
      </span>
      <div className="roadmap-node__card">
        <div className="roadmap-node__top">
          {index !== null ? <span className="roadmap-node__index">الجلسة {formatArNumber(index)}</span> : null}
          <Badge tone={badge.tone}>
            {state === 'LIVE' ? <span className="roadmap-node__pulse" aria-hidden="true" /> : null}
            {badge.text}
          </Badge>
          {missed ? <Badge tone="warning">لم يُسجَّل حضورك</Badge> : null}
        </div>
        <h4>{session.title}</h4>
        <p className="roadmap-node__when">{when(session.startAt)}</p>
        <p className="roadmap-node__status" role={state === 'LIVE' || state === 'SOON' ? 'status' : undefined}>
          {statusLine(session, state, now)}
        </p>

        {session.description && state !== 'ENDED' ? (
          <PlainProse className="roadmap-node__desc" source={session.description} />
        ) : null}
        {session.summary && state === 'ENDED' ? (
          <details className="roadmap-node__summary">
            <summary>ملخّص الجلسة</summary>
            <PlainProse source={session.summary} />
          </details>
        ) : null}

        <div className="roadmap-node__actions">
          {state === 'SOON' || state === 'LIVE' ? (
            <JoinButton session={session} live={state === 'LIVE'} fallbackUrl={fallbackUrl} discord={discord} />
          ) : null}
          {state === 'ENDED' && recording ? (
            <a
              className={`etra-btn etra-btn--sm ${missed ? 'etra-btn--primary' : 'etra-btn--secondary'}`}
              href={recording}
              target="_blank"
              rel="noreferrer noopener"
            >
              <PlayCircle size={16} aria-hidden="true" /> تابع المسجّل
            </a>
          ) : null}
          {state === 'LOCKED' || state === 'TODAY' ? (
            <button type="button" className="roadmap-node__link" onClick={onCalendar}>
              <CalendarPlus size={15} aria-hidden="true" /> أضف إلى تقويمي
            </button>
          ) : null}
        </div>
      </div>
    </li>
  )
}

/**
 * زرّ الدخول — لا يظهر إلا حين يكون الدخول ممكناً فعلاً.
 *
 * الضغط يسجّل الحضور (`POST /sessions/:id/attendance`): إحصاءٌ لا بوّابة، فلا
 * يُنتظر ولا يمنع فشلُه فتح الرابط. ورابط الجلسة الخاص إن وُجد مقدَّم على رابط
 * ديسكورد المعسكر العام؛ وما دام الخادم يحجبه لا نرتدّ إلى العام، بل ننتظره.
 *
 * **معسكر مفعّل عليه Discord:** رابط Discord (أو غياب الرابط) لا يُفتح مباشرة —
 * قناة البث خاصة لا يراها إلا صاحب دور المعسكر، فالزرّ يمرّ بمسار البث الذي
 * يتحقق من الاشتراك ويمنح الدور قبل أن يعيد رابط القناة. رابط جلسة خارجي
 * آخر (Zoom مثلاً) يبقى كما هو.
 */
export function JoinButton(props: {
  session: BootcampSession
  live: boolean
  fallbackUrl: string | null
  discord?: DiscordLive
}) {
  // The mentor's per-session choice decides the one entry point students see.
  if (props.session.delivery === 'ETRA_LIVE') return <LiveRoomJoinButton session={props.session} live={props.live} />
  return <ExternalJoinButton {...props} />
}

/** Built-in ETRA classroom: no link to reveal or leak; the room enforces enrollment itself. */
function LiveRoomJoinButton({ session, live }: { session: BootcampSession; live: boolean }) {
  return (
    <Link
      className={`etra-btn etra-btn--sm etra-btn--primary${live ? ' roadmap-node__join--live' : ''}`}
      to={`/student/classroom/${session.id}`}
      onClick={() => track(AnalyticsEvent.SESSION_JOINED, { sessionId: session.id, live, delivery: 'ETRA_LIVE' })}
    >
      {live ? 'ادخل الفصل المباشر الآن' : 'ادخل الفصل المباشر'}
    </Link>
  )
}

function ExternalJoinButton({
  session,
  live,
  fallbackUrl,
  discord,
}: {
  session: BootcampSession
  live: boolean
  fallbackUrl: string | null
  discord?: DiscordLive
}) {
  if (!session.meetingUrl && session.hasMeetingLink) {
    return <span className="roadmap-node__pending" role="status">جارٍ فتح رابط الدخول…</span>
  }
  if (discord?.enabled && (!session.meetingUrl || isDiscordLink(session.meetingUrl))) {
    return (
      <button
        type="button"
        className={`etra-btn etra-btn--sm etra-btn--primary${live ? ' roadmap-node__join--live' : ''}`}
        disabled={!discord.available || discord.busy}
        aria-busy={discord.busy}
        onClick={() => {
          void backendPost(`/sessions/${session.id}/attendance`, {}).catch(() => undefined)
          track(AnalyticsEvent.SESSION_JOINED, { sessionId: session.id, live })
          void discord.enter()
        }}
      >
        {discord.busy ? 'جارٍ التجهيز…' : !discord.connected ? 'اربط Discord وادخل' : live ? 'ادخل البث الآن' : 'ادخل الجلسة'}
      </button>
    )
  }
  const url = safeExternalUrl(session.meetingUrl ?? fallbackUrl)
  if (!url) {
    return <span className="roadmap-node__pending" role="status">رابط الدخول يُنشر قبل الموعد.</span>
  }
  return (
    <a
      className={`etra-btn etra-btn--sm etra-btn--primary${live ? ' roadmap-node__join--live' : ''}`}
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      onClick={() => {
        void backendPost(`/sessions/${session.id}/attendance`, {}).catch(() => undefined)
        // يُرسل مع الضغطة لا بعد ردّ الخادم: تسجيل الحضور قد يُرفض خارج
        // نافذة الجلسة، ومحاولةُ الدخول المرفوضة حدثٌ نريد رؤيته بذاته.
        track(AnalyticsEvent.SESSION_JOINED, { sessionId: session.id, live })
      }}
    >
      {live ? 'ادخل البث الآن' : 'ادخل الجلسة'}
    </a>
  )
}
