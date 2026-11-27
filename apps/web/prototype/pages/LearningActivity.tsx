import { useState } from 'react'
import { CalendarDays, Flame, Trophy } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { backendErrorMessage, backendPut } from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import './student-dashboard.css'
import './learning-activity.css'

type Activity = {
  current: number
  longest: number
  week: { date: string; active: boolean }[]
  optedIn: boolean
  myRank: number | null
  leaders: { alias: string; days: number; rank: number; mine: boolean }[]
}
const weekday = new Intl.DateTimeFormat('ar-SA', { weekday: 'short', timeZone: 'Asia/Riyadh' })
const fullDay = new Intl.DateTimeFormat('ar-SA', { dateStyle: 'full', timeZone: 'Asia/Riyadh', calendar: 'gregory' })

export function LearningActivityPage() {
  const resource = useBackendResource<Activity | null>({
    path: '/learning-activity', initial: null,
    isEmpty: (data) => !data || !Array.isArray(data.week),
    errorMessage: 'تعذّر تحميل نشاطك التعليمي.',
  })
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null)

  async function changeOptIn(optedIn: boolean) {
    setBusy(true)
    setMessage(null)
    try {
      await backendPut('/learning-activity/leaderboard', { optedIn })
      setMessage({ text: optedIn ? 'تم تفعيل مشاركتك باسم مستعار.' : 'تم إخفاء ترتيبك من اللوحة.' })
      resource.retry()
    } catch (error) {
      setMessage({ text: backendErrorMessage(error, 'تعذّر تغيير إعداد المشاركة.'), error: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="student-page learning-activity">
      <header className="student-page__header">
        <div>
          <p className="student-page__eyebrow">خطوة كل يوم</p>
          <h1>نشاط التعلّم</h1>
          <p>يُحتسب اليوم عند إكمال درس أو تسليم واجب أو تسجيل حضور جلسة أو اجتياز مختبر، بتوقيت الرياض.</p>
        </div>
      </header>
      {message ? <p role={message.error ? 'alert' : 'status'}>{message.text}</p> : null}
      <DashboardResourceState state={resource} onRetry={resource.retry} emptyTitle="لا توجد بيانات نشاط حتى الآن">
        {(data) => data ? (
          <div className="learning-activity__layout">
            <section className="student-panel" aria-labelledby="streak-title">
              <h2 id="streak-title"><Flame size={20} aria-hidden /> سلسلة أيام التعلّم</h2>
              <dl className="learning-activity__stats">
                <div><dt>السلسلة الحالية</dt><dd>{formatArNumber(data.current)} <span>يوم</span></dd></div>
                <div><dt>أطول سلسلة</dt><dd>{formatArNumber(data.longest)} <span>يوم</span></dd></div>
              </dl>
              <h3><CalendarDays size={17} aria-hidden /> آخر ٧ أيام</h3>
              <ul className="learning-activity__week">
                {data.week.map(({ date, active }) => {
                  const day = new Date(`${date}T00:00:00+03:00`)
                  return <li key={date} data-active={active} title={fullDay.format(day)}>
                    <span aria-hidden>{active ? '✓' : '·'}</span>
                    <span>{weekday.format(day)}</span>
                    <span className="learning-activity__sr">{active ? 'نشط' : 'بلا نشاط'}</span>
                  </li>
                })}
              </ul>
            </section>
            <section className="student-panel" aria-labelledby="leaders-title">
              <h2 id="leaders-title"><Trophy size={20} aria-hidden /> لوحة الصدارة</h2>
              <p>الترتيب بحسب عدد أيام التعلّم في آخر ٧ أيام. مشاركتك اختيارية ويظهر اسم مستعار فقط.</p>
              <Button size="sm" variant={data.optedIn ? 'secondary' : 'primary'} disabled={busy} onClick={() => void changeOptIn(!data.optedIn)}>
                {data.optedIn ? 'أخفِ ترتيبي' : 'شارك باسم مستعار'}
              </Button>
              {data.optedIn && data.myRank !== null ? <p>ترتيبك: <strong>{formatArNumber(data.myRank)}</strong></p> : null}
              {data.leaders.length ? (
                <ol className="learning-activity__leaders">
                  {data.leaders.map((row) => <li key={row.alias} data-mine={row.mine}>
                    <strong>{formatArNumber(row.rank)}</strong><span>{row.mine ? 'أنت' : row.alias}</span><span>{formatArNumber(row.days)} يوم</span>
                  </li>)}
                </ol>
              ) : <p>لا توجد مشاركات نشطة في هذه الفترة.</p>}
            </section>
          </div>
        ) : null}
      </DashboardResourceState>
    </section>
  )
}
