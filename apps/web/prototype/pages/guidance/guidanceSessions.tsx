import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  GUIDANCE_SESSION_PURPOSE_LABELS,
  GUIDANCE_SESSION_STATUSES,
  GUIDANCE_SESSION_STATUS_LABELS,
  type GuidanceSessionStatus,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { Modal } from '../../components/Modal/Modal'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendErrorMessage, backendGet, backendPost } from '../../lib/backendClient'
import type { BriefView } from '../../lib/guidanceAssessment'
import { groupSlotsByDay, parseSlotTimes, riyadhDayLabel, riyadhTimeLabel } from '../../lib/guidanceIntro'
import {
  blockedText,
  cancellationText,
  creditNote,
  freeCancellation,
  outcomeOpen,
  type AdminSession,
  type MentorSlotsView,
  type SessionDetailView,
  type StudentSessionsView,
} from '../../lib/guidanceSessions'
import { useBackendResource } from '../../lib/useBackendResource'
import { BriefSummary } from './BriefSummary'
import { useGuidanceConfirmation, useGuidanceNavigationGuard } from './GuidanceConfirmation'
import './admin-guidance.css'
import { confirmDialog, promptDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * جلسات الباقة (§30–§31): الطالب يحجز من رصيد باقته مع مرشده المعيَّن، والمرشد
 * يفتح مواعيده ويسجّل النتيجة بعد الموعد، والأدمن يتابع ويسجّل غياب المرشد.
 * الأوقات بتوقيت الرياض صراحةً، والقرار في الرصيد للخادم وحده.
 */

const TONE: Record<GuidanceSessionStatus, 'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'> = {
  BOOKED: 'brand',
  COMPLETED: 'success',
  CANCELLED: 'gray',
  LATE_CANCELLED: 'warning',
  CANCELLED_BY_STAFF: 'gray',
  STUDENT_NO_SHOW: 'error',
  MENTOR_NO_SHOW: 'warning',
}

const when = (iso: string) => `${riyadhDayLabel(iso)}، ${riyadhTimeLabel(iso)}`
const ar = (n: number) => n.toLocaleString('ar-SA')

// ─────────────────────────────── الطالب ───────────────────────────────

export function StudentGuidanceSessionsPage() {
  const { enrollmentId = '' } = useParams()
  const view = useBackendResource<StudentSessionsView | null>({
    path: `/guidance/enrollments/${encodeURIComponent(enrollmentId)}/sessions`,
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل جلساتك.',
  })
  const [picked, setPicked] = useState('')
  const [agenda, setAgenda] = useState('')
  const [moving, setMoving] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function act(run: () => Promise<string>) {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      setNotice(await run())
      setPicked('')
      setMoving(false)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنفيذ الطلب.'))
    } finally {
      setBusy(false)
      view.retry()
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="جلساتي مع المرشد"
          subtitle={view.data ? `${view.data.trackTitle} — جلسات من رصيد باقتك، تُحجز بتوقيت الرياض.` : 'جلسات من رصيد باقتك.'}
          actions={
            <div className="guidance-admin__actions">
              <Button variant="secondary" to={`/student/guidance/${encodeURIComponent(enrollmentId)}/plan`}>خطتي</Button>
              <Button variant="ghost" to="/student/guidance">إرشادي</Button>
            </div>
          }
        />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
        <DashboardResourceState state={view} emptyTitle="الاشتراك غير موجود" emptyDescription="عُد إلى «إرشادي»." onRetry={view.retry}>
          {(v) => {
            if (!v) return null
            const open = v.sessions.find((s) => s.status === 'BOOKED')
            const past = v.sessions.filter((s) => s.status !== 'BOOKED')
            const blocked = blockedText(v.blocked)
            return (
              <>
                <Card className="guidance-editor__section">
                  <div className="guidance-admin__grid" aria-label="رصيد الجلسات">
                    <div className="guidance-editor__row guidance-balance">
                      <span>الجلسات المتاحة</span>
                      <strong>
                        {ar(v.balance?.available ?? 0)} من {ar(v.balance?.granted ?? 0)}
                      </strong>
                    </div>
                    <div className="guidance-editor__row guidance-balance">
                      <span>مرشدك</span>
                      <strong>{v.mentor?.firstName ?? '—'}</strong>
                    </div>
                    <div className="guidance-editor__row guidance-balance">
                      <span>مدة الجلسة</span>
                      <strong>حتى {ar(v.minutesLimit)} دقيقة</strong>
                    </div>
                  </div>
                  {blocked && v.blocked !== 'OPEN_BOOKING' ? <p className="guidance-admin__muted" role="status">{blocked}</p> : null}
                </Card>

                {open ? (
                  <Card className="guidance-editor__section">
                    <div className="guidance-editor__section-head">
                      <h2>{GUIDANCE_SESSION_PURPOSE_LABELS[open.purpose]} المحجوزة</h2>
                      <Badge tone="brand">{GUIDANCE_SESSION_STATUS_LABELS.BOOKED}</Badge>
                    </div>
                    <p>
                      <strong>{when(open.startAt)}</strong> بتوقيت الرياض
                    </p>
                    {open.meetingUrl ? (
                      <p>
                        رابط الاجتماع:{' '}
                        <a href={open.meetingUrl} target="_blank" rel="noreferrer noopener" dir="ltr">{open.meetingUrl}</a>
                      </p>
                    ) : null}
                    <p className="guidance-admin__muted">ما تريد مناقشته: {open.agenda}</p>
                    <p className="guidance-admin__muted">{cancellationText(open.startAt, v.cancelHours)}</p>
                    <div className="guidance-admin__actions">
                      {freeCancellation(open.startAt, v.cancelHours) && v.slots.length > 0 ? (
                        <Button size="sm" variant="secondary" disabled={busy} onClick={() => setMoving((m) => !m)}>
                          {moving ? 'تراجع' : 'نقل لموعد آخر'}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={async () => {
                          const late = !freeCancellation(open.startAt, v.cancelHours)
                          if (!(await confirmDialog(late ? 'الإلغاء الآن يُحتسب من رصيدك. متابعة؟' : 'إلغاء الجلسة؟ يعود رصيدها لباقتك.'))) return
                          void act(async () => {
                            const r = await backendPost<{ late: boolean }>(`/guidance/sessions/${open.id}/cancel`, {})
                            return r.late ? 'أُلغيت الجلسة إلغاءً متأخراً واحتُسبت من رصيدك.' : 'أُلغيت الجلسة وعاد رصيدها.'
                          })
                        }}
                      >
                        إلغاء الجلسة
                      </Button>
                    </div>
                    {moving ? (
                      <SlotPicker slots={v.slots} picked={picked} onPick={setPicked}>
                        <Button
                          variant="primary"
                          disabled={busy || !picked}
                          onClick={() =>
                            act(async () => {
                              await backendPost(`/guidance/sessions/${open.id}/reschedule`, { slotId: picked })
                              return 'نُقلت جلستك للموعد الجديد.'
                            })
                          }
                        >
                          انقل الجلسة
                        </Button>
                      </SlotPicker>
                    ) : null}
                  </Card>
                ) : null}

                {v.blocked === null ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>احجز {v.nextPurposeLabel}</h2>
                    {v.nextPurpose === 'DIAGNOSIS' ? (
                      <p className="guidance-admin__muted">
                        في التشخيص يراجع مرشدك تقريرك ويحدّد معك التحدي الأساسي قبل اعتماد خطتك.
                      </p>
                    ) : null}
                    {v.slots.length === 0 ? (
                      <p className="guidance-admin__muted" role="status">
                        لا مواعيد متاحة الآن عند مرشدك. يفتح مواعيد جديدة باستمرار — عُد لاحقاً.
                      </p>
                    ) : (
                      <SlotPicker slots={v.slots} picked={picked} onPick={setPicked}>
                        <TextAreaField
                          id="session-agenda"
                          label="ما الذي تريد مناقشته؟"
                          hint="يقرؤه مرشدك قبل الجلسة مع تقريرك."
                          value={agenda}
                          onChange={(e) => setAgenda(e.target.value)}
                        />
                        <p className="guidance-admin__muted">
                          الإلغاء وإعادة الجدولة مجانيان حتى {ar(v.cancelHours)} ساعة قبل الموعد؛ بعدها يُحتسب الإلغاء من رصيدك، وكذلك
                          الغياب.
                        </p>
                        <Button
                          variant="primary"
                          disabled={busy || !picked}
                          onClick={() =>
                            act(async () => {
                              await backendPost(`/guidance/enrollments/${v.enrollmentId}/sessions`, { slotId: picked, agenda })
                              setAgenda('')
                              return 'حُجزت جلستك. رابط الاجتماع هنا وفي إشعاراتك.'
                            })
                          }
                        >
                          {busy ? 'جارٍ الحجز…' : 'احجز الجلسة'}
                        </Button>
                      </SlotPicker>
                    )}
                  </Card>
                ) : null}

                {past.length > 0 ? (
                  <Card className="guidance-editor__section">
                    <h2 style={{ margin: 0, fontSize: 17 }}>جلساتي السابقة</h2>
                    {past.map((s) => (
                      <div className="guidance-editor__nested" key={s.id}>
                        <div className="guidance-editor__section-head">
                          <strong>
                            {GUIDANCE_SESSION_PURPOSE_LABELS[s.purpose]} · {when(s.startAt)}
                          </strong>
                          <Badge tone={TONE[s.status]}>{GUIDANCE_SESSION_STATUS_LABELS[s.status]}</Badge>
                        </div>
                        {s.summary ? <span>الملخّص: {s.summary}</span> : null}
                        {s.nextSteps ? <span>الخطوة التالية: {s.nextSteps}</span> : null}
                        <span className="guidance-admin__muted">{creditNote(s.status)}</span>
                      </div>
                    ))}
                  </Card>
                ) : null}
              </>
            )
          }}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

function SlotPicker({
  slots,
  picked,
  onPick,
  children,
}: {
  slots: StudentSessionsView['slots']
  picked: string
  onPick: (id: string) => void
  children: React.ReactNode
}) {
  return (
    <div className="guidance-admin__form">
      {groupSlotsByDay(slots).map((group) => (
        <fieldset className="guidance-session__day" key={group.day}>
          <legend>{group.label}</legend>
          <div className="guidance-session__slots">
            {group.slots.map((slot) => (
              <label className={`guidance-session__slot${picked === slot.id ? ' is-picked' : ''}`} key={slot.id}>
                <input type="radio" name="guidance-session-slot" checked={picked === slot.id} onChange={() => onPick(slot.id)} />
                <span>
                  {riyadhTimeLabel(slot.startAt)}
                  <small>{ar(slot.minutes)} دقيقة</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
      {children}
    </div>
  )
}

// ─────────────────────────────── المرشد ───────────────────────────────

export function MentorGuidanceSessionsPage() {
  const view = useBackendResource<MentorSlotsView | null>({
    path: '/guidance/mentor/slots',
    initial: null,
    isEmpty: (v) => v === null,
    errorMessage: 'تعذّر تحميل مواعيدك.',
  })
  const [date, setDate] = useState('')
  const [times, setTimes] = useState('')
  const [minutes, setMinutes] = useState('30')
  const [meetingUrl, setMeetingUrl] = useState('')
  const [detail, setDetail] = useState<SessionDetailView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const { confirm, dialog } = useGuidanceConfirmation()
  const detailRequest = useRef(0)
  const panelState = useRef({ dirty: false, saving: false })
  const [detailDirty, setDetailDirty] = useState(false)
  const [panelSaving, setPanelSaving] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState<string | null>(null)
  const [detailFailure, setDetailFailure] = useState<{ id: string; message: string } | null>(null)
  const [cancelRequest, setCancelRequest] = useState<{ slotId: string; sessionId?: string; booked: boolean } | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [cancelError, setCancelError] = useState<string | null>(null)
  useGuidanceNavigationGuard(detailDirty || panelSaving, confirm)
  useEffect(() => () => { detailRequest.current++ }, [])

  function changeDirty(dirty: boolean) { panelState.current.dirty = dirty; setDetailDirty(dirty) }
  function changeSaving(saving: boolean) { panelState.current.saving = saving; setPanelSaving(saving) }
  function discardDraft() {
    return !panelState.current.dirty || confirm({ title: 'مسودة نتيجة الجلسة', message: 'كتبت نتيجة لم تُحفظ لهذه الجلسة. ابقَ لحفظها، أو تجاهل المسودة قبل إغلاق الجلسة أو فتح طالب آخر.', confirmLabel: 'تجاهل المسودة وتابع', danger: true })
  }

  async function create() {
    if (busy) return
    setNotice(null)
    const parsed = parseSlotTimes(date, times)
    if (!parsed.ok) return setError(parsed.error)
    setBusy(true)
    setError(null)
    try {
      const r = await backendPost<{ created: number }>('/guidance/mentor/slots', {
        startsAt: parsed.startsAt,
        minutes: Number(minutes),
        meetingUrl,
      })
      setTimes('')
      setNotice(`فُتحت ${ar(r.created)} مواعيد لطلابك.`)
      view.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر فتح المواعيد.'))
    } finally {
      setBusy(false)
    }
  }

  async function cancelSlot() {
    if (!cancelRequest || busy || panelState.current.saving) return
    const selected = cancelRequest
    const reason = cancelReason.trim()
    if (reason.length < 3) return
    setBusy(true)
    setError(null)
    setNotice(null)
    setCancelError(null)
    try {
      await backendPost(`/guidance/mentor/slots/${selected.slotId}/cancel`, { reason })
      setNotice('أُلغي الموعد.')
      if (selected.sessionId && (detail?.id === selected.sessionId || loadingDetail === selected.sessionId)) {
        detailRequest.current++
        setDetail(null)
        setLoadingDetail(null)
        setDetailFailure(null)
        changeDirty(false)
      }
      setCancelRequest(null)
      setCancelReason('')
      view.retry()
    } catch (err) {
      setCancelError(backendErrorMessage(err, 'تعذّر الإلغاء.'))
    } finally { setBusy(false) }
  }

  async function openDetail(sessionId: string, afterSave = false) {
    if (!afterSave && (busy || panelState.current.saving)) return
    const current = ++detailRequest.current
    if (!afterSave && !(await discardDraft())) return
    if (current !== detailRequest.current) return
    changeDirty(false)
    setDetail(null)
    setLoadingDetail(sessionId)
    setDetailFailure(null)
    setError(null)
    if (!afterSave) setNotice(null)
    try {
      const next = await backendGet<SessionDetailView>(`/guidance/mentor/sessions/${sessionId}`)
      if (current === detailRequest.current) setDetail(next)
    } catch (err) {
      if (current === detailRequest.current) setDetailFailure({ id: sessionId, message: backendErrorMessage(err, 'تعذّر تحميل الجلسة.') })
    } finally { if (current === detailRequest.current) setLoadingDetail(null) }
  }

  async function closeDetail() {
    if (panelState.current.saving) return
    const current = ++detailRequest.current
    if (!(await discardDraft()) || current !== detailRequest.current) return
    setDetail(null)
    setLoadingDetail(null)
    setDetailFailure(null)
    changeDirty(false)
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="جلسات الإرشاد"
          subtitle="افتح مواعيد يحجزها طلابك المعيَّنون من رصيد باقاتهم، وسجّل ملخّص كل جلسة بعدها."
        />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
        {dialog}
        <Modal open={cancelRequest !== null} title="إلغاء موعد الإرشاد" onClose={() => { if (!busy) setCancelRequest(null) }} footer={<>
          <Button variant="secondary" disabled={busy} onClick={() => setCancelRequest(null)}>تراجع</Button>
          <Button variant="danger" disabled={busy || cancelReason.trim().length < 3} onClick={() => void cancelSlot()}>{busy ? 'جارٍ الإلغاء…' : 'تأكيد إلغاء الموعد'}</Button>
        </>}>
          <p>{cancelRequest?.booked ? 'يُلغى حجز الطالب ويُبلَّغ بالإلغاء ويعود رصيد الجلسة له.' : 'يُحذف هذا الموعد من المواعيد المتاحة للحجز.'}</p>
          {cancelRequest?.sessionId === detail?.id && detailDirty ? <p>ستُغلق مسودة نتيجة هذه الجلسة بعد الإلغاء ولن تُحفظ.</p> : null}
          <TextAreaField id="mentor-cancel-slot-reason" label="سبب إلغاء الموعد" value={cancelReason} onChange={event => setCancelReason(event.target.value)} minLength={3} maxLength={1000} disabled={busy} />
          {cancelError ? <p className="guidance-admin__alert" role="alert">{cancelError}</p> : null}
        </Modal>

        <Card className="guidance-admin__form">
          <h2 style={{ margin: 0, fontSize: 17 }}>فتح مواعيد جديدة</h2>
          <div className="guidance-admin__grid">
            <InputField id="ss-date" label="التاريخ" type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={busy} />
            <InputField
              id="ss-times"
              label="الأوقات بتوقيت الرياض"
              hint="مفصولة بفاصلة: 18:00، 19:00"
              dir="ltr"
              value={times}
              disabled={busy}
              onChange={(e) => setTimes(e.target.value)}
            />
            <SelectField id="ss-minutes" label="المدة" value={minutes} onChange={(e) => setMinutes(e.target.value)} disabled={busy}>
              <option value="30">٣٠ دقيقة</option>
              <option value="45">٤٥ دقيقة</option>
              <option value="60">٦٠ دقيقة</option>
            </SelectField>
            <InputField
              id="ss-url"
              label="رابط الاجتماع"
              dir="ltr"
              placeholder="https://meet.google.com/…"
              value={meetingUrl}
              disabled={busy}
              onChange={(e) => setMeetingUrl(e.target.value)}
            />
          </div>
          <p className="guidance-admin__muted">يحجز الطالب موعداً لا تتجاوز مدته ما تشمله باقته. لا تتداخل مع جلساتك التعريفية.</p>
          <div>
            <Button variant="primary" disabled={busy || view.data?.canOpenSlots === false} onClick={create}>
              {busy ? 'جارٍ الفتح…' : 'افتح المواعيد'}
            </Button>
          </div>
        </Card>

        {loadingDetail ? <Card><p role="status">جارٍ تحميل تفاصيل الجلسة…</p><Button variant="ghost" onClick={() => void closeDetail()}>إغلاق</Button></Card> : null}
        {detailFailure ? <Card><p className="guidance-admin__alert" role="alert">{detailFailure.message}</p><Button variant="secondary" onClick={() => void openDetail(detailFailure.id)}>إعادة تحميل الجلسة</Button></Card> : null}
        {detail ? (
          <SessionPanel
            key={detail.id}
            detail={detail}
            onClose={() => void closeDetail()}
            onDirtyChange={changeDirty}
            onSavingChange={changeSaving}
            onSaved={(message) => {
              setNotice(message)
              view.retry()
              void openDetail(detail.id, true)
            }}
          />
        ) : null}

        <DashboardResourceState state={view} emptyTitle="لا مواعيد" emptyDescription="افتح أول مواعيدك أعلاه." onRetry={view.retry}>
          {(v) =>
            !v || v.slots.length === 0 ? (
              <p className="guidance-admin__muted">لا مواعيد بعد — افتح أول مواعيدك أعلاه، فتظهر لطلابك فوراً.</p>
            ) : (
              <>
                {groupSlotsByDay(v.slots).map((group) => (
                  <Card className="guidance-editor__section" key={group.day}>
                    <h2 style={{ margin: 0, fontSize: 16 }}>{group.label}</h2>
                    {group.slots.map((slot) => {
                      const future = new Date(slot.startAt).getTime() > Date.now()
                      return (
                        <div className="guidance-editor__row" key={slot.id}>
                          <strong>
                            {riyadhTimeLabel(slot.startAt)} <small className="guidance-admin__muted">({ar(slot.minutes)} د)</small>
                          </strong>
                          <span>
                            {slot.cancelledAt ? (
                              <Badge tone="gray">ملغى</Badge>
                            ) : slot.session ? (
                              <Badge tone={TONE[slot.session.status]}>{GUIDANCE_SESSION_STATUS_LABELS[slot.session.status]}</Badge>
                            ) : (
                              <Badge tone="info">متاح</Badge>
                            )}
                          </span>
                          <span>
                            {slot.session
                              ? `${slot.session.student.fullName} · ${GUIDANCE_SESSION_PURPOSE_LABELS[slot.session.purpose]}`
                              : '—'}
                          </span>
                          <div className="guidance-editor__row-actions">
                            {slot.session ? (
                              <Button size="sm" variant="secondary" disabled={busy || panelSaving} onClick={() => void openDetail(slot.session!.id)}>
                                التفاصيل
                              </Button>
                            ) : null}
                            {!slot.cancelledAt && future && (!slot.session || slot.session.status === 'BOOKED') ? (
                              <Button size="sm" variant="ghost" disabled={busy || panelSaving} onClick={() => { setCancelRequest({ slotId: slot.id, sessionId: slot.session?.id, booked: Boolean(slot.session) }); setCancelReason(''); setCancelError(null) }}>
                                إلغاء
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      )
                    })}
                  </Card>
                ))}
              </>
            )
          }
        </DashboardResourceState>
      </div>
    </Container>
  )
}

function SessionPanel({
  detail,
  onClose,
  onSaved,
  onDirtyChange,
  onSavingChange,
}: {
  detail: SessionDetailView
  onClose: () => void
  onSaved: (message: string) => void
  onDirtyChange: (dirty: boolean) => void
  onSavingChange: (saving: boolean) => void
}) {
  const [outcome, setOutcome] = useState<'COMPLETED' | 'STUDENT_NO_SHOW'>('COMPLETED')
  const [summary, setSummary] = useState('')
  const [nextSteps, setNextSteps] = useState('')
  const [internalNotes, setInternalNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const saving = useRef(false)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const update = () => setNow(Date.now())
    const timer = window.setInterval(update, 1000)
    window.addEventListener('focus', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [])
  const open = outcomeOpen(outcome, detail.startAt, detail.graceMinutes, now)

  async function save() {
    if (saving.current || !open || detail.status !== 'BOOKED') return
    saving.current = true
    setBusy(true)
    onSavingChange(true)
    setError(null)
    try {
      await backendPost(
        `/guidance/mentor/sessions/${detail.id}/outcome`,
        outcome === 'COMPLETED'
          ? { outcome, summary, nextSteps, ...(internalNotes.trim() ? { internalNotes } : {}) }
          : { outcome, ...(internalNotes.trim() ? { internalNotes } : {}) },
      )
      onDirtyChange(false)
      onSaved(outcome === 'COMPLETED' ? 'سُجّل الملخّص ووصل للطالب.' : 'سُجّل غياب الطالب.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر الحفظ.'))
    } finally {
      setBusy(false)
      saving.current = false
      onSavingChange(false)
    }
  }

  return (
    <Card className="guidance-editor__section">
      <div className="guidance-editor__section-head">
        <h2>
          {detail.student.fullName} · {GUIDANCE_SESSION_PURPOSE_LABELS[detail.purpose]}
        </h2>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>إغلاق</Button>
      </div>
      {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
      <p className="guidance-admin__muted">
        {detail.track.title} · {detail.package.name} · {when(detail.startAt)} ·{' '}
        <a href={detail.meetingUrl} target="_blank" rel="noreferrer noopener" dir="ltr">رابط الاجتماع</a>
      </p>
      <p>
        <strong>ما يريد مناقشته: </strong>
        {detail.agenda}
      </p>
      <BriefSummary brief={detail.brief as BriefView | null} />
      {detail.history.length > 0 ? (
        <div className="guidance-editor__nested">
          <strong>الجلسات السابقة</strong>
          {detail.history.map((h) => (
            <span key={h.id}>
              {when(h.startAt)} · {GUIDANCE_SESSION_STATUS_LABELS[h.status]}
              {h.nextSteps ? ` — الخطوة التالية: ${h.nextSteps}` : ''}
            </span>
          ))}
        </div>
      ) : null}

      {detail.status === 'BOOKED' ? (
        <fieldset className="guidance-editor__nested" disabled={busy}>
          <legend style={{ fontWeight: 800 }}>نتيجة الجلسة</legend>
          <div className="guidance-editor__checks">
            <label>
              <input type="radio" name="session-outcome" checked={outcome === 'COMPLETED'} onChange={() => { setOutcome('COMPLETED'); setNow(Date.now()); onDirtyChange(true) }} />
              اكتملت
            </label>
            <label>
              <input type="radio" name="session-outcome" checked={outcome === 'STUDENT_NO_SHOW'} onChange={() => { setOutcome('STUDENT_NO_SHOW'); setNow(Date.now()); onDirtyChange(true) }} />
              لم يحضر الطالب
            </label>
          </div>
          {outcome === 'COMPLETED' ? (
            <>
              <TextAreaField id="so-summary" label="الملخّص (يراه الطالب)" value={summary} onChange={(e) => { setSummary(e.target.value); onDirtyChange(true) }} />
              <TextAreaField id="so-next" label="الخطوة التالية (يراها الطالب)" value={nextSteps} onChange={(e) => { setNextSteps(e.target.value); onDirtyChange(true) }} />
            </>
          ) : null}
          <TextAreaField
            id="so-internal"
            label="ملاحظات داخلية (لا يراها الطالب)"
            value={internalNotes}
            onChange={(e) => { setInternalNotes(e.target.value); onDirtyChange(true) }}
          />
          {!open ? (
            <p className="guidance-admin__muted">
              {outcome === 'STUDENT_NO_SHOW'
                ? `يُسجَّل الغياب بعد ${ar(detail.graceMinutes)} دقائق من بدء الموعد.`
                : 'تُسجَّل النتيجة بعد بدء الموعد.'}
            </p>
          ) : null}
          <div>
            <Button variant="primary" disabled={busy || !open} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ النتيجة'}</Button>
          </div>
        </fieldset>
      ) : (
        <div className="guidance-editor__nested">
          <Badge tone={TONE[detail.status]}>{GUIDANCE_SESSION_STATUS_LABELS[detail.status]}</Badge>
          {detail.summary ? <span>الملخّص: {detail.summary}</span> : null}
          {detail.nextSteps ? <span>الخطوة التالية: {detail.nextSteps}</span> : null}
          {detail.internalNotes ? <span className="guidance-admin__muted">داخلي: {detail.internalNotes}</span> : null}
        </div>
      )}
    </Card>
  )
}

// ─────────────────────────────── الأدمن ───────────────────────────────

export function AdminGuidanceSessionsPage() {
  const [status, setStatus] = useState<GuidanceSessionStatus | ''>('')
  const sessions = useBackendResource<AdminSession[]>({
    path: `/guidance/admin/sessions${status ? `?status=${status}` : ''}`,
    initial: [],
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل الجلسات.',
  })
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function mentorNoShow(id: string) {
    const reason = (await promptDialog('سبب تسجيل غياب المرشد؟ يعود رصيد الجلسة للطالب ويُبلَّغ الطرفان.'))
    if (!reason?.trim()) return
    setError(null)
    try {
      await backendPost(`/guidance/admin/sessions/${id}/mentor-no-show`, { reason })
      setNotice('سُجّل غياب المرشد وعاد الرصيد للطالب.')
      sessions.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر التسجيل.'))
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader title="جلسات الإرشاد" subtitle="كل جلسات الباقات بين الطلاب ومرشديهم، ومآلها وأثرها في الرصيد." />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
        <div className="guidance-admin__grid">
          <SelectField id="as-status" label="الحالة" value={status} onChange={(e) => setStatus(e.target.value as GuidanceSessionStatus | '')}>
            <option value="">كل الحالات</option>
            {GUIDANCE_SESSION_STATUSES.map((s) => (
              <option key={s} value={s}>{GUIDANCE_SESSION_STATUS_LABELS[s]}</option>
            ))}
          </SelectField>
        </div>
        <DashboardResourceState state={sessions} emptyTitle="لا جلسات" emptyDescription="تظهر هنا جلسات الطلاب فور حجزها." onRetry={sessions.retry}>
          {(rows) => (
            <Card className="guidance-admin__table-scroll">
              <table className="guidance-admin__table">
                <thead>
                  <tr>
                    <th>الموعد</th>
                    <th>الطالب</th>
                    <th>المرشد</th>
                    <th>المسار</th>
                    <th>النوع</th>
                    <th>الحالة</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{when(r.startAt)}</td>
                      <td>{r.student.fullName}</td>
                      <td>{r.mentor.fullName}</td>
                      <td>{r.trackTitle}</td>
                      <td>{GUIDANCE_SESSION_PURPOSE_LABELS[r.purpose]}</td>
                      <td>
                        <Badge tone={TONE[r.status]}>{GUIDANCE_SESSION_STATUS_LABELS[r.status]}</Badge>
                      </td>
                      <td>
                        {r.status === 'BOOKED' && new Date(r.startAt).getTime() < Date.now() ? (
                          <Button size="sm" variant="ghost" onClick={() => mentorNoShow(r.id)}>غياب المرشد</Button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
