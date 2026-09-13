import { Link } from 'react-router-dom'
import { partnerInitials, showcasePartners, type PublicPartner, type ShowcasePartner } from '../../lib/partners'
import { useBackendResource } from '../../lib/useBackendResource'
import './PartnerStrip.css'

const NO_PARTNERS: PublicPartner[] = []

/**
 * شركاء إترا من مصدرهم: الثابتون فوراً، ومن أضافهم الأدمن حين يصل الطلب.
 *
 * لا حالة تحميل ولا خطأ ظاهرة: الثابتون لا يمرّون بالشبكة فالشريط لا يفرغ،
 * وتعثّر الطلب يعني ألّا يظهر الجدد بعد — لا رسالة خطأ في منتصف الرئيسية.
 */
export function usePartnerShowcase(): ShowcasePartner[] {
  const partners = useBackendResource<PublicPartner[]>({
    path: '/partners',
    initial: NO_PARTNERS,
    auth: false,
    isEmpty: () => false,
    errorMessage: 'تعذّر تحميل الشركاء.',
  })
  return showcasePartners(partners.status === 'success' ? partners.data : NO_PARTNERS)
}

function Tile({ partner }: { partner: ShowcasePartner }) {
  const body = (
    <>
      <span className={`partner-strip__logo${partner.logoOnDark ? " partner-strip__logo--dark" : ""}`}>
        {partner.logoUrl ? (
          <img src={partner.logoUrl} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className="partner-strip__initials" aria-hidden="true">
            {partnerInitials(partner.name)}
          </span>
        )}
      </span>
      <span className="partner-strip__name">{partner.name}</span>
    </>
  )
  return partner.pagePath ? (
    <Link className="partner-strip__tile partner-strip__tile--link" to={partner.pagePath}>
      {body}
    </Link>
  ) : (
    <div className="partner-strip__tile">{body}</div>
  )
}

/** شبكة شعارات الشركاء — كلٌّ ببلاطة ثابتة الارتفاع واسمه تحتها. */
export function PartnerStrip({ partners }: { partners: ShowcasePartner[] }) {
  if (!partners.length) return null
  return (
    <ul className="partner-strip" aria-label="شركاء إترا">
      {partners.map((partner) => (
        <li key={partner.key}>
          <Tile partner={partner} />
        </li>
      ))}
    </ul>
  )
}
