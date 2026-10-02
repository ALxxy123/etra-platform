import { useState } from 'react'
import {
  GUIDANCE_INTRO_OUTCOMES,
  GUIDANCE_INTRO_OUTCOME_LABELS,
  GUIDANCE_INTRO_STATUS_LABELS,
  type GuidanceIntroOutcome,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendErrorMessage, backendGet, backendPost } from '../../lib/backendClient'
import {
  activeBooking,
  groupSlotsByDay,
  hasStarted,
  parseSlotTimes,
  riyadhDayLabel,
  riyadhTimeLabel,
  type StaffBooking,
  type StaffSlot,
} from '../../lib/guidanceIntro'
import type { BriefView } from '../../lib/guidanceAssessment'
import { CONFIDENCE_LABEL, durationLabel } from '../../lib/guidanceAssessment'
import { useBackendResource } from '../../lib/useBackendResource'
import './admin-guidance.css'

/**
 * مواعيد الجلسة التعريفية المجانية للمضيف. المرشد يرى مواعيده وحده، والأدمن
 * الكل (الخادم يفرض ذلك). تفاصيل الحجز تعرض سبب الطالب وتقريره المجاني ليستعد
 * المضيف، ونطاق الجلسة: لا مراجعة تقنية ولا وعد.
 */

const NO_SLOTS: StaffSlot[] = []
type Detail = StaffBooking & { scope: string; brief: { attemptId: string; createdAt: string; brief: BriefView } | null }

const STATUS_TONE: Record<StaffBooking['status'], 'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'> = {
  BOOKED: 'brand',
  COMPLETED: 'success',
  NO_SHOW: 'error',
  CANCELLED: 'gray',
  LATE_CANCELLED: 'warning',
  CANCELLED_BY_STAFF: 'gray',
}

export function GuidanceIntroStaffPage({ role }: { role: 'mentor' | 'admin' }) {
  const slots = useBackendResource<StaffSlot[]>({
    path: '/guidance/staff/intro/slots',
    initial: NO_SLOTS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: 'تعذّر تحميل المواعيد.',
  })
  const [date, setDate] = useState('')
  const [times, setTimes] = useState('')
  const [meetingUrl, setMeetingUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)

  async function create() {
    const parsed = parseSlotTimes(date, times)
    if (!parsed.ok) return setError(parsed.error)
    setBusy(true)
    setError(null)
    try {
      await backendPost('/guidance/staff/intro/slots', { startsAt: parsed.startsAt, meetingUrl })
      setTimes('')
      setNotice(`فُتحت ${parsed.startsAt.length.toLocaleString('ar-SA')} مواعيد.`)
      slots.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر فتح المواعيد.'))
    } finally {
      setBusy(false)
    }
  }

  async function cancelSlot(slot: StaffSlot) {
    const reason = window.prompt('سبب إلغاء الموعد؟ (حجز الطالب يُلغى بلا أثر عليه)')
    if (!reason?.trim()) return
    setBusy(true)
    setError(null)
    try {
      await backendPost(`/guidance/staff/intro/slots/${slot.id}/cancel`, { reason })
      setNotice('أُلغي الموعد.')
      if (detail?.slot.id === slot.id) setDetail(null)
      slots.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر الإلغاء.'))
    } finally {
      setBusy(false)
    }
  }

  async function openDetail(booking: StaffBooking) {
    setError(null)
    try {
      setDetail(await backendGet<Detail>(`/guidance/staff/intro/bookings/${booking.id}`))
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تحميل الحجز.'))
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="الجلسات التعريفية المجانية"
          subtitle={
            role === 'admin'
              ? 'كل المواعيد وحجوزاتها. يفتح كل مرشد مواعيده، ويستطيع الأدمن فتح مواعيد يستضيفها بنفسه.'
              : 'افتح مواعيد ربع ساعة يحجزها الطلاب قبل الاشتراك، واقرأ تقرير الطالب قبل الجلسة.'
          }
        />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}

        <Card className="guidance-admin__form">
          <h2 style={{ margin: 0, fontSize: 17 }}>فتح مواعيد جديدة</h2>
          <div className="guidance-admin__grid">
            <InputField id="intro-date" label="التاريخ" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <InputField
              id="intro-times"
              label="الأوقات بتوقيت الرياض"
              hint="مفصولة بفاصلة: 10:00، 10:30، 11:00 — كل موعد ١٥ دقيقة."
              dir="ltr"
              value={times}
              onChange={(e) => setTimes(e.target.value)}
            />
            <InputField
              id="intro-url"
              label="رابط الاجتماع"
              dir="ltr"
              placeholder="https://meet.google.com/…"
              value={meetingUrl}
              onChange={(e) => setMeetingUrl(e.target.value)}
            />
          </div>
          <div>
            <Button variant="primary" disabled={busy} onClick={create}>{busy ? 'جارٍ الفتح…' : 'افتح المواعيد'}</Button>
          </div>
        </Card>

        {detail ? <BookingDetail detail={detail} onClose={() => setDetail(null)} onSaved={(d) => { setDetail(d); slots.retry() }} /> : null}

        <DashboardResourceState
          state={slots}
          emptyTitle="لا مواعيد بعد"
          emptyDescription="افتح أول مواعيدك أعلاه — تظهر للطلاب فور فتحها."
          onRetry={slots.retry}
        >
          {(rows) => (
            <div className="guidance-admin">
              {groupSlotsByDay(rows).map((group) => (
                <Card className="guidance-editor__section" key={group.day}>
                  <h2 style={{ margin: 0, fontSize: 16 }}>{group.label}</h2>
                  {group.slots.map((slot) => {
                    const booking = activeBooking(slot)
                    return (
                      <div className="guidance-editor__row" key={slot.id}>
                        <strong>{riyadhTimeLabel(slot.startAt)}</strong>
                        {role === 'admin' ? <span>{slot.hostName}</span> : null}
                        <span>
                          {slot.cancelledAt ? (
                            <Badge tone="gray">ملغى</Badge>
                          ) : booking ? (
                            <Badge tone={STATUS_TONE[booking.status]}>{GUIDANCE_INTRO_STATUS_LABELS[booking.status]}</Badge>
                          ) : (
                            <Badge tone="info">متاح</Badge>
                          )}
                        </span>
                        <span>{booking ? booking.student.fullName : '—'}</span>
                        <div className="guidance-editor__row-actions">
                          {booking ? <Button size="sm" variant="ghost" onClick={() => openDetail(booking)}>التفاصيل</Button> : null}
                          {!slot.cancelledAt && !hasStarted(slot) ? (
                            <Button size="sm" variant="danger" disabled={busy} onClick={() => cancelSlot(slot)}>إلغاء</Button>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </Card>
              ))}
            </div>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}

function BookingDetail({ detail, onClose, onSaved }: { detail: Detail; onClose: () => void; onSaved: (d: Detail) => void }) {
  const [status, setStatus] = useState<'COMPLETED' | 'NO_SHOW'>('COMPLETED')
  const [outcome, setOutcome] = useState<GuidanceIntroOutcome>('INTERESTED')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const brief = detail.brief?.brief

  async function save() {
    setBusy(true)
    setError(null)
    try {
      onSaved(
        await backendPost<Detail>(`/guidance/staff/intro/bookings/${detail.id}/outcome`, {
          status,
          outcome: status === 'COMPLETED' ? outcome : undefined,
          notes: notes.trim() || undefined,
        }),
      )
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ النتيجة.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="guidance-editor__section">
      <div className="guidance-editor__section-head">
        <h2>{detail.student.fullName}</h2>
        <Button variant="ghost" onClick={onClose}>إغلاق</Button>
      </div>
      <p className="guidance-editor__readonly">{detail.scope}</p>
      <p><strong>ما يريد مناقشته: </strong>{detail.reason}</p>
      <p className="guidance-admin__muted">
        الموعد: {riyadhDayLabel(detail.slot.startAt)}، {riyadhTimeLabel(detail.slot.startAt)} ·{' '}
        <a href={detail.slot.meetingUrl} target="_blank" rel="noreferrer noopener" dir="ltr">رابط الاجتماع</a>
      </p>
      {brief ? (
        <div className="guidance-editor__nested">
          <strong>تقريره المجاني: {brief.track.title}</strong>
          <span>
            المستوى المقترح: {brief.recommendedLevel?.title ?? '—'} · ثقة القياس: {CONFIDENCE_LABEL[brief.overallConfidence]} · المدة: {durationLabel(brief)}
          </span>
          {brief.gaps.length > 0 ? <span>الفجوات: {brief.gaps.map((g) => `${g.name} (${g.estimatedLevel.toLocaleString('ar-SA')}←${g.targetLevel.toLocaleString('ar-SA')})`).join('، ')}</span> : null}
          {brief.unmeasured.length > 0 ? <span>غير مقاس: {brief.unmeasured.join('، ')}</span> : null}
        </div>
      ) : (
        <p className="guidance-admin__muted">لم يُكمل الطالب تقييماً بعد.</p>
      )}

      {detail.status === 'BOOKED' ? (
        hasStarted(detail.slot) ? (
          <div className="guidance-admin__form">
            <div className="guidance-admin__grid">
              <SelectField id="intro-status" label="حدثت الجلسة؟" value={status} onChange={(e) => setStatus(e.target.value as 'COMPLETED' | 'NO_SHOW')}>
                <option value="COMPLETED">اكتملت</option>
                <option value="NO_SHOW">لم يحضر الطالب</option>
              </SelectField>
              {status === 'COMPLETED' ? (
                <SelectField id="intro-outcome" label="النتيجة" value={outcome} onChange={(e) => setOutcome(e.target.value as GuidanceIntroOutcome)}>
                  {GUIDANCE_INTRO_OUTCOMES.map((o) => <option key={o} value={o}>{GUIDANCE_INTRO_OUTCOME_LABELS[o]}</option>)}
                </SelectField>
              ) : null}
            </div>
            <TextAreaField id="intro-notes" label="ملاحظات داخلية (لا يراها الطالب)" value={notes} onChange={(e) => setNotes(e.target.value)} />
            {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
            <div><Button variant="primary" disabled={busy} onClick={save}>{busy ? 'جارٍ الحفظ…' : 'حفظ النتيجة'}</Button></div>
          </div>
        ) : (
          <p className="guidance-admin__muted">تُسجَّل النتيجة بعد بدء الموعد.</p>
        )
      ) : (
        <p>
          <Badge tone={STATUS_TONE[detail.status]}>{GUIDANCE_INTRO_STATUS_LABELS[detail.status]}</Badge>
          {detail.outcome ? ` — ${GUIDANCE_INTRO_OUTCOME_LABELS[detail.outcome]}` : ''}
          {detail.outcomeNotes ? ` · ${detail.outcomeNotes}` : ''}
        </p>
      )}
    </Card>
  )
}

export const MentorGuidanceIntroPage = () => <GuidanceIntroStaffPage role="mentor" />
export const AdminGuidanceIntroPage = () => <GuidanceIntroStaffPage role="admin" />
