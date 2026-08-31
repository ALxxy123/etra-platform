import { GraduationCap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatArPercent } from '../../lib/formatAr'
import {
  NO_PROGRAM,
  programIsLive,
  type StudentProgram,
} from '../../lib/studentProgram'
import { useBackendResource } from '../../lib/useBackendResource'
import './StudentDiscountNotice.css'

/**
 * إشهار خصم الطالب **قبل** الدفع.
 *
 * كان الطالب يشتري بالسعر الكامل وهو لا يدري أن له خصماً: النسبة لا تُعرض
 * إلا في صفحة التوثيق وبعد التوثيق. فيُعرض هنا في كل موضع يُرى فيه سعر.
 *
 * ### ماذا يعرض ومن يراه
 *
 * - النسبة من `GET /student-verification/program` — مسار عام، فيراه الزائر
 *   غير المسجَّل أيضاً (وهو الغرض: أن يعرف قبل أن يقرّر).
 * - **لا يراه الموثَّق**: خصمه مطبَّق في المبلغ نفسه، وتكراره عليه ضجيج.
 *
 * ⚠️ **لا يحسب مبلغاً.** النسبة نصٌّ تحفيزي؛ وما يُدفع يأتي من
 * `POST /payments/quote` وحده. عرض «ستدفع كذا» هنا كان سيفترق عن الفاتورة.
 */
export type StudentDiscountNoticeProps = {
  /** يُخفى للموثَّق: خصمه ظاهر في المبلغ. */
  alreadyVerified?: boolean
  /** «هذا المعسكر» أو «هذه الدورة» — يُذكر ما يُشترى لا كلمة عامة. */
  subject?: string
  className?: string
}

export function StudentDiscountNotice({
  alreadyVerified = false,
  subject = 'مشترياتك',
  className = '',
}: StudentDiscountNoticeProps) {
  const program = useBackendResource<StudentProgram>({
    path: alreadyVerified ? null : '/student-verification/program',
    initial: NO_PROGRAM,
    auth: false,
    isEmpty: () => false,
    /*
     * يفشل صامتاً: هذا عرضٌ تسويقي لا محتوى الصفحة. رسالة خطأ حمراء فوق
     * زرّ الشراء لأن نداءً جانبياً تعثّر تُخيف المشتري بلا سبب.
     */
    errorMessage: '',
  })

  if (alreadyVerified) return null
  if (program.status === 'loading') return null
  if (!programIsLive(program.data)) return null

  return (
    <aside className={`student-discount-notice ${className}`.trim()}>
      <span className="student-discount-notice__icon" aria-hidden>
        <GraduationCap size={20} strokeWidth={1.8} />
      </span>
      <p>
        <strong>طالب جامعي؟</strong> لك خصم{' '}
        {formatArPercent(program.data.discountPct)} على {subject} — وثّق بريدك
        الجامعي ويُطبَّق تلقائياً عند الدفع.
      </p>
      <Link className="student-discount-notice__cta" to="/student/verification">
        وثّق بريدك
      </Link>
    </aside>
  )
}
