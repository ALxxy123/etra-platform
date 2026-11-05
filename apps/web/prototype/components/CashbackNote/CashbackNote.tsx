import type { CashbackOffer } from '../../lib/cashbackOffer'
import { formatCashbackRate, formatDays, type CashbackCatalogOffer } from '../../lib/cashbackCatalog'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import './CashbackNote.css'

/**
 * سطر «ستحصل على كاش باك» تحت السعر. المبلغ والنسبة من الخادم كما هما؛
 * والتوقيت صريح لأن المكافأة تُعلَّق أياماً قبل أن تصير رصيداً قابلاً للإنفاق،
 * ووعدٌ بلا تاريخ يتحوّل إلى شكوى حين لا يجد الطالب رصيده في اليوم نفسه.
 *
 * صيغتان:
 * - `offer`: عرض السعر الدقيق للمسجَّل (`POST /payments/quote`) — «ستحصل على».
 * - `estimate`: عرض القائمة للزائر — «حتى»، لأنه على سعر القائمة قبل أي خصم.
 *   الدقيق يغلب متى وُجد.
 */
export function CashbackNote({
  offer,
  estimate = null,
}: {
  offer: CashbackOffer | null
  estimate?: (CashbackCatalogOffer & { delayDays: number }) | null
}) {
  if (offer) {
    return (
      <p className="etra-cashback-note" role="note">
        <span className="etra-cashback-note__badge">كاش باك {formatCashbackRate(offer.rateBps)}</span>
        <span>
          ستحصل على{' '}
          <strong>
            <SaudiRiyalAmount amountMinor={offer.awardMinor} />
          </strong>{' '}
          في محفظتك بعد {formatDays(offer.delayDays)} من إتمام الشراء.
        </span>
      </p>
    )
  }
  if (!estimate) return null
  return (
    <p className="etra-cashback-note" role="note">
      <span className="etra-cashback-note__badge">كاش باك {formatCashbackRate(estimate.rateBps)}</span>
      <span>
        يرجع لمحفظتك حتى{' '}
        <strong>
          <SaudiRiyalAmount amountMinor={estimate.maxAwardMinor} />
        </strong>{' '}
        بعد {formatDays(estimate.delayDays)} من إتمام الشراء. سجّل دخولك لترى المبلغ الدقيق.
      </span>
    </p>
  )
}
