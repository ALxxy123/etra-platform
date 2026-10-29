import { useState } from 'react'
import { Card } from '../../components/Card/Card'
import { Button } from '../../components/Button/Button'
import { Container } from '../../components/Container/Container'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { SelectField, TextAreaField } from '../../components/InputField/InputField'
import { backendPost } from '../../lib/backendClient'
import { useBackendResource } from '../../lib/useBackendResource'
import { riyadhDayLabel } from '../../lib/guidanceIntro'
import { useAction } from './GuidanceReviewParts'
import './admin-guidance.css'

type SubscriptionRequest = {
  id: string
  enrollmentId: string
  kind: 'FREEZE' | 'REFUND'
  status: string
  reason: string
  decisionReason: string | null
  createdAt: string
  frozenAt: string | null
  resumedAt: string | null
  remainingMilliseconds: number | null
  providerRefundConfirmed: boolean
  paymentId: string | null
  paymentStatus: string | null
  enrollment?: { status: string; user: { fullName: string; email: string }; track: { title: string } }
}
const statuses: Record<string, string> = { PENDING: 'بانتظار قرار الإدارة', APPROVED: 'وافقت الإدارة', REJECTED: 'لم يُعتمد الطلب', RESUMED: 'استُؤنفت الخدمة', PROCESSING: 'بانتظار تأكيد الاسترداد من البوابة', REFUNDED: 'تأكد الاسترداد المالي', FAILED: 'تعذّر الإجراء ويحتاج مراجعة الإدارة' }
const kindLabel = (kind: string) => kind === 'FREEZE' ? 'تجميد' : 'استرداد'

function RequestDetails({ request }: { request: SubscriptionRequest }) {
  return <>
    <strong>{kindLabel(request.kind)} · {statuses[request.status] ?? request.status}</strong>
    <p>{request.reason}</p>
    <p className="guidance-admin__muted">طُلب {riyadhDayLabel(request.createdAt)}{request.decisionReason ? ` · سبب القرار: ${request.decisionReason}` : ''}</p>
    {request.kind === 'REFUND' ? <p role="status">{request.providerRefundConfirmed ? 'سُجّل نجاح الاسترداد المالي.' : 'لم يُسجّل نجاح استرداد مالي. اعتماد الطلب وحده لا يعيد المال.'}</p> : null}
    {request.kind === 'FREEZE' && request.status === 'APPROVED' ? <p>الخدمات متوقفة، والمدة المتبقية محفوظة. الاستئناف من الإدارة بالتنسيق مع المرشد.</p> : null}
  </>
}

/** Embed inside an owned enrollment page. The server calculates all eligibility. */
export function StudentSubscriptionActions({ enrollmentId, onChange }: { enrollmentId: string; onChange?: () => void }) {
  const resource = useBackendResource<SubscriptionRequest[]>({ path: `/guidance/enrollments/${enrollmentId}/subscription-requests`, initial: [], isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل طلبات الاشتراك' })
  const action = useAction(() => { resource.retry(); onChange?.() })
  const [kind, setKind] = useState<'FREEZE' | 'REFUND'>('FREEZE')
  const [reason, setReason] = useState('')
  const [requestKey, setRequestKey] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const open = resource.data?.some((r) => ['PENDING', 'APPROVED', 'PROCESSING'].includes(r.status))
  return <Card className="guidance-admin__section">
    <h2>التجميد والاسترداد</h2>
    <p>التجميد بطلبك وموافقة الإدارة، ويحفظ المدة المتبقية. التمديد المدفوع يكون بالتجديد.</p>
    <p className="guidance-admin__muted">الاسترداد الأولي خلال ثلاثة أيام من بدء الاشتراك المدفوع بشرط عدم استخدام جلسة مدفوعة. الجلسة التعريفية المجانية لا تمنعه. سياسة استرداد التجديدات لم تُفعّل.</p>
    {action.messages}
    <DashboardResourceState state={resource} emptyTitle="لا توجد طلبات سابقة" onRetry={resource.retry}>{() => null}</DashboardResourceState>
    {resource.data?.map((r) => <div key={r.id} className="guidance-editor__nested"><RequestDetails request={r} /></div>)}
    {(resource.status === 'success' || resource.status === 'empty') && !open && !editing ? <Button variant="secondary" onClick={() => setEditing(true)}>طلب تجميد أو استرداد</Button> : null}
    {(resource.status === 'success' || resource.status === 'empty') && !open && editing ? <form className="guidance-admin__form" onSubmit={(event) => {
      event.preventDefault()
      const key = requestKey ?? crypto.randomUUID()
      setRequestKey(key)
      void action.act(async () => {
        await backendPost(`/guidance/enrollments/${enrollmentId}/subscription-requests`, { kind, reason: reason.trim(), requestKey: key })
        setReason(''); setRequestKey(null); setEditing(false)
        return 'وصل طلبك إلى الإدارة. لم يحدث خصم أو استرداد مالي.'
      })
    }}>
      <SelectField label="نوع الطلب" disabled={action.busy} value={kind} onChange={(event) => { setKind(event.target.value as 'FREEZE' | 'REFUND'); setRequestKey(null) }}><option value="FREEZE">تجميد</option><option value="REFUND">استرداد أولي</option></SelectField>
      <TextAreaField label="سبب الطلب" disabled={action.busy} required minLength={5} maxLength={2000} value={reason} onChange={(event) => { setReason(event.target.value); setRequestKey(null) }} />
      <Button type="submit" disabled={action.busy || reason.trim().length < 5}>{action.busy ? 'جارٍ الإرسال…' : 'إرسال الطلب'}</Button>
      <Button variant="ghost" type="button" disabled={action.busy} onClick={() => setEditing(false)}>إلغاء</Button>
    </form> : null}
  </Card>
}

export function AdminGuidanceSubscriptionRequests() {
  const resource = useBackendResource<SubscriptionRequest[]>({ path: '/guidance/admin/subscription-requests', initial: [], isEmpty: (rows) => rows.length === 0, errorMessage: 'تعذّر تحميل طلبات الاشتراكات' })
  const action = useAction(resource.retry)
  const [selected, setSelected] = useState<{ request: SubscriptionRequest; decision: 'APPROVE' | 'REJECT' | 'RESUME' } | null>(null)
  const [reason, setReason] = useState('')
  return <Container>
    <PageHeader title="طلبات اشتراكات الإرشاد" subtitle="قرارات التجميد والاستئناف وأهلية الاسترداد، مع الاحتفاظ بالتقدم والتسليمات." />
    {action.messages}
    <DashboardResourceState state={resource} emptyTitle="لا توجد طلبات" onRetry={resource.retry}>{() => null}</DashboardResourceState>
    <div className="guidance-admin__grid">{resource.data?.map((r) => <Card key={r.id} className="guidance-admin__section">
      <h2>{r.enrollment?.user.fullName ?? 'حساب الطالب'}</h2><p>{r.enrollment?.track.title} · {r.enrollment?.user.email}</p>
      <RequestDetails request={r} />
      {r.kind === 'REFUND' && ['APPROVED', 'PROCESSING'].includes(r.status) && !r.providerRefundConfirmed ? <p>الخدمة معلّقة. تُنفّذ المالية الاسترداد الفعلي عبر مسار الدفعة وبوابتها بعد المراجعة. رقم الدفعة: <bdi>{r.paymentId}</bdi></p> : null}
      <div className="guidance-admin__actions">
        {r.status === 'PENDING' ? <><Button disabled={action.busy} onClick={() => { setSelected({ request: r, decision: 'APPROVE' }); setReason('') }}>موافقة</Button><Button variant="secondary" disabled={action.busy} onClick={() => { setSelected({ request: r, decision: 'REJECT' }); setReason('') }}>رفض</Button></> : null}
        {r.kind === 'FREEZE' && r.status === 'APPROVED' ? <Button disabled={action.busy} onClick={() => { setSelected({ request: r, decision: 'RESUME' }); setReason('') }}>استئناف المدة المتبقية</Button> : null}
      </div>
      {selected?.request.id === r.id ? <form className="guidance-admin__form" onSubmit={(event) => {
        event.preventDefault()
        void action.act(async () => {
          if (selected.decision === 'RESUME') await backendPost(`/guidance/admin/subscription-requests/${r.id}/resume`, { reason: reason.trim() })
          else await backendPost(`/guidance/admin/subscription-requests/${r.id}/decision`, { decision: selected.decision, reason: reason.trim() })
          setSelected(null); setReason('')
          return r.kind === 'REFUND' && selected.decision === 'APPROVE' ? 'اعتُمدت الأهلية وعُلّقت الخدمة. لم يُنفّذ استرداد مالي.' : 'حُفظ القرار في سجل التدقيق.'
        })
      }}>
        <p>{selected.decision === 'APPROVE' ? 'الموافقة توقف الخدمات وتلغي الجلسات المحجوزة مع إرجاع رصيدها. نسّق القرار مع المرشد.' : selected.decision === 'RESUME' ? 'الاستئناف يبدأ الآن ويعيد المدة المحفوظة مرة واحدة.' : 'لن تتغير حقوق الاشتراك بسبب رفض الطلب.'}</p>
        <TextAreaField label="سبب القرار والتنسيق مع المرشد" required minLength={5} maxLength={2000} value={reason} onChange={(event) => setReason(event.target.value)} />
        <Button type="submit" disabled={action.busy || reason.trim().length < 5}>حفظ القرار</Button>
        <Button type="button" variant="ghost" disabled={action.busy} onClick={() => setSelected(null)}>إلغاء</Button>
      </form> : null}
    </Card>)}</div>
  </Container>
}
