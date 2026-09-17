import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { CampGridSkeleton } from '../components/CampCard/CampCardSkeleton'
import { Container } from '../components/Container/Container'
import { PartnerLogo } from '../components/PartnerLockup/PartnerLockup'
import { usePartnerShowcase } from '../components/PartnerStrip/PartnerStrip'
import { bootcampDetailResourceView } from '../lib/bootcampEditorial'
import type { Bootcamp } from '../lib/bootcamps'
import { formatArNumber } from '../lib/formatAr'
import { partnerInitials } from '../lib/partners'
import { newestPublishedId } from '../lib/productCatalogue'
import { REGISTRATION_GATES, useRegistrationGate } from '../lib/publicSettings'
import { useBackendResource } from '../lib/useBackendResource'
import { BootcampCatalogue } from './bootcampScreens'
import { BootcampResourceState } from './editorial/BootcampResourceState'
import './bootcamps.css'
import './partnerScreens.css'

/** `PublicPartnerPage` في الخادم. */
type PartnerPage = {
  partner: {
    id: string
    slug: string
    name: string
    logoUrl: string | null
    websiteUrl: string | null
    bio: string | null
  }
  bootcamps: Bootcamp[]
}

const isMissing = (page: PartnerPage | null) => page === null

/**
 * صفحة الجهة الشريكة: من هي، ومعسكراتها المنشورة على إترا.
 *
 * صفحةٌ يشاركها الشريك بنفسه مع جمهوره — فهي تسويق للمعسكرات بلسان جهة
 * يثق بها ذلك الجمهور، لا صفحة «من نحن» ثانية.
 */
export function PartnerPage() {
  const { slug } = useParams<{ slug: string }>()
  const resource = useBackendResource<PartnerPage | null>({
    path: slug ? `/partners/${slug}` : null,
    initial: null,
    auth: false,
    isEmpty: isMissing,
    errorMessage: 'تعذّر تحميل صفحة الشريك. حاول مجدداً.',
  })
  const view = bootcampDetailResourceView(resource.status, resource.errorStatus)
  const name = resource.data?.partner.name

  // الوسوم الكاملة يحقنها الخادم للزواحف؛ هذا لعنوان التبويب عند التنقّل داخل التطبيق.
  useEffect(() => {
    if (!name) return
    const previous = document.title
    document.title = `${name} — شركاء إترا`
    return () => {
      document.title = previous
    }
  }, [name])

  if (view === 'loading') {
    return (
      <div className="partner-page">
        <Container className="partner-page__frame">
          <CampGridSkeleton />
        </Container>
      </div>
    )
  }

  if (view === 'not-found' || view === 'error' || !resource.data) {
    return (
      <div className="partner-page">
        <Container className="partner-page__frame">
          <Link className="bootcamp-detail__back" to="/bootcamps">
            كل المعسكرات ←
          </Link>
          {view === 'error' ? (
            <BootcampResourceState status="error" error={resource.error} onRetry={resource.retry} />
          ) : (
            <section className="bootcamp-detail__not-found" role="status">
              <p className="bootcamps-index">404 / شريك غير موجود</p>
              <h1>لم نجد هذا الشريك.</h1>
              <p>ربما تغيّر الرابط أو لم تعد صفحته منشورة.</p>
            </section>
          )}
        </Container>
      </div>
    )
  }

  const { partner, bootcamps } = resource.data
  const newestId = newestPublishedId(
    bootcamps.map(({ course }) => ({ id: course.id, createdAt: course.createdAt })),
  )

  return (
    <div className="partner-page">
      <Container className="partner-page__frame">
        <p className="bootcamps-index">شركاء إترا</p>

        <header className="partner-page__hero" aria-labelledby="partner-title">
          <PartnerLogo partner={partner} size="lg" />
          <div className="partner-page__copy">
            <p className="partner-page__lockup" aria-hidden="true">
              <span>إترا</span> × <span>{partner.name}</span>
            </p>
            <h1 id="partner-title">{partner.name}</h1>
            {partner.bio ? <p className="partner-page__bio">{partner.bio}</p> : null}
            {partner.websiteUrl ? (
              <a
                className="partner-page__site"
                href={partner.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                الموقع الرسمي
              </a>
            ) : null}
          </div>
        </header>

        <section aria-labelledby="partner-bootcamps-title" className="partner-page__bootcamps">
          <h2 id="partner-bootcamps-title" className="partner-page__section-title">
            معسكرات بالشراكة مع {partner.name}
          </h2>
          {bootcamps.length ? (
            <BootcampCatalogue bootcamps={bootcamps} newestId={newestId} />
          ) : (
            <div className="editorial-resource editorial-resource--empty" role="status">
              <p>لا معسكرات منشورة مع {partner.name} الآن — تابع صفحة المعسكرات للدفعات القادمة.</p>
              <Link to="/bootcamps">كل المعسكرات</Link>
            </div>
          )}
        </section>
      </Container>
    </div>
  )
}

/**
 * «شركاء إترا» — كل الجهات بشعاراتها، ومن له صفحة يُفتح منها على معسكراته.
 *
 * المصدر نفسه لشريط الرئيسية (`usePartnerShowcase`)، والفرق هنا التفصيل:
 * نبذة الجهة وعدد معسكراتها المنشورة حين يعرفه الخادم.
 */
export function PartnersPage() {
  const partners = usePartnerShowcase()
  // أثناء الانتظار يُعامَل النداء كمغلق فلا يومض ثم يُسحب.
  const clubGate = useRegistrationGate(REGISTRATION_GATES.clubPartnership)
  const clubPartnershipOpen = !clubGate.loading && clubGate.open

  useEffect(() => {
    const previous = document.title
    document.title = 'شركاء إترا'
    return () => {
      document.title = previous
    }
  }, [])

  return (
    <div className="partner-page">
      <Container className="partner-page__frame">
        <header className="partners-index__hero" aria-labelledby="partners-title">
          <p className="bootcamps-index">الشركاء</p>
          <div>
            <h1 id="partners-title">شركاء إترا</h1>
            <p className="partner-page__bio">
              جهات نبني معها المعسكرات، ونفتح بها للمتعلّم أبواب التدريب والتوظيف.
            </p>
          </div>
        </header>

        <ul className="partners-index__grid">
          {partners.map((partner) => (
            <li key={partner.key} className="partners-index__card">
              <span className={`partners-index__logo${partner.logoOnDark ? " partners-index__logo--dark" : ""}`}>
                {partner.logoUrl ? (
                  <img src={partner.logoUrl} alt="" loading="lazy" decoding="async" />
                ) : (
                  <span aria-hidden="true">{partnerInitials(partner.name)}</span>
                )}
              </span>
              <h2>{partner.name}</h2>
              {partner.bio ? <p className="partners-index__bio">{partner.bio}</p> : null}
              {partner.bootcampCount ? (
                <p className="partners-index__count">
                  {formatArNumber(partner.bootcampCount)}{' '}
                  {partner.bootcampCount === 1 ? 'معسكر منشور' : 'معسكرات منشورة'}
                </p>
              ) : null}
              {partner.pagePath ? (
                <Link className="partners-index__link" to={partner.pagePath}>
                  معسكرات {partner.name} ←
                </Link>
              ) : null}
            </li>
          ))}
        </ul>

        {/* النداء كلّه يختفي حين تُغلق بوّابة الأندية: عنوانٌ يسأل «تريد أن
            تكون شريكاً؟» بلا رابط نداءٌ معلّق بلا وجهة. */}
        {clubPartnershipOpen ? (
          <section className="partners-index__cta" aria-labelledby="partners-cta-title">
            <h2 id="partners-cta-title">تريد أن تكون شريكاً؟</h2>
            <p>نفتح المجال للجامعات والجهات والأندية لتقديم معسكرات مشتركة مع إترا.</p>
            <Link className="partners-index__link" to="/collaborate#club-partnership">
              تعرّف على مسار الشراكة ←
            </Link>
          </section>
        ) : null}
      </Container>
    </div>
  )
}
