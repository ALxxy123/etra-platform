import type { CashbackOffer } from '../../lib/cashbackOffer'
import { formatArNumber } from '../../lib/formatAr'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import './CashbackNote.css'

/**
 * سطر «ستحصل على كاش باك» تحت السعر. المبلغ والنسبة من الخادم كما هما؛
 * والتوقيت صريح لأن المكافأة تُعلَّق أياماً قبل أن تصير رصيداً قابلاً للإنفاق،
 * ووعدٌ بلا تاريخ يتحوّل إلى شكوى حين لا يجد الطالب رصيده في اليوم نفسه.
 */
export function CashbackNote({ offer }: { offer: CashbackOffer | null }) {
  if (!offer) return null
  const percent = offer.rateBps / 100
  return (
    <p className="etra-cashback-note" role="note">
      <span className="etra-cashback-note__badge">كاش باك</span>
      <span>
        ستحصل على{' '}
        <strong>
          <SaudiRiyalAmount amountMinor={offer.awardMinor} />
        </strong>{' '}
        ({formatArNumber(percent)}٪) في محفظتك بعد {formatArNumber(offer.delayDays)}{' '}
        {offer.delayDays === 1 ? 'يوم' : 'أيام'} من إتمام الشراء.
      </span>
    </p>
  )
}
