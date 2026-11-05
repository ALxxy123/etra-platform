import { useEffect, useMemo, useState } from 'react'
import { LiveClassroomEntry } from '../components/LiveClassroomEntry/LiveClassroomEntry'
import { useSearchParams } from 'react-router-dom'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import {
  InputField,
  SelectField,
  TextAreaField,
} from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
  backendPut,
} from '../lib/backendClient'
import { safeExternalUrl } from '../lib/bootcampLearning'
import {
  formatDateTime,
  formatDay,
  formatTime,
  useLoadable,
  SESSION_STATUS_LABEL,
  type LiveSession,
  type ScheduleSlot,
} from '../lib/collaborationApi'
import { formatArNumber } from '../lib/formatAr'
import type { Bootcamp } from '../lib/bootcamps'
import './mentor-dashboard.css'
import './mentor-authoring.css'
import './collaboration.css'
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

const NO_SLOTS: ScheduleSlot[] = []
const NO_SESSIONS: LiveSession[] = []
const NO_BOOTCAMPS: Bootcamp[] = []

type Notice = { tone: 'ok' | 'error'; text: string } | null

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null
  return (
    <p
      className={notice.tone === 'error' ? 'mentor-notice mentor-notice--error' : 'mentor-notice'}
      role="status"
    >
      {notice.text}
    </p>
  )
}

/** `datetime-local` يعطي وقتاً محلياً بلا منطقة — نحوّله لـISO قبل الإرسال. */
function toIso(local: string): string {
  return new Date(local).toISOString()
}

function defaultSlotStart(): string {
  const date = new Date(Date.now() + 24 * 3_600_000)
  date.setMinutes(0, 0, 0)
  // الإزاحة تُطرح لأن toISOString يعطي UTC بينما الحقل يتوقع وقتاً محلياً
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function addHour(local: string): string {
  const date = new Date(new Date(local).getTime() + 3_600_000)
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

// ===========================================================================
// تقويم المرشد وجلساته
// ===========================================================================

export function MentorSessions() {
  const slots = useLoadable('/sessions/schedule', NO_SLOTS)
  const upcoming = useLoadable('/sessions/mine?scope=upcoming', NO_SESSIONS)
  /*
   * معسكرات المرشد — ليربط الجلسة بأحدها.
   *
   * كانت واجهة الإنشاء لا ترسل `courseId` إطلاقاً، فكل جلسة تُنشأ مستقلّة
   * ولا ترتبط بمعسكر أبداً. والنتيجة أن صفحة المعسكر عند الطالب تقول «لم
   * يُنشر جدول الجلسات بعد» **للأبد** مهما أنشأ المرشد من جلسات.
   */
  const bootcamps = useLoadable('/courses/bootcamps/mentor/list', NO_BOOTCAMPS)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)

  const [slotDraft, setSlotDraft] = useState(() => {
    const start = defaultSlotStart()
    return { title: 'استشارة فردية', startAt: start, endAt: addHour(start), meetingUrl: '' }
  })

  const [groupDraft, setGroupDraft] = useState(() => {
    const start = defaultSlotStart()
    return {
      title: '',
      description: '',
      startAt: start,
      endAt: addHour(start),
      capacity: 10,
      meetingUrl: '',
      /** فارغ = جلسة مستقلّة لا تخصّ معسكراً. */
      courseId: '',
    }
  })

  const openSlots = useMemo(
    () => slots.data.filter((slot) => !slot.session),
    [slots.data],
  )
  const bookedSlots = useMemo(
    () => slots.data.filter((slot) => slot.session),
    [slots.data],
  )

  async function run(action: () => Promise<unknown>, ok: string) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      slots.reload()
      upcoming.reload()
      setNotice({ tone: 'ok', text: ok })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر تنفيذ الإجراء') })
    } finally {
      setBusy(false)
    }
  }

  function addSlot() {
    if (slotDraft.title.trim().length < 2) {
      setNotice({ tone: 'error', text: 'عنوان الموعد يحتاج حرفين على الأقل' })
      return
    }
    void run(
      () =>
        backendPost('/sessions/schedule', {
          title: slotDraft.title.trim(),
          startAt: toIso(slotDraft.startAt),
          endAt: toIso(slotDraft.endAt),
          ...(slotDraft.meetingUrl.trim()
            ? { meetingUrl: slotDraft.meetingUrl.trim() }
            : {}),
        }),
      'أُضيف الموعد — يظهر الآن للطلاب في تقويم الحجز.',
    )
  }

  function createGroup() {
    if (groupDraft.title.trim().length < 2) {
      setNotice({ tone: 'error', text: 'عنوان الجلسة يحتاج حرفين على الأقل' })
      return
    }
    void run(
      () =>
        backendPost('/sessions', {
          title: groupDraft.title.trim(),
          kind: 'GROUP',
          capacity: groupDraft.capacity,
          startAt: toIso(groupDraft.startAt),
          endAt: toIso(groupDraft.endAt),
          ...(groupDraft.description.trim()
            ? { description: groupDraft.description.trim() }
            : {}),
          ...(groupDraft.meetingUrl.trim()
            ? { meetingUrl: groupDraft.meetingUrl.trim() }
            : {}),
          /*
           * الربط بالمعسكر يجعل الخادم يضيف المشتركين إلى الجلسة تلقائياً،
           * وتظهر في جدول كل واحد منهم.
           */
          ...(groupDraft.courseId ? { courseId: groupDraft.courseId } : {}),
        }),
      groupDraft.courseId
        ? 'أُنشئت الجلسة وأُضيفت لجدول مشتركي المعسكر.'
        : 'أُنشئت الورشة الجماعية.',
    )
  }

  return (
    <Container>
      <PageHeader
        title="الجلسات والتقويم"
        meta="افتح مواعيد يحجزها الطلاب، أو أنشئ ورشة جماعية."
      />

      <NoticeLine notice={notice} />

      <div className="mentor-grid mentor-grid--sessions">
        <Card className="mentor-card">
          <div className="mentor-card__head">
            <h3>مواعيد متاحة للحجز</h3>
          </div>

          <div className="collab-form-grid">
            <InputField
              label="عنوان الموعد"
              value={slotDraft.title}
              onChange={(e) => setSlotDraft({ ...slotDraft, title: e.target.value })}
            />
            <InputField
              label="رابط اللقاء (اختياري)"
              placeholder="https://meet..."
              value={slotDraft.meetingUrl}
              onChange={(e) => setSlotDraft({ ...slotDraft, meetingUrl: e.target.value })}
            />
            <InputField
              label="من"
              type="datetime-local"
              value={slotDraft.startAt}
              onChange={(e) =>
                setSlotDraft({
                  ...slotDraft,
                  startAt: e.target.value,
                  endAt: addHour(e.target.value),
                })
              }
            />
            <InputField
              label="إلى"
              type="datetime-local"
              value={slotDraft.endAt}
              onChange={(e) => setSlotDraft({ ...slotDraft, endAt: e.target.value })}
            />
          </div>
          <Button variant="secondary" onClick={addSlot} disabled={busy}>
            إضافة موعد
          </Button>

          <div className="collab-slot-admin">
            <h4>شاغرة ({formatArNumber(openSlots.length)})</h4>
            {openSlots.length ? (
              <ul>
                {openSlots.map((slot) => (
                  <li key={slot.id}>
                    <span>
                      {formatDay(slot.startAt)} · {formatTime(slot.startAt)}
                    </span>
                    <button
                      type="button"
                      className="is-danger"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => backendDelete(`/sessions/schedule/${slot.id}`),
                          'حُذف الموعد.',
                        )
                      }
                    >
                      حذف
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mentor-empty-line">
                {slots.loading ? 'جارٍ التحميل...' : slots.error || 'لا مواعيد شاغرة.'}
              </p>
            )}

            {bookedSlots.length ? (
              <>
                <h4>محجوزة ({formatArNumber(bookedSlots.length)})</h4>
                <ul>
                  {bookedSlots.map((slot) => (
                    <li key={slot.id}>
                      <span>
                        {formatDay(slot.startAt)} · {formatTime(slot.startAt)}
                      </span>
                      <Badge tone="success">محجوز</Badge>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </div>
        </Card>

        <Card className="mentor-card">
          <div className="mentor-card__head">
            <h3>ورشة جماعية جديدة</h3>
          </div>
          <div className="collab-form-grid">
            <InputField
              label="العنوان"
              value={groupDraft.title}
              placeholder="ورشة أساسيات الشبكات"
              onChange={(e) => setGroupDraft({ ...groupDraft, title: e.target.value })}
            />
            <InputField
              label="عدد المقاعد"
              type="number"
              min={2}
              max={200}
              value={groupDraft.capacity}
              onChange={(e) =>
                setGroupDraft({
                  ...groupDraft,
                  capacity: Math.max(2, Number(e.target.value) || 2),
                })
              }
            />
            <InputField
              label="من"
              type="datetime-local"
              value={groupDraft.startAt}
              onChange={(e) =>
                setGroupDraft({
                  ...groupDraft,
                  startAt: e.target.value,
                  endAt: addHour(e.target.value),
                })
              }
            />
            <InputField
              label="إلى"
              type="datetime-local"
              value={groupDraft.endAt}
              onChange={(e) => setGroupDraft({ ...groupDraft, endAt: e.target.value })}
            />
          </div>
          <TextAreaField
            label="الوصف"
            id="group-desc"
            rows={3}
            value={groupDraft.description}
            onChange={(e) => setGroupDraft({ ...groupDraft, description: e.target.value })}
          />
          <InputField
            label="رابط اللقاء (اختياري)"
            placeholder="https://meet..."
            value={groupDraft.meetingUrl}
            onChange={(e) => setGroupDraft({ ...groupDraft, meetingUrl: e.target.value })}
          />
          {/*
            بلا هذا الحقل تبقى كل جلسة مستقلّة، وجدول المعسكر عند مشتريه فارغاً
            أبداً. ولا يُعرض حين لا معسكر للمرشد أصلاً — خيار بلا محتوى.
          */}
          {bootcamps.data.length ? (
            <SelectField
              label="اربطها بمعسكر (اختياري)"
              value={groupDraft.courseId}
              onChange={(e) =>
                setGroupDraft({ ...groupDraft, courseId: e.target.value })
              }
              hint="عند الربط تُضاف الجلسة لجدول كل مشترك في المعسكر."
            >
              <option value="">جلسة مستقلّة</option>
              {bootcamps.data.map((bootcamp) => (
                <option key={bootcamp.course.id} value={bootcamp.course.id}>
                  {bootcamp.course.title}
                </option>
              ))}
            </SelectField>
          ) : null}
          <Button variant="primary" onClick={createGroup} disabled={busy}>
            إنشاء الورشة
          </Button>
          {bootcamps.data.length ? (
            <p className="mentor-empty-line" style={{ marginTop: 12 }}>
              لجدولة معسكر كامل بأيامه وساعاته دفعة واحدة، استعمل{' '}
              <Button to="/mentor/bootcamps" variant="ghost" size="sm">
                جداول معسكراتي
              </Button>
            </p>
          ) : null}
        </Card>
      </div>

      <Card className="mentor-card">
        <div className="mentor-card__head">
          <h3>جلساتي القادمة</h3>
        </div>
        {upcoming.data.length ? (
          <ul className="collab-mentor-sessions">
            {upcoming.data.map((session) => (
              <li key={session.id}>
                <div>
                  <strong>{session.title}</strong>
                  <small>
                    {formatDateTime(session.startAt)} ·{' '}
                    {session.kind === 'GROUP' ? 'جماعية' : 'فردية'} ·{' '}
                    {formatArNumber(session.participants.length)} مشارك
                  </small>
                </div>
                <div className="mentor-authoring-module__tools">
                  <Badge tone="success">{SESSION_STATUS_LABEL[session.status]}</Badge>
                  {session.course && session.delivery === 'ETRA_LIVE' ? <LiveClassroomEntry sessionId={session.id} role="mentor" /> : null}
                  <Button
                    to={`/mentor/session-notes?sessionId=${session.id}`}
                    size="sm"
                    variant="secondary"
                  >
                    ملاحظات
                  </Button>
                  <button
                    type="button"
                    className="is-danger"
                    disabled={busy}
                    onClick={async () => {
                      if (!(await confirmDialog('إلغاء هذه الجلسة وإشعار المشاركين؟'))) return
                      void run(
                        () => backendDelete(`/sessions/${session.id}`),
                        'أُلغيت الجلسة وأُشعِر المشاركون.',
                      )
                    }}
                  >
                    إلغاء
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mentor-empty-line">
            {upcoming.loading ? 'جارٍ التحميل...' : upcoming.error || 'لا جلسات قادمة.'}
          </p>
        )}
      </Card>
    </Container>
  )
}

// ===========================================================================
// ملاحظات الجلسة
// ===========================================================================

export function MentorSessionNotes() {
  const sessions = useLoadable('/sessions/mine?scope=all', NO_SESSIONS)
  const [sessionId, setSessionId] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [summary, setSummary] = useState('')
  const [recordingUrl, setRecordingUrl] = useState('')
  const [itemText, setItemText] = useState('')
  const [attendance, setAttendance] = useState<Record<string, boolean>>({})

  /*
   * معرّف الجلسة يأتي من الرابط عند القدوم من صفحة الجلسات.
   *
   * كان يُقرأ بـ`useMemo` باعتماديات فارغة من `window.location`، وتغيّر معامل
   * الاستعلام وحده لا يُعيد تركيب المكوّن في React Router — فيبقى المرشد على
   * ملاحظات أول جلسة فتحها مهما ضغط على غيرها. و`useSearchParams` يُعيد
   * التصيير عند كل تغيّر.
   *
   * والاختيار اليدوي يُلغى حين يتغيّر معامل الرابط، وإلا حجب اختيارٌ سابق كلَّ
   * رابط لاحق — وهو الوجه الثاني للعطل نفسه.
   */
  const [searchParams] = useSearchParams()
  const fromUrl = searchParams.get('sessionId') ?? ''

  useEffect(() => {
    setSessionId('')
  }, [fromUrl])

  const activeId = sessionId || fromUrl || sessions.data[0]?.id || ''
  const detail = useLoadable<LiveSession | null>(
    activeId ? `/sessions/${activeId}` : null,
    null,
  )
  const session = detail.data

  async function run(action: () => Promise<unknown>, ok: string) {
    setBusy(true)
    setNotice(null)
    try {
      await action()
      detail.reload()
      setNotice({ tone: 'ok', text: ok })
    } catch (error) {
      setNotice({ tone: 'error', text: backendErrorMessage(error, 'تعذّر تنفيذ الإجراء') })
    } finally {
      setBusy(false)
    }
  }

  function addItem() {
    if (!activeId || itemText.trim().length < 1) return
    void run(async () => {
      await backendPost(`/sessions/${activeId}/action-items`, { text: itemText.trim() })
      setItemText('')
    }, 'أُضيفت المهمة.')
  }

  /*
   * نشر رابط التسجيل.
   *
   * كان يُرسَل إلى `PATCH /sessions/:id`، ومخطّط التعديل لا يعرف
   * `recordingUrl` فيحذفه بصمت (والرسالة تقول «حُفظ»)، والتعديل يرفض الجلسة
   * المنتهية — وهي الحالة الوحيدة التي يتوفّر فيها تسجيل. فلم يصل تسجيل واحد
   * لمن فاتته جلسة. للنشر الآن مسار خاصّ يقبل المنتهية ويُشعر المشاركين.
   */
  function saveRecording() {
    if (!activeId) return
    const url = recordingUrl.trim()
    if (!url) {
      setNotice({ tone: 'error', text: 'ضع رابط التسجيل أولاً' })
      return
    }
    if (!safeExternalUrl(url)) {
      setNotice({ tone: 'error', text: 'رابط التسجيل يجب أن يبدأ بـ https://' })
      return
    }
    void run(async () => {
      await backendPut(`/sessions/${activeId}/recording`, { recordingUrl: url })
      setRecordingUrl('')
    }, 'نُشر التسجيل — يظهر الآن لمشتركي المعسكر ووصلهم إشعار به.')
  }

  function complete() {
    if (!activeId) return
    const marks = session
      ? Object.fromEntries(
          session.participants.map((p) => [p.studentId, attendance[p.studentId] ?? p.attended]),
        )
      : {}
    void run(
      () =>
        backendPost(`/sessions/${activeId}/complete`, {
          ...(summary.trim() ? { summary: summary.trim() } : {}),
          // رابط كتبه المرشد ولم يضغط «نشر» لا يضيع عند الإنهاء.
          ...(safeExternalUrl(recordingUrl.trim())
            ? { recordingUrl: recordingUrl.trim() }
            : {}),
          attendance: marks,
        }),
      'أُنهيت الجلسة وأُرسل الملخّص للمشاركين.',
    )
  }

  return (
    <Container>
      <PageHeader
        title="ملاحظات الجلسة"
        meta="سجّل الحضور والمهام، وأنهِ الجلسة بملخّص يصل المشاركين."
      />

      <Card className="mentor-card mentor-authoring-bar">
        <label className="collab-field">
          الجلسة
          <select value={activeId} onChange={(e) => setSessionId(e.target.value)}>
            {sessions.data.length ? (
              sessions.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} — {formatDateTime(s.startAt)}
                </option>
              ))
            ) : (
              <option value="">لا توجد جلسات</option>
            )}
          </select>
        </label>
      </Card>

      <NoticeLine notice={notice} />

      {!session ? (
        <Card className="mentor-card">
          <p className="mentor-empty-line">
            {detail.loading ? 'جارٍ التحميل...' : detail.error || 'اختر جلسة من القائمة.'}
          </p>
        </Card>
      ) : (
        <div className="mentor-grid mentor-grid--notes">
          <Card className="mentor-card">
            <div className="mentor-card__head">
              <h3>بيانات الجلسة</h3>
              <Badge tone={session.status === 'COMPLETED' ? 'gray' : 'success'}>
                {SESSION_STATUS_LABEL[session.status]}
              </Badge>
            </div>
            <p className="collab-muted">
              {formatDateTime(session.startAt)} · {session.kind === 'GROUP' ? 'جماعية' : 'فردية'}
            </p>

            <h4 className="collab-subhead">الحضور</h4>
            {session.participants.length ? (
              <ul className="collab-attendance">
                {session.participants.map((participant) => (
                  <li key={participant.id}>
                    <label>
                      <input
                        type="checkbox"
                        checked={attendance[participant.studentId] ?? participant.attended}
                        onChange={(e) =>
                          setAttendance({
                            ...attendance,
                            [participant.studentId]: e.target.checked,
                          })
                        }
                      />
                      {participant.student.fullName}
                    </label>
                    {participant.goals ? (
                      <small className="collab-muted">هدفه: {participant.goals}</small>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mentor-empty-line">لا مشاركين في هذه الجلسة.</p>
            )}

            <h4 className="collab-subhead">المهام والأهداف</h4>
            {session.actionItems.length ? (
              <ul className="collab-checklist">
                {session.actionItems.map((item) => (
                  <li key={item.id} className={item.done ? 'is-done' : ''}>
                    <input
                      type="checkbox"
                      checked={item.done}
                      disabled={busy}
                      onChange={(e) =>
                        void run(
                          () =>
                            backendPatch(`/sessions/action-items/${item.id}`, {
                              done: e.target.checked,
                            }),
                          'حُدّثت المهمة.',
                        )
                      }
                    />
                    {item.text}
                    <button
                      type="button"
                      className="is-danger"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => backendDelete(`/sessions/action-items/${item.id}`),
                          'حُذفت المهمة.',
                        )
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mentor-empty-line">لا مهام بعد.</p>
            )}

            <div className="mentor-authoring-add">
              <InputField
                label="مهمة جديدة"
                value={itemText}
                onChange={(e) => setItemText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addItem()
                }}
              />
              <Button variant="secondary" onClick={addItem} disabled={busy}>
                إضافة
              </Button>
            </div>
          </Card>

          <Card className="mentor-card">
            <div className="mentor-card__head">
              <h3>ملخّص الجلسة</h3>
            </div>
            {session.summary ? (
              <p className="collab-summary">{session.summary}</p>
            ) : null}
            <TextAreaField
              label="اكتب الملخّص الذي سيصل المشاركين"
              id="session-summary"
              rows={8}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="ما تمّت مناقشته، والخطوات التالية..."
            />
            <Button
              variant="danger"
              onClick={complete}
              disabled={busy || session.status !== 'SCHEDULED'}
              style={{ marginTop: 14 }}
            >
              {session.status === 'SCHEDULED'
                ? 'إنهاء الجلسة وإرسال الملخّص'
                : 'الجلسة منتهية'}
            </Button>
          </Card>

          <Card className="mentor-card">
            <div className="mentor-card__head">
              <h3>تسجيل الجلسة</h3>
            </div>
            {session.recordingUrl ? (
              <p className="collab-summary">
                التسجيل منشور:{' '}
                <a
                  href={session.recordingUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  افتحه
                </a>
              </p>
            ) : null}
            <InputField
              label="رابط التسجيل"
              id="session-recording"
              placeholder="https://..."
              value={recordingUrl}
              onChange={(e) => setRecordingUrl(e.target.value)}
              hint="يظهر لمشتركي المعسكر فور حفظه، ويبقى متاحاً بعد انتهائه."
            />
            <Button
              variant="primary"
              onClick={saveRecording}
              disabled={busy}
              style={{ marginTop: 14 }}
            >
              {session.recordingUrl ? 'تحديث الرابط' : 'نشر التسجيل'}
            </Button>
          </Card>
        </div>
      )}
    </Container>
  )
}
