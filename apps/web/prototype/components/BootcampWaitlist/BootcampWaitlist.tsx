import { useState } from 'react'
import { Bell, Check } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../Button/Button'
import { backendDelete, backendErrorMessage, backendPut } from '../../lib/backendClient'
import { useBackendResource } from '../../lib/useBackendResource'
import './BootcampWaitlist.css'

type Waitlist = { status: 'off' | 'waiting' | 'notified' }
const OFF: Waitlist = { status: 'off' }

export function BootcampWaitlist({ courseId, slug, signedIn, closedLabel }: {
  courseId: string
  slug: string
  signedIn: boolean
  closedLabel: string
}) {
  const path = `/courses/bootcamps/${courseId}/waitlist`
  const resource = useBackendResource({
    path: signedIn ? path : null,
    initial: OFF,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل حالة التنبيه.',
  })
  const [last, setLast] = useState<Waitlist | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const status = last?.status ?? resource.data.status

  async function update(join: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      setLast(join ? await backendPut<Waitlist>(path, {}) : await backendDelete<Waitlist>(path))
    } catch (failure) {
      setError(backendErrorMessage(failure, 'تعذّر تعديل التنبيه. حاول مجددًا.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id="bootcamp-waitlist" className="bootcamp-waitlist" aria-labelledby="bootcamp-waitlist-title">
      <h2 id="bootcamp-waitlist-title">{closedLabel}</h2>
      <p>انضم إلى قائمة الانتظار ليصلك تنبيه داخل حسابك عند إتاحة التسجيل. التنبيه لا يحجز مقعدًا.</p>
      {!signedIn ? (
        <Link className="etra-btn etra-btn--primary etra-btn--md etra-btn--block" to={`/login?next=${encodeURIComponent(`/bootcamps/${slug}#bootcamp-waitlist`)}`}>
          <Bell size={16} aria-hidden /> سجّل الدخول لتفعيل التنبيه
        </Link>
      ) : resource.status === 'loading' ? (
        <p role="status">جارٍ تحميل حالة التنبيه…</p>
      ) : resource.error ? (
        <p role="alert">{resource.error} <Button size="sm" variant="ghost" onClick={resource.retry}>أعد المحاولة</Button></p>
      ) : status === 'waiting' ? (
        <>
          <p role="status" className="bootcamp-waitlist__confirmed"><Check size={16} aria-hidden /> أنت في قائمة الانتظار</p>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void update(false)}>ألغِ التنبيه</Button>
        </>
      ) : (
        <Button block disabled={busy} onClick={() => void update(true)}>
          <Bell size={16} aria-hidden /> {busy ? 'جارٍ التفعيل…' : status === 'notified' ? 'أعد تفعيل التنبيه' : 'نبّهني عند فتح التسجيل'}
        </Button>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </section>
  )
}
