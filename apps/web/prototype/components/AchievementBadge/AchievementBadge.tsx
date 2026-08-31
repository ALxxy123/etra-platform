import { Badge } from '../Badge/Badge'
import {
  badgeInitials,
  formatAwardedAt,
  rarityLabel,
  rarityTone,
  type ApiBadge,
  type ApiUserBadge,
} from '../../lib/badgesData'
import './AchievementBadge.css'

/**
 * بلاطة وسام إنجاز.
 *
 * ⚠️ الاسم ليس `Badge`: ذاك مأخوذ لشارة الحالة في نظام التصميم، وهي
 * مستعملة هنا نفسها لعرض الندرة. الاسمان المتشابهان في ملف واحد كانا
 * سيجعلان الاستيراد الخاطئ خطأً صامتاً.
 */

function BadgeIcon({ badge, locked }: { badge: ApiBadge; locked?: boolean }) {
  if (badge.icon) {
    return (
      <img
        className="achievement-badge__icon"
        src={badge.icon}
        // نصّ بديل وصفي لا «أيقونة»: قارئ الشاشة يقرأ اسم الوسام.
        alt={badge.name}
        loading="lazy"
      />
    )
  }
  return (
    <span className="achievement-badge__icon achievement-badge__icon--text" aria-hidden>
      {locked ? '🔒' : badgeInitials(badge.name)}
    </span>
  )
}

export function AchievementBadge({
  award,
  onSelect,
}: {
  award: ApiUserBadge
  onSelect?: (award: ApiUserBadge) => void
}) {
  const awardedAt = formatAwardedAt(award.awardedAt)

  return (
    <button
      type="button"
      className="achievement-badge"
      onClick={() => onSelect?.(award)}
      aria-label={`${award.badge.name} — ${rarityLabel(award.badge.rarity)}`}
    >
      <BadgeIcon badge={award.badge} />
      <span className="achievement-badge__name">{award.badge.name}</span>
      <Badge tone={rarityTone(award.badge.rarity)}>
        {rarityLabel(award.badge.rarity)}
      </Badge>
      {/* التاريخ يُخفى إن تعذّرت صياغته بدل عرض نصّ مكسور */}
      {awardedAt ? (
        <span className="achievement-badge__date">{awardedAt}</span>
      ) : null}
    </button>
  )
}

/**
 * وسام لم يُنَل بعد — يُعرض هدفاً لا فراغاً.
 *
 * باهت وبقفل، وبلا `button` لأنه لا إجراء عليه: زرّ لا يفعل شيئاً يربك
 * التنقّل بلوحة المفاتيح.
 */
export function LockedAchievementBadge({ badge }: { badge: ApiBadge }) {
  return (
    <div
      className="achievement-badge achievement-badge--locked"
      aria-label={`${badge.name} — لم يُنَل بعد`}
    >
      <BadgeIcon badge={badge} locked />
      <span className="achievement-badge__name">{badge.name}</span>
      {badge.description ? (
        <span className="achievement-badge__hint">{badge.description}</span>
      ) : null}
    </div>
  )
}
