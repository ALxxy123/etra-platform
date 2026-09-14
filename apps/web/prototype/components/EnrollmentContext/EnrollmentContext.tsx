import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen } from 'lucide-react'
import type { Bootcamp } from '../../lib/bootcamps'
import { bootcampPricing } from '../../lib/bootcampPricing'
import { isRecordedBootcamp } from '../../lib/bootcamps'
import { bootcampSlugFromReturnPath } from '../../lib/enrollmentIntent'
import { useBackendResource } from '../../lib/useBackendResource'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import './EnrollmentContext.css'

export function EnrollmentContext({ nextPath }: { nextPath: string | null }) {
  const slug = bootcampSlugFromReturnPath(nextPath)
  const resource = useBackendResource<Bootcamp | null>({
    path: slug ? `/courses/bootcamps/${encodeURIComponent(slug)}` : null,
    initial: null, auth: false, isEmpty: value => !value,
    errorMessage: 'تعذّر تحميل ملخّص المعسكر.',
  })
  if (!slug) return null
  const bootcamp = resource.data
  const pricing = bootcamp ? bootcampPricing(bootcamp) : null
  return <section className="enrollment-context" aria-label="المعسكر الذي اخترته">
    <BookOpen size={22} aria-hidden />
    <div>
      <p className="enrollment-context__intro">سجّل دخولك أو أنشئ حسابك لإكمال الانضمام</p>
      {resource.status === 'loading' ? <p role="status">جارٍ تحميل المعسكر الذي اخترته…</p> : bootcamp ? <>
        <h2>{bootcamp.course.title}</h2>
        <p className="enrollment-context__facts">
          <span>{isRecordedBootcamp(bootcamp) ? 'محتوى مسجّل' : 'معسكر مباشر'}</span>
          <span>{pricing?.kind === 'free' ? 'مجاناً' : pricing?.kind === 'paid' ? <SaudiRiyalAmount amount={pricing.price} fractionDigits={0} /> : 'السعر يُعلن قريباً'}</span>
        </p>
        <p className="enrollment-context__note">ستعود لتفاصيل المعسكر لإكمال تسجيلك. تُراجع الخصومات والسعر النهائي قبل الدفع.</p>
      </> : <p role="status">يمكنك إكمال الدخول والعودة إلى المعسكر. <button type="button" onClick={resource.retry}>إعادة تحميل الملخّص</button></p>}
      <Link to={nextPath!}><ArrowRight size={15} aria-hidden /> العودة للمعسكر</Link>
    </div>
  </section>
}
