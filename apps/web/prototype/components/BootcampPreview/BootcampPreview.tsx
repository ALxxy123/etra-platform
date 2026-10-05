import { useState, type MouseEvent } from 'react'
import {
  Award,
  CalendarDays,
  Check,
  CirclePlay,
  Clock,
  KeyRound,
  Radio,
  Signal,
  Users,
} from 'lucide-react'
import { Button } from '../Button/Button'
import { BootcampFaq } from '../BootcampFaq/BootcampFaq'
import { CampCard } from '../CampCard/CampCard'
import { Modal } from '../Modal/Modal'
import { PartnerLockup } from '../PartnerLockup/PartnerLockup'
import { PlainProse } from '../PlainProse/PlainProse'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import { formatCohortDuration } from '../../lib/bootcampEditorial'
import { bootcampCover } from '../../lib/bootcampMedia'
import { bootcampPricing } from '../../lib/bootcampPricing'
import { bootcampBadge, formatBootcampRange, type Bootcamp } from '../../lib/bootcamps'
import { partnershipLine } from '../../lib/partners'
import {
  cleanBootcampDescription,
  formatContentDuration,
  formatLevel,
} from '../../pages/bootcampDetailContent'
import { BootcampDescriptionSections } from '../../pages/BootcampDescription'
import { descriptionSections } from '../../pages/descriptionSections'
import '../../pages/bootcamps.css'
import '../../pages/bootcamp-product.css'
import './BootcampPreview.css'

type Tab = 'card' | 'page'

/**
 * معاينة المعسكر كما سيراه الزائر — من قيم النموذج قبل الحفظ.
 *
 * تعرض **المكوّنات والأنماط الحقيقية** (`CampCard` وأصناف `bp-*`) لا نسخة
 * مرسومة: ما يراه الأدمن هنا هو ما سيُنشر. ولأنها معاينة فلا شيء فيها يعمل:
 * الروابط والأزرار تُعطَّل بالتقاط النقر.
 */
export function BootcampPreviewModal({
  open,
  bootcamp,
  onClose,
}: {
  open: boolean
  bootcamp: Bootcamp
  onClose: () => void
}) {
  const [tab, setTab] = useState<Tab>('card')

  return (
    <Modal
      open={open}
      size="lg"
      title="معاينة المعسكر كما سيظهر في الموقع"
      onClose={onClose}
      footer={
        <Button variant="primary" onClick={onClose}>
          العودة إلى التعديل
        </Button>
      }
    >
      <div className="bc-preview">
        <p className="bc-preview__notice" role="note">
          هذه معاينة من بيانات النموذج الحالية — لم يُحفظ شيء بعد.
          {bootcamp.course.status !== 'PUBLISHED'
            ? ' المعسكر الآن «' + (bootcamp.course.status === 'ARCHIVED' ? 'مؤرشف' : 'مسودة') + '» ولن يراه الزائر حتى تنشره.'
            : ''}
        </p>

        <div className="bc-preview__tabs" role="tablist" aria-label="نوع المعاينة">
          {(
            [
              ['card', 'بطاقة المتجر'],
              ['page', 'صفحة المعسكر'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`bc-preview-tab-${id}`}
              aria-selected={tab === id}
              aria-controls="bc-preview-panel"
              className={tab === id ? 'is-active' : ''}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* التقاط النقر: لا تنقّل ولا تسجيل من داخل المعاينة. */}
        <div
          id="bc-preview-panel"
          role="tabpanel"
          aria-labelledby={`bc-preview-tab-${tab}`}
          className="bc-preview__stage"
          onClickCapture={(event: MouseEvent) => {
            const target = event.target as HTMLElement
            if (target.closest('a, button, summary')) {
              if (!target.closest('summary')) event.preventDefault()
            }
          }}
        >
          {tab === 'card' ? (
            <div className="bc-preview__card">
              <p className="bc-preview__label">كما تظهر في قائمة المعسكرات</p>
              <CampCard bootcamp={bootcamp} isNew />
            </div>
          ) : (
            <BootcampPagePreview bootcamp={bootcamp} />
          )}
        </div>
      </div>
    </Modal>
  )
}

/** صفحة التفاصيل — قراءةٌ فقط، من الأصناف نفسها التي تعتمدها الصفحة العامة. */
function BootcampPagePreview({ bootcamp }: { bootcamp: Bootcamp }) {
  const { course } = bootcamp
  const badge = bootcampBadge(bootcamp)
  const cover = bootcampCover(bootcamp)
  const pricing = bootcampPricing(bootcamp)
  const dateRange = formatBootcampRange(bootcamp)
  const cohortDuration = formatCohortDuration(bootcamp)
  const contentDuration = formatContentDuration(course.durationMinutes)
  const level = formatLevel(course.level)
  const shortDescription = cleanBootcampDescription(course.shortDescription)
  const fullDescription = cleanBootcampDescription(course.description)
  const sections =
    fullDescription.length > 0 && fullDescription !== shortDescription
      ? descriptionSections(fullDescription)
      : []
  const isRecorded = course.deliveryMode === 'RECORDED'

  return (
    <div className="bootcamp-detail bootcamp-product bc-preview__page">
      <section className="bp-hero">
        <div className="bp-frame bp-hero__frame">
          <div className="bp-hero__copy">
            {bootcamp.partners?.length ? (
              <div className="bootcamp-detail__partnership">
                <PartnerLockup partners={bootcamp.partners} variant="hero" />
              </div>
            ) : null}
            <h1>{course.title}</h1>
            <PlainProse className="bp-hero__summary" source={shortDescription} />
            <ul className="bp-hero__meta">
              <li>
                {isRecorded ? (
                  <CirclePlay aria-hidden size={18} strokeWidth={1.8} />
                ) : (
                  <Radio aria-hidden size={18} strokeWidth={1.8} />
                )}
                {isRecorded ? 'معسكر مسجّل — يبدأ فور التسجيل' : 'معسكر مباشر — جلسات بمواعيد'}
              </li>
              {level ? (
                <li>
                  <Signal aria-hidden size={18} strokeWidth={1.8} />
                  المستوى: {level}
                </li>
              ) : null}
              {cohortDuration || contentDuration ? (
                <li>
                  <Clock aria-hidden size={18} strokeWidth={1.8} />
                  {cohortDuration ?? contentDuration}
                </li>
              ) : null}
              {course.hasCertificate === true ? (
                <li>
                  <Award aria-hidden size={18} strokeWidth={1.8} />
                  شهادة إتمام
                </li>
              ) : null}
            </ul>
          </div>
        </div>
      </section>

      <div className="bp-frame bp-layout">
        <aside className="bootcamp-detail__side bp-card">
          <div className="bp-card__media">
            <img
              className={`bootcamp-detail__cover${cover.isUploaded ? '' : ' bootcamp-detail__cover--curated'}`}
              src={cover.src}
              alt={cover.alt}
              width={640}
              height={400}
            />
          </div>
          <div className="bp-card__body">
            {badge ? (
              <span className={`bp-card__status bp-card__status--${badge.tone}`}>{badge.text}</span>
            ) : null}
            {dateRange ? (
              <p className="bootcamp-detail__dates">
                <CalendarDays aria-hidden size={16} strokeWidth={2} />
                <span>{dateRange}</span>
              </p>
            ) : null}
            <p className="bootcamp-detail__price">
              {pricing.kind === 'free' ? (
                <span className="bootcamp-detail__price-now">مجاناً</span>
              ) : pricing.kind === 'unknown' ? (
                <span className="bootcamp-detail__price-pending">السعر يُعلن قريباً</span>
              ) : (
                <>
                  <span className="bootcamp-detail__price-now">
                    <SaudiRiyalAmount amount={pricing.price} fractionDigits={0} />
                  </span>
                  {pricing.compareAt !== null ? (
                    <span className="bootcamp-detail__price-before">
                      <SaudiRiyalAmount amount={pricing.compareAt} fractionDigits={0} struck />
                      <span className="bootcamp-detail__saving">
                        وفّرت <SaudiRiyalAmount amount={pricing.savings ?? 0} fractionDigits={0} />
                      </span>
                    </span>
                  ) : null}
                </>
              )}
            </p>
            <Button className="bootcamp-detail__action" variant="primary" block type="button">
              {pricing.kind === 'free' ? 'سجّل مجاناً' : 'سجّل الآن'}
            </Button>
            <div className="bp-card__includes">
              <h2>يشمل التسجيل</h2>
              <ul>
                <li>
                  <KeyRound aria-hidden size={17} strokeWidth={1.8} />
                  <span>
                    <strong>مدة الوصول: </strong>
                    {isRecorded
                      ? 'شهران تقويميان من تفعيل تسجيلك.'
                      : 'شهران تقويميان من بدء المعسكر أو تفعيل تسجيلك، أيهما أحدث.'}
                  </span>
                </li>
                {course.hasCertificate === true ? (
                  <li>
                    <Award aria-hidden size={17} strokeWidth={1.8} />
                    <span>شهادة إتمام معسكر</span>
                  </li>
                ) : null}
                {bootcamp.seatsLeft !== null ? (
                  <li>
                    <Users aria-hidden size={17} strokeWidth={1.8} />
                    <span>
                      {bootcamp.seatsLeft === 0
                        ? 'اكتملت المقاعد'
                        : `${bootcamp.seatsLeft.toLocaleString('ar-SA')} مقعداً متبقياً`}
                    </span>
                  </li>
                ) : null}
              </ul>
            </div>
          </div>
        </aside>

        <div className="bp-main">
          {sections.length > 0 ? <BootcampDescriptionSections sections={sections} firstId="bc-preview-about" /> : null}

          {course.features?.length ? (
            <section className="bp-section">
              <h2>مميزات المعسكر</h2>
              <ul className="bp-checks bp-checks--grid">
                {course.features.map((feature) => (
                  <li key={feature}>
                    <span className="bp-checks__mark" aria-hidden>
                      <Check size={14} strokeWidth={2.6} />
                    </span>
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <BootcampFaq faqs={course.faqs} idPrefix="bc-preview" />

          <section className="bp-section bp-info">
            <h2>معلومات المعسكر</h2>
            <dl className="bootcamp-detail__facts">
              <div>
                <dt>النوع</dt>
                <dd>{isRecorded ? 'معسكر مسجّل — متاح فوراً' : 'معسكر مباشر'}</dd>
              </div>
              {dateRange ? (
                <div>
                  <dt>المواعيد</dt>
                  <dd>{dateRange}</dd>
                </div>
              ) : null}
              {cohortDuration ? (
                <div>
                  <dt>المدة</dt>
                  <dd>{cohortDuration}</dd>
                </div>
              ) : null}
              {contentDuration ? (
                <div>
                  <dt>مدة المحتوى</dt>
                  <dd>{contentDuration}</dd>
                </div>
              ) : null}
              {level ? (
                <div>
                  <dt>المستوى</dt>
                  <dd>{level}</dd>
                </div>
              ) : null}
              {bootcamp.mentor ? (
                <div>
                  <dt>المرشد</dt>
                  <dd>{bootcamp.mentor.fullName}</dd>
                </div>
              ) : null}
              {bootcamp.partners?.length ? (
                <div>
                  <dt>الشراكة</dt>
                  <dd>{partnershipLine(bootcamp.partners)}</dd>
                </div>
              ) : null}
              {course.hasCertificate === true ? (
                <div>
                  <dt>الشهادة</dt>
                  <dd>يوجد شهادة إتمام معسكر</dd>
                </div>
              ) : null}
              {bootcamp.seatsLeft !== null ? (
                <div>
                  <dt>المقاعد</dt>
                  <dd>
                    {bootcamp.seatsLeft === 0
                      ? 'اكتملت المقاعد'
                      : `${bootcamp.seatsLeft.toLocaleString('ar-SA')} مقعداً متبقياً`}
                  </dd>
                </div>
              ) : null}
            </dl>
          </section>
        </div>
      </div>
    </div>
  )
}
