import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Button } from '../components/Button/Button'
import { Container } from '../components/Container/Container'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { formatArNumber, formatArPercent } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './admin-bootcamp-funnel.css'

type Report = { status: 'not_configured' } | { status: 'ready'; asOf: string; steps: { event: string; count: number }[] }
type LearningReport = { enrolled: number; attempted: number; passed: number; returned: number }
const labels: Record<string, string> = {
  course_viewed: 'زار صفحة المعسكر',
  checkout_started: 'بدأ الدفع',
  purchase_completed: 'أكمل الدفع',
  free_enrollment: 'أكمل التسجيل المجاني',
}
const date = new Intl.DateTimeFormat('ar-SA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh', calendar: 'gregory' })

export function AdminBootcampFunnel() {
  const { courseId } = useParams()
  const [days, setDays] = useState(30)
  const resource = useBackendResource<Report | null>({
    path: courseId ? `/courses/bootcamps/admin/${courseId}/funnel?days=${days}` : null,
    initial: null, isEmpty: (report) => !report, errorMessage: 'تعذّر تحميل قمع التحويل.',
  })
  const learning = useBackendResource<LearningReport | null>({
    path: courseId ? `/courses/bootcamps/admin/${courseId}/funnel/learning?days=${days}` : null,
    initial: null, isEmpty: (report) => !report, errorMessage: 'تعذّر تحميل نشاط المختبرات.',
  })
  return (
    <Container className="admin-bootcamp-funnel">
      <PageHeader title="قمع التحويل" subtitle="تتبّع التسجيل والتطبيق داخل مختبرات المعسكر."
        actions={<Button variant="secondary" to={`/admin/bootcamps/${courseId}`}>العودة إلى المعسكر</Button>} />
      <div className="admin-bootcamp-funnel__range" role="group" aria-label="الفترة الزمنية">
        {[7, 30, 90].map((range) => (
          <Button size="sm" key={range} variant={days === range ? 'primary' : 'secondary'} aria-pressed={days === range} onClick={() => setDays(range)}>
            آخر {formatArNumber(range)} يومًا
          </Button>
        ))}
      </div>
      <DashboardResourceState state={resource} onRetry={resource.retry} emptyTitle="لا يوجد تقرير لهذا المعسكر">
        {(report) => {
          if (!report) return null
          if (report.status === 'not_configured') return (
            <section className="admin-bootcamp-funnel__card">
              <h2>لم يُربط مصدر التحليلات بعد</h2>
              <p>تظهر بيانات المعسكر بعد ربط مشروع PostHog في الخادم وتفعيل جمع الأحداث.</p>
            </section>
          )
          const start = report.steps[0]?.count ?? 0
          const finish = report.steps.at(-1)?.count ?? 0
          const percent = (count: number, total: number) => total ? Math.round(count / total * 1000) / 10 : 0
          return (
            <section className="admin-bootcamp-funnel__card" aria-labelledby="conversion-steps">
              <h2 id="conversion-steps">مراحل التحويل</h2>
              <p>{start ? <>التحويل من الزيارة إلى التسجيل: <strong>{formatArPercent(percent(finish, start))}</strong></> : 'لم تُرصد زيارات للمعسكر في الفترة المحددة.'}</p>
              <ol className="admin-bootcamp-funnel__steps">
                {report.steps.map(({ event, count }, index) => {
                  const previous = report.steps[index - 1]?.count ?? start
                  const share = percent(count, start)
                  return <li key={event}>
                    <div><strong>{labels[event] ?? event}</strong><b>{formatArNumber(count)}</b></div>
                    <div className="admin-bootcamp-funnel__bar" aria-hidden><span style={{ inlineSize: `${share}%` }} /></div>
                    <small>{previous ? `${formatArPercent(percent(count, previous))} من المرحلة السابقة` : '—'}</small>
                  </li>
                })}
              </ol>
              <p className="admin-bootcamp-funnel__meta">يُحسب كل متعلّم مرة في كل مرحلة، بترتيب الأحداث وخلال ١٤ يومًا من الزيارة. الأرقام من أحداث التتبّع وقد تختلف عن إجمالي المدفوعات.</p>
              <p className="admin-bootcamp-funnel__meta">آخر تحديث: {date.format(new Date(report.asOf))}</p>
            </section>
          )
        }}
      </DashboardResourceState>
      <section className="admin-bootcamp-funnel__card" aria-labelledby="learning-steps">
        <h2 id="learning-steps">التطبيق بعد التسجيل</h2>
        <DashboardResourceState state={learning} onRetry={learning.retry} emptyTitle="لا يوجد تقرير لنشاط المختبرات">
          {(report) => {
            if (!report) return null
            const steps = [
              { label: 'سجّلوا في المعسكر', count: report.enrolled },
              { label: 'بدأوا محاولة في مختبر المعسكر', count: report.attempted },
              { label: 'اجتازوا أول مختبر', count: report.passed },
              { label: 'عادوا لمختبر آخر في يوم لاحق', count: report.returned },
            ]
            return (
              <>
                <ol className="admin-bootcamp-funnel__steps">
                  {steps.map(({ label, count }) => (
                    <li key={label}><div><strong>{label}</strong><b>{formatArNumber(count)}</b></div></li>
                  ))}
                </ol>
                <p className="admin-bootcamp-funnel__meta">
                  يشمل من سجّلوا خلال الفترة المحددة. تُحسب العودة بعد أول اجتياز، في يوم مختلف بتوقيت الرياض.
                </p>
              </>
            )
          }}
        </DashboardResourceState>
      </section>
    </Container>
  )
}
