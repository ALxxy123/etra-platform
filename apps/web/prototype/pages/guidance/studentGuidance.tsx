import { useState } from 'react'
import { GUIDANCE_PACKAGE_TIER_LABELS } from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { Card } from '../../components/Card/Card'
import { Container } from '../../components/Container/Container'
import { PageHeader } from '../../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPost } from '../../lib/backendClient'
import {
  enrollmentStatusLabel,
  enrollmentStatusNote,
  entitlementLine,
  priceLabel,
  billingLabel,
  type MyEnrollment,
  type MyGuidance,
} from '../../lib/guidancePlans'
import { useBackendResource } from '../../lib/useBackendResource'
import { EnrollmentNextAction } from './guidanceDashboard'
import { enrollmentContentAvailable } from '../../lib/guidanceAccessView'
import './admin-guidance.css'
import { confirmDialog } from '../../components/ConfirmDialog/ConfirmDialog'

/**
 * «إرشادي» — اشتراكات الطالب في الإرشاد وأرصدة باقته وقائمة انتظاره.
 * «بانتظار التعيين» يُشرح بلا موعد مختلق: المدة لا تبدأ قبل اعتماد الخطة (AC-03).
 */

const EMPTY: MyGuidance = { enrollments: [], waitlist: [] }

const TONE: Record<MyEnrollment['status'], 'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'> = {
  PENDING_PAYMENT: 'warning',
  PENDING_MATCH: 'info',
  DIAGNOSIS: 'brand',
  ACTIVE: 'success',
  PAUSED: 'warning',
  COMPLETED: 'success',
  EXPIRED: 'gray',
  CANCELLED: 'gray',
}

export function StudentGuidancePage() {
  const mine = useBackendResource<MyGuidance>({
    path: '/guidance/enrollments/mine',
    initial: EMPTY,
    isEmpty: (v) => v.enrollments.length === 0 && v.waitlist.length === 0,
    errorMessage: 'تعذّر تحميل اشتراكاتك في الإرشاد.',
  })
  const [error, setError] = useState<string | null>(null)

  async function leaveWaitlist(id: string) {
    if (!(await confirmDialog('الخروج من قائمة الانتظار؟'))) return
    setError(null)
    try {
      await backendPost(`/guidance/waitlist/${id}/cancel`, {})
      mine.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر الخروج من القائمة.'))
    }
  }

  return (
    <Container>
      <div className="guidance-admin">
        <PageHeader
          title="إرشادي"
          subtitle="خطوتك التالية، وخطتك، ومواعيدك مع مرشدك في مكان واحد."
          actions={<Button variant="secondary" to="/guidance/plans">الباقات</Button>}
        />
        {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
        <DashboardResourceState
          state={mine}
          emptyTitle="لا اشتراك في الإرشاد بعد"
          emptyDescription="ابدأ بالتقييم المجاني لتعرف المسار والمستوى المناسبين، ثم اختر باقتك."
          onRetry={mine.retry}
        >
          {(view) => (
            <>
              {view.enrollments.map((e) => (
                <Card className="guidance-editor__section" key={e.id}>
                  <div className="guidance-editor__section-head">
                    <h2>
                      {e.track.title} · {GUIDANCE_PACKAGE_TIER_LABELS[e.package.tier]}
                    </h2>
                    <Badge tone={TONE[e.status]}>{enrollmentStatusLabel(e.status)}</Badge>
                  </div>
                  <p className="guidance-admin__muted">{enrollmentStatusNote(e)}</p>
                  {enrollmentContentAvailable(e) ? <EnrollmentNextAction enrollmentId={e.id} /> : null}
                  {e.status === 'PAUSED' && <p className="guidance-admin__notice" role="status">اشتراكك مجمّد. المدة المتبقية والتقدم محفوظان، ويعود المحتوى والخدمات بعد استئناف الاشتراك من الإدارة.</p>}
                  {e.mentor ? <p>مرشدك: {e.mentor.fullName.trim().split(/\s+/)[0]}</p> : null}
                  {enrollmentContentAvailable(e) ? (
                    <div className="guidance-admin__actions">
                      <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}`}>
                        جلساتي مع المرشد
                      </Button>
                      {e.mentor ? (
                        <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}/plan`}>
                          خطتي والتحدي الأساسي
                        </Button>
                      ) : null}
                      {['ACTIVE', 'EXPIRED', 'COMPLETED'].includes(e.status) ? (
                        <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}/milestones`}>
                          مراحلي
                        </Button>
                      ) : null}
                      {['ACTIVE', 'EXPIRED', 'COMPLETED'].includes(e.status) ? (
                        <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}/project`}>
                          مشروعي النهائي
                        </Button>
                      ) : null}
                      {['ACTIVE', 'PAUSED', 'COMPLETED', 'EXPIRED'].includes(e.status) ? (
                        <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}/report`}>
                          تقريري وشهادتي
                        </Button>
                      ) : null}
                      {['ACTIVE', 'PAUSED', 'COMPLETED', 'EXPIRED'].includes(e.status) ? (
                        <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}/inquiries`}>
                          أسئلتي لمرشدي
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                  <p className="guidance-admin__muted">
                    {e.accessOrigin === 'INTERNAL_GRANT' ? 'وصول تجريبي ممنوح من الإدارة دون دفع.' : `مدة الباقة: ${billingLabel(e)} · المبلغ: ${priceLabel(e.price)} ريال.`}
                  </p>
                  {e.accessOrigin !== 'INTERNAL_GRANT' && e.billingModel === 'MONTHLY' ? <Button size="sm" variant="secondary" to={`/student/guidance/${e.id}/subscription`}>إدارة الاشتراك والتجديد</Button> : null}
                  {e.balances.length > 0 ? (
                    <div className="guidance-admin__grid" aria-label="رصيد الباقة">
                      {e.balances.map((b) => (
                        <div className="guidance-editor__row guidance-balance" key={b.key}>
                          <span>{b.label}</span>
                          <strong>
                            {b.available.toLocaleString('ar-SA')} من {b.granted.toLocaleString('ar-SA')}
                          </strong>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {e.entitlements.length > 0 ? (
                    <details>
                      <summary>ما تشمله باقتك</summary>
                      <ul className="guidance-admin__list">
                        {e.entitlements.map((ent) => <li key={ent.key}>{entitlementLine(ent)}</li>)}
                      </ul>
                    </details>
                  ) : null}
                </Card>
              ))}
              {view.waitlist.length > 0 ? (
                <Card className="guidance-editor__section">
                  <h2 style={{ margin: 0, fontSize: 17 }}>قائمة الانتظار</h2>
                  {view.waitlist.map((w) => (
                    <div className="guidance-editor__row" key={w.id}>
                      <strong>{w.track.title}</strong>
                      <span>{w.status === 'NOTIFIED' ? <Badge tone="success">توفّر مقعد — اشترك الآن</Badge> : <Badge tone="info">بانتظار مقعد</Badge>}</span>
                      <div className="guidance-editor__row-actions">
                        {w.status === 'NOTIFIED' ? <Button variant="primary" size="sm" to="/guidance/plans">الباقات</Button> : null}
                        <Button variant="ghost" size="sm" onClick={() => leaveWaitlist(w.id)}>خروج من القائمة</Button>
                      </div>
                    </div>
                  ))}
                </Card>
              ) : null}
            </>
          )}
        </DashboardResourceState>
      </div>
    </Container>
  )
}
