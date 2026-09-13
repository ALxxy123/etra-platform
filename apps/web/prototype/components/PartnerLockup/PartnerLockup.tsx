import { Link } from 'react-router-dom'
import { Logo } from '../Logo/Logo'
import {
  PARTNERSHIP_LABELS,
  partnerInitials,
  partnershipLine,
  type BootcampPartner,
} from '../../lib/partners'
import './PartnerLockup.css'

type PartnerLogoProps = {
  partner: Pick<BootcampPartner, 'name' | 'logoUrl'>
  size?: 'sm' | 'md' | 'lg'
}

/**
 * شعار الجهة على بلاطة محايدة ثابتة الارتفاع.
 *
 * الشعارات تصل بألوان وخلفيات ونسب لا نتحكّم بها — شعار أبيض على بطاقة
 * ورقية يختفي، وشعار عريض يدفع ما حوله. البلاطة تجعلها كلها تُقرأ بالوزن
 * نفسه، و`contain` لا يقصّ منها حرفاً.
 */
export function PartnerLogo({ partner, size = 'md' }: PartnerLogoProps) {
  return (
    <span className={`partner-logo partner-logo--${size}`}>
      {partner.logoUrl ? (
        <img src={partner.logoUrl} alt={partner.name} loading="lazy" decoding="async" />
      ) : (
        <span className="partner-logo__initials" aria-hidden="true">
          {partnerInitials(partner.name)}
        </span>
      )}
    </span>
  )
}

type PartnerLockupProps = {
  partners: BootcampPartner[] | undefined | null
  /**
   * `chip` سطر صغير للبطاقات، `hero` هوية «إترا × الشريك» لرأس صفحة المعسكر،
   * `inline` نصّ مجرّد لأسطر البيانات في صفحات الطالب.
   */
  variant: 'chip' | 'hero' | 'inline'
}

/** لا شيء لمعسكر بلا شركاء — لا قسم فارغ ولا «بالشراكة مع» معلّقة. */
export function PartnerLockup({ partners, variant }: PartnerLockupProps) {
  if (!partners?.length) return null
  const line = partnershipLine(partners)

  if (variant === 'inline') {
    return <span className="partner-inline">{line}</span>
  }

  if (variant === 'chip') {
    // صياغة أول شريك وحده تتصدّر الرقاقة: البطاقة ضيّقة، والسطر الكامل في
    // `title` وقارئ الشاشة.
    const [first] = partners
    return (
      <p className="partner-chip" title={line} aria-label={line}>
        <span className="partner-chip__logos" aria-hidden="true">
          {partners.map((partner) => (
            <PartnerLogo key={partner.id} partner={partner} size="sm" />
          ))}
        </span>
        <span className="partner-chip__text" aria-hidden="true">
          {PARTNERSHIP_LABELS[first!.type]} {first!.name}
          {partners.length > 1 ? ` +${partners.length - 1}` : ''}
        </span>
      </p>
    )
  }

  return (
    <div className="partner-hero" aria-label={`معسكر إترا ${line}`}>
      <span className="partner-hero__brand" aria-hidden="true">
        <Logo height={28} />
      </span>
      <span className="partner-hero__times" aria-hidden="true">
        ×
      </span>
      <ul className="partner-hero__list">
        {partners.map((partner) => {
          const logo = <PartnerLogo partner={partner} size="lg" />
          return (
            <li key={partner.id} className="partner-hero__item">
              {partner.hasPage ? (
                <Link to={`/partners/${partner.slug}`} className="partner-hero__link">
                  {logo}
                  <span className="partner-hero__name">{partner.name}</span>
                </Link>
              ) : (
                <>
                  {logo}
                  <span className="partner-hero__name">{partner.name}</span>
                </>
              )}
            </li>
          )
        })}
      </ul>
      <span className="partner-hero__line">{line}</span>
    </div>
  )
}
