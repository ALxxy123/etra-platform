import { useEffect, useState } from 'react'
import { Network } from 'lucide-react'
import { backendGet } from '../../lib/backendClient'
import { Button } from '../Button/Button'
import './BootcampNetworkLabs.css'

type LabSummary = { id: string; title: string; courseId?: string | null }

/**
 * بطاقة لابات Cisco داخل صفحة المعسكر. تظهر فقط حين تكون للمعسكر لابات منشورة
 * يملك الطالب حقّها — الخادم يطبّق التسجيل الساري، والبطاقة لا تعرض غير ما يُرجعه.
 */
export function BootcampNetworkLabs({ courseId }: { courseId: string }) {
  const [labs, setLabs] = useState<LabSummary[]>([])
  useEffect(() => {
    let alive = true
    backendGet<{ labs: LabSummary[] }>('/network-labs/live/labs')
      .then((value) => {
        if (alive) setLabs(value.labs.filter((lab) => lab.courseId === courseId))
      })
      .catch(() => {
        if (alive) setLabs([])
      })
    return () => {
      alive = false
    }
  }, [courseId])
  if (!labs.length) return null
  return (
    <section className="bootcamp-network-labs" aria-labelledby="bootcamp-network-labs-title">
      <div className="bootcamp-network-labs__icon" aria-hidden>
        <Network size={22} strokeWidth={1.8} />
      </div>
      <div className="bootcamp-network-labs__body">
        <h2 id="bootcamp-network-labs-title">مختبر الشبكات لهذا المعسكر</h2>
        <p>
          {labs.length === 1 ? 'لاب واحد' : `${labs.length} لابات`} على أجهزة Cisco حقيقية خاصة بمحاولتك:{' '}
          {labs.map((lab) => lab.title).join('، ')}.
        </p>
      </div>
      <Button size="sm" to={`/student/network-labs?courseId=${courseId}`}>
        افتح المختبر
      </Button>
    </section>
  )
}
