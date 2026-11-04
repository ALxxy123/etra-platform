import { useMemo, useState } from 'react'
import { LiveClassroomEntry } from '../components/LiveClassroomEntry/LiveClassroomEntry'
import { CalendarRange, Link2, Trash2 } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { InputField, SelectField } from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import {
  MAX_BATCH,
  WEEKDAYS,
  findOverlaps,
  generateSessions,
  riyadhIso,
  riyadhParts,
  riyadhToday,
  type DraftSession,
  type ScheduleDraft,
} from '../lib/bootcampScheduleBuilder'
import { isRecordedBootcamp, type Bootcamp } from '../lib/bootcamps'
import { safeExternalUrl } from '../lib/bootcampLearning'
import type { LiveSession } from '../lib/collaborationApi'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './mentor-bootcamp-schedule.css'

/**
 * «جداول معسكراتي» — المرشد يرسم جدول معسكر البث كاملاً.
 *
 * كان يُنشئ جلسة المعسكر واحدة واحدة من نموذج «ورشة جماعية» عامّ، ولا شاشة
 * تعرض جدول المعسكر ولا تعدّل موعداً أو رابطاً. هنا: أيام الأسبوع وساعة البدء
 * والمدة وعدد الجلسات ⇒ معاينة يعدّلها ⇒ نشر دفعة واحدة، ويراها المشتركون
 * خريطةً تُفتح في وقتها. الأوقات كلها بتوقيت الرياض.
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
const when = (iso: string) => WHEN.format(new Date(iso))

const DURATIONS = [
  { value: 60, label: 'ساعة' },
  { value: 90, label: 'ساعة ونصف' },
  { value: 120, label: 'ساعتان' },
  { value: 180, label: '٣ ساعات' },
]

type Notice = { tone: 'ok' | 'error'; text: string } | null

const NO_BOOTCAMPS: Bootcamp[] = []

export function MentorBootcampSchedule() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: '/courses/bootcamps/mentor/list',
    initial: NO_BOOTCAMPS,
    isEmpty: (rows) => rows.filter((row) => !isRecordedBootcamp(row)).length === 0,
    errorMessage: 'تعذّر تحميل معسكراتك.',
  })
  const [selectedId, setSelectedId] = useState('')

  return (
    <Container>
      <PageHeader
        title="جداول معسكراتي"
        meta="حدّد أيام المعسكر وساعاته واسم كل جلسة ورابطها — ويراها المشتركون خريطةً تُفتح في وقتها."
      />
      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        emptyTitle="لا توجد معسكرات بث مسندة إليك"
        emptyDescription="المعسكرات المسجّلة لا جدول جلسات لها — محتواها دروس جاهزة."
      >
        {(rows) => {
          const live = rows.filter((row) => !isRecordedBootcamp(row))
          const current = live.find((row) => row.course.id === selectedId) ?? live[0]
          if (!current) return null
          return (
            <>
              <SelectField
                id="schedule-course"
                label="المعسكر"
                value={current.course.id}
                onChange={(event) => setSelectedId(event.target.value)}
              >
                {live.map((row) => (
                  <option key={row.course.id} value={row.course.id}>
                    {row.course.title}
                  </option>
                ))}
              </SelectField>
              <CourseSchedule key={current.course.id} bootcamp={current} />
            </>
          )
        }}
      </DashboardResourceState>
    </Container>
  )
}

function CourseSchedule({ bootcamp }: { bootcamp: Bootcamp }) {
  const courseId = bootcamp.course.id
  const schedule = useBackendResource<LiveSession[]>({
    path: `/sessions/course/${courseId}`,
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل جدول المعسكر.',
  })
  const [notice, setNotice] = useState<Notice>(null)
  const existing = schedule.data.filter((session) => session.status !== 'CANCELLED')

  return (
    <div className="bcs">
      {notice ? (
        <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`bcs__notice bcs__notice--${notice.tone}`}>
          {notice.text}
        </p>
      ) : null}
      <ScheduleBuilder
        bootcamp={bootcamp}
        existing={existing}
        onPublished={(count) => {
          setNotice({
            tone: 'ok',
            text: `نُشرت ${formatArNumber(count)} ${count === 1 ? 'جلسة' : 'جلسات'} وأُشعر المشتركون — تظهر لهم الآن في خريطة المعسكر.`,
          })
          schedule.retry()
        }}
      />
      <section className="bcs__panel" aria-labelledby="bcs-current">
        <header className="bcs__panel-head">
          <h2 id="bcs-current">الجدول المنشور</h2>
          <span>{formatArNumber(existing.length)} جلسة قائمة</span>
        </header>
        <DashboardResourceState
          state={schedule}
          onRetry={schedule.retry}
          emptyTitle="لم تُنشر جلسات لهذا المعسكر بعد"
          emptyDescription="ابدأ من «منشئ الجدول» أعلاه — يرى المشتركون الجدول فور نشره."
        >
          {(rows) => (
            <ol className="bcs__timeline">
              {rows.map((session) => (
                <PublishedSession
                  key={session.id}
                  session={session}
                  fallbackUrl={bootcamp.discordUrl}
                  onChanged={(text) => {
                    setNotice({ tone: 'ok', text })
                    schedule.retry()
                  }}
                  onError={(text) => setNotice({ tone: 'error', text })}
                />
              ))}
            </ol>
          )}
        </DashboardResourceState>
      </section>
    </div>
  )
}

function ScheduleBuilder({
  bootcamp,
  existing,
  onPublished,
}: {
  bootcamp: Bootcamp
  existing: LiveSession[]
  onPublished: (count: number) => void
}) {
  const [draft, setDraft] = useState<ScheduleDraft>(() => ({
    startDate: bootcamp.course.startsAt ? riyadhParts(bootcamp.course.startsAt).date : riyadhToday(),
    weekdays: [0, 2, 4],
    time: '20:00',
    durationMinutes: 120,
    count: 6,
    titlePattern: 'الجلسة {n}',
    meetingUrl: bootcamp.discordUrl ?? '',
  }))
  const [edits, setEdits] = useState<Record<string, Partial<DraftSession> & { removed?: boolean }>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const generated = useMemo(() => generateSessions(draft), [draft])
  const rows = generated
    .map((row) => ({ ...row, ...edits[row.key] }))
    .filter((row) => !row.removed)
  const clashes = findOverlaps(rows, existing)
  const past = rows.filter((row) => new Date(row.startAt).getTime() <= Date.now())
  const badLink = rows.filter((row) => row.meetingUrl && !safeExternalUrl(row.meetingUrl))
  const blocked = !rows.length || clashes.size > 0 || past.length > 0 || badLink.length > 0

  const set = <K extends keyof ScheduleDraft>(key: K, value: ScheduleDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))
  const edit = (key: string, patch: Partial<DraftSession> & { removed?: boolean }) =>
    setEdits((current) => ({ ...current, [key]: { ...current[key], ...patch } }))

  async function publish() {
    if (blocked || busy) return
    setBusy(true)
    setError('')
    try {
      await backendPost(`/sessions/course/${bootcamp.course.id}/batch`, {
        sessions: rows.map((row) => ({
          title: row.title.trim(),
          startAt: row.startAt,
          endAt: row.endAt,
          ...(row.meetingUrl.trim() ? { meetingUrl: row.meetingUrl.trim() } : {}),
        })),
      })
      setEdits({})
      onPublished(rows.length)
    } catch (cause) {
      setError(backendErrorMessage(cause, 'تعذّر نشر الجدول.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="bcs__panel bcs__builder" aria-labelledby="bcs-builder">
      <header className="bcs__panel-head">
        <div>
          <h2 id="bcs-builder">
            <CalendarRange size={20} aria-hidden="true" /> منشئ الجدول
          </h2>
          <p>اختر أيام المعسكر وساعته، وعدّل ما تشاء في المعاينة قبل النشر. الأوقات بتوقيت الرياض.</p>
        </div>
      </header>

      <fieldset className="bcs__days">
        <legend>أيام الجلسات</legend>
        <div className="bcs__chips">
          {WEEKDAYS.map((day) => {
            const on = draft.weekdays.includes(day.value)
            return (
              <button
                key={day.value}
                type="button"
                className={`bcs__chip${on ? ' is-on' : ''}`}
                aria-pressed={on}
                onClick={() =>
                  set(
                    'weekdays',
                    on ? draft.weekdays.filter((value) => value !== day.value) : [...draft.weekdays, day.value],
                  )
                }
              >
                {day.label}
              </button>
            )
          })}
        </div>
      </fieldset>

      <div className="bcs__grid">
        <InputField id="bcs-start" label="تاريخ أول جلسة" type="date" value={draft.startDate} onChange={(e) => set('startDate', e.target.value)} />
        <InputField id="bcs-time" label="ساعة البدء (الرياض)" type="time" step={60} value={draft.time} onChange={(e) => set('time', e.target.value)} />
        <SelectField id="bcs-duration" label="مدة الجلسة" value={draft.durationMinutes} onChange={(e) => set('durationMinutes', Number(e.target.value))}>
          {DURATIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </SelectField>
        <InputField
          id="bcs-count"
          label="عدد الجلسات"
          type="number"
          min={1}
          max={MAX_BATCH}
          value={draft.count}
          onChange={(e) => set('count', Math.min(MAX_BATCH, Math.max(1, Number(e.target.value) || 1)))}
        />
        <InputField
          id="bcs-title"
          label="اسم الجلسة"
          value={draft.titlePattern}
          onChange={(e) => set('titlePattern', e.target.value)}
          hint="{n} يُستبدل برقم الجلسة، ويمكنك تعديل كل اسم في المعاينة."
        />
        <InputField
          id="bcs-link"
          label="رابط ديسكورد أو البث"
          dir="ltr"
          inputMode="url"
          placeholder="https://discord.gg/..."
          value={draft.meetingUrl}
          onChange={(e) => set('meetingUrl', e.target.value)}
          hint="يُفتح للمشترك قبل الجلسة بربع ساعة فقط، ولا يراه قبل ذلك."
        />
      </div>

      <div className="bcs__preview">
        <h3>معاينة الجدول ({formatArNumber(rows.length)})</h3>
        {rows.length ? (
          <ol>
            {rows.map((row, index) => (
              <li key={row.key} className={clashes.has(index) ? 'is-clash' : undefined}>
                <span className="bcs__preview-no">{formatArNumber(index + 1)}</span>
                <div className="bcs__preview-fields">
                  <InputField
                    id={`bcs-row-title-${row.key}`}
                    label="الاسم"
                    value={row.title}
                    onChange={(e) => edit(row.key, { title: e.target.value })}
                  />
                  <InputField
                    id={`bcs-row-link-${row.key}`}
                    label="الرابط"
                    dir="ltr"
                    inputMode="url"
                    value={row.meetingUrl}
                    onChange={(e) => edit(row.key, { meetingUrl: e.target.value })}
                  />
                  <p className="bcs__preview-when">
                    {when(row.startAt)}
                    {clashes.has(index) ? <Badge tone="warning">تتداخل مع جلسة أخرى</Badge> : null}
                  </p>
                </div>
                <button
                  type="button"
                  className="bcs__icon-btn"
                  aria-label={`احذف ${row.title} من المعاينة`}
                  onClick={() => edit(row.key, { removed: true })}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        ) : (
          <p className="bcs__muted">اختر يوماً واحداً على الأقل وعدداً من الجلسات لتظهر المعاينة.</p>
        )}
      </div>

      {past.length ? <p role="alert" className="bcs__warn">بعض المواعيد مضت — اختر تاريخ بداية قادماً.</p> : null}
      {clashes.size ? <p role="alert" className="bcs__warn">عدّل موعد الجلسات المظلّلة — تتداخل مع جلسة أخرى.</p> : null}
      {badLink.length ? <p role="alert" className="bcs__warn">الرابط يجب أن يبدأ بـ https://</p> : null}
      {error ? <p role="alert" className="bcs__notice bcs__notice--error">{error}</p> : null}

      <div className="bcs__actions">
        <Button variant="primary" onClick={() => void publish()} disabled={blocked || busy}>
          {busy ? 'جارٍ النشر…' : `نشر الجدول (${formatArNumber(rows.length)})`}
        </Button>
        {Object.keys(edits).length ? (
          <Button variant="ghost" onClick={() => setEdits({})} disabled={busy}>
            تراجع عن تعديلات المعاينة
          </Button>
        ) : null}
      </div>
    </section>
  )
}

function PublishedSession({
  session,
  fallbackUrl,
  onChanged,
  onError,
}: {
  session: LiveSession
  fallbackUrl: string | null
  onChanged: (text: string) => void
  onError: (text: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const start = riyadhParts(session.startAt)
  const minutes = Math.max(30, Math.round((new Date(session.endAt).getTime() - new Date(session.startAt).getTime()) / 60_000))
  const [form, setForm] = useState({
    title: session.title,
    date: start.date,
    time: start.time,
    duration: minutes,
    meetingUrl: session.meetingUrl ?? '',
  })
  const ended = new Date(session.endAt).getTime() < Date.now()
  const cancelled = session.status === 'CANCELLED'
  const editable = session.status === 'SCHEDULED' && !ended

  async function save() {
    if (form.title.trim().length < 2) return onError('اسم الجلسة يحتاج حرفين على الأقل.')
    if (form.meetingUrl.trim() && !safeExternalUrl(form.meetingUrl.trim())) return onError('الرابط يجب أن يبدأ بـ https://')
    const startAt = riyadhIso(form.date, form.time)
    setBusy(true)
    try {
      await backendPatch(`/sessions/${session.id}`, {
        title: form.title.trim(),
        startAt,
        endAt: new Date(new Date(startAt).getTime() + form.duration * 60_000).toISOString(),
        ...(form.meetingUrl.trim() ? { meetingUrl: form.meetingUrl.trim() } : {}),
      })
      setEditing(false)
      onChanged(`حُفظت «${form.title.trim()}» وأُشعر المشتركون بالتغيير.`)
    } catch (cause) {
      onError(backendErrorMessage(cause, 'تعذّر حفظ الجلسة.'))
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    if (!window.confirm(`إلغاء «${session.title}» وإشعار المشتركين؟`)) return
    setBusy(true)
    try {
      await backendDelete(`/sessions/${session.id}`)
      onChanged(`أُلغيت «${session.title}» وأُشعر المشتركون.`)
    } catch (cause) {
      onError(backendErrorMessage(cause, 'تعذّر إلغاء الجلسة.'))
    } finally {
      setBusy(false)
    }
  }

  const link = session.meetingUrl ?? fallbackUrl
  return (
    <li className={`bcs__session${cancelled ? ' is-cancelled' : ended ? ' is-ended' : ''}`}>
      <div className="bcs__session-main">
        <div className="bcs__session-top">
          <strong>{session.title}</strong>
          <Badge tone={cancelled ? 'gray' : ended ? 'gray' : 'brand'}>
            {cancelled ? 'ملغاة' : ended ? 'انتهت' : 'قادمة'}
          </Badge>
          {ended && !cancelled ? (
            <Badge tone={session.recordingUrl ? 'success' : 'warning'}>
              {session.recordingUrl ? 'التسجيل منشور' : 'بلا تسجيل بعد'}
            </Badge>
          ) : null}
        </div>
        <p className="bcs__muted">
          {when(session.startAt)} · {formatArNumber(session.participants.length)} مشترك
        </p>
        <p className="bcs__muted bcs__session-link">
          <Link2 size={14} aria-hidden="true" />
          {session.meetingUrl ? 'رابط خاص بالجلسة' : link ? 'رابط ديسكورد المعسكر' : 'بلا رابط — أضفه قبل الموعد'}
        </p>
      </div>
      <div className="bcs__session-actions">
        {!cancelled && !ended ? <LiveClassroomEntry sessionId={session.id} role="mentor" /> : null}
        {editable ? (
          <Button size="sm" variant="secondary" onClick={() => setEditing((open) => !open)} disabled={busy}>
            {editing ? 'إغلاق' : 'تعديل'}
          </Button>
        ) : null}
        {!cancelled ? (
          <Button size="sm" variant="ghost" to={`/mentor/session-notes?sessionId=${session.id}`}>
            {ended ? 'الملاحظات والتسجيل' : 'ملاحظات الجلسة'}
          </Button>
        ) : null}
        {editable ? (
          <Button size="sm" variant="ghost" onClick={() => void cancel()} disabled={busy}>
            إلغاء الجلسة
          </Button>
        ) : null}
      </div>
      {editing ? (
        <div className="bcs__edit">
          <InputField id={`e-title-${session.id}`} label="الاسم" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          <InputField id={`e-date-${session.id}`} label="التاريخ" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          <InputField id={`e-time-${session.id}`} label="الساعة (الرياض)" type="time" step={60} value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
          <SelectField id={`e-dur-${session.id}`} label="المدة" value={form.duration} onChange={(e) => setForm({ ...form, duration: Number(e.target.value) })}>
            {DURATIONS.some((option) => option.value === form.duration) ? null : (
              <option value={form.duration}>{formatArNumber(form.duration)} دقيقة</option>
            )}
            {DURATIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </SelectField>
          <InputField
            id={`e-link-${session.id}`}
            label="الرابط"
            dir="ltr"
            inputMode="url"
            value={form.meetingUrl}
            onChange={(e) => setForm({ ...form, meetingUrl: e.target.value })}
          />
          <div className="bcs__actions">
            <Button size="sm" variant="primary" onClick={() => void save()} disabled={busy}>
              {busy ? 'جارٍ الحفظ…' : 'حفظ التعديل'}
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  )
}
