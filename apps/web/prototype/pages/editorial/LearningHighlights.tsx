import { ArrowLeft, Gift, Ticket } from 'lucide-react'
import { Link } from 'react-router-dom'
import { seatCheckoutPath, useBootcampSeatSales } from '../../lib/bootcampSeatSales'
import './learning-campaign.css'

export const giftImage = '/editorial/seat-gift-etra.webp'

export function LearningHighlights() {
  return (
    <section className="editorial-frame" aria-label="استكشف تجربة إترا">
      <div className="campaign-strip">
        <Link to="/gifts" className="campaign-strip__gift">
          <img src={giftImage} alt="" width={1200} height={800} decoding="async" />
          <span>
            <strong>أهدِ مقعدًا في معسكر</strong>
            <span>هدية لشخص أو مقاعد لفريق كامل.</span>
          </span>
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <Link to="/experience" className="campaign-strip__experience">
          <span>
            <strong>كيف تتعلّم في إترا؟</strong>
            <span>من أول درس إلى مشروعك وشهادتك.</span>
          </span>
          <ArrowLeft size={20} aria-hidden />
        </Link>
      </div>
    </section>
  )
}

export function BootcampGiftPanel({ courseId, enrollmentOpen, role }: {
  courseId: string
  enrollmentOpen: boolean
  role?: string
}) {
  const sales = useBootcampSeatSales()
  const canBuy = enrollmentOpen && sales.data.enabled === true && (!role || role === 'STUDENT')

  return (
    <section className="campaign-bootcamp-gift" id="bootcamp-gift" aria-labelledby="bootcamp-gift-title">
      <div className="campaign-bootcamp-gift__icon"><Gift aria-hidden size={25} strokeWidth={1.6} /></div>
      <div>
        <h2 id="bootcamp-gift-title">أهدِ هذا المعسكر</h2>
        <p>اختر مقعدًا لشخص أو اشترِ عدة مقاعد لفريقك بفاتورة واحدة.</p>
        {canBuy ? (
          <Link className="campaign-inline-link" to={seatCheckoutPath(courseId, role === 'STUDENT', false, sales.data.directGift)}>
            أهدِ مقعدًا أو اشترِ لفريقك <ArrowLeft size={16} aria-hidden />
          </Link>
        ) : (
          <Link className="campaign-inline-link" to="/gifts">
            تعرّف على الإهداء <ArrowLeft size={16} aria-hidden />
          </Link>
        )}
      </div>
    </section>
  )
}

export function GiftTicket({ team }: { team: boolean }) {
  return (
    <div className="campaign-ticket" aria-hidden="true">
      <Ticket size={24} strokeWidth={1.6} />
      <div><strong>{team ? 'مقاعد الفريق' : 'مقعد هدية'}</strong><span>{team ? 'فاتورة واحدة' : 'دعوة خاصة'}</span></div>
    </div>
  )
}
