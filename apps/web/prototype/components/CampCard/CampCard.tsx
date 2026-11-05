import type { FocusEventHandler, MouseEventHandler } from 'react'
import { Link } from 'react-router-dom'
import { PartnerLockup } from '../PartnerLockup/PartnerLockup'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import { bootcampCover } from '../../lib/bootcampMedia'
import { bootcampPricing } from '../../lib/bootcampPricing'
import { bootcampBadge, type Bootcamp } from '../../lib/bootcamps'
import { formatArNumber } from '../../lib/formatAr'
import { formatCashbackRate, type CashbackCatalogOffer } from '../../lib/cashbackCatalog'
import './CampCard.css'

export type CampCardProps = {
  bootcamp: Bootcamp
  isNew?: boolean
  isExpanded?: boolean
  isPinned?: boolean
  onPointerEnter?: () => void
  /**
   * لا `onPointerLeave` هنا عمداً.
   *
   * كان لكل بطاقة مغادرةٌ تُفرغ المعاينة، والانتقال إلى الجارة حدثان
   * منفصلان (`pointerleave` ثم `pointerenter`) فبينهما إطارٌ لا موسَّع فيه:
   * ينكمش الشريط ثم يتوسّع — وميضٌ يُقرأ تقطيعاً. المغادرة الآن عند حاوية
   * الشريط، فتقع مرّة واحدة عند الخروج منه فعلاً.
   */
  onFocus?: () => void
  onBlur?: FocusEventHandler<HTMLElement>
  onCardClick?: MouseEventHandler<HTMLElement>
  /** عرض الكاش باك من الخادم لهذا المعسكر، أو `null` حين لا عرض. */
  cashback?: CashbackCatalogOffer | null
}

/**
 * بطاقة المعسكر.
 *
 * تحلّ محل `BootcampProgramme` بثلاث صيغها. الغرض أن يعرف القارئ في ثوانٍ:
 * ما المعسكر، وكم سعره، وهل التسجيل مفتوح — بلا ازدحام.
 *
 * **لا موعد ولا مدّة هنا عمداً.** كان السطر الأول يعرض «الموعد يُعلن قريباً ·
 * المدة تُعلن قريباً» لكل معسكر بلا تاريخين — وعدٌ لا يقابله شيء، والمعسكر
 * المسجّل لا مواعيد له أصلاً فينتظر قارئه إعلاناً لن يأتي. الموعد بيانُ
 * تفاصيلٍ لا بيانُ قائمة: مكانه صفحة المعسكر وحدها، وهناك لا يظهر إلا إن وُجد.
 * وحالة التسجيل لم تُفقد: `bootcampBadge` تحملها على الصورة.
 *
 * **التوقيع البصري لإترا** شريط رفيع بلون الهوية أعلى البطاقة يظهر عند التمرير،
 * وزاوية مشطوفة صغيرة على الوسائط. عنصر هندسي هادئ يتكرّر، لا تدرّجات ولا
 * توهّج — والهوية هنا ورقية تحريرية بزوايا صغيرة، لا بطاقات دائرية لامعة.
 */
export function CampCard({
  bootcamp,
  isNew = false,
  isExpanded = false,
  isPinned = false,
  onPointerEnter,
  onFocus,
  onBlur,
  onCardClick,
  cashback = null,
}: CampCardProps) {
  const { course } = bootcamp
  const cover = bootcampCover(bootcamp)
  const badge = bootcampBadge(bootcamp)
  const pricing = bootcampPricing(bootcamp)
  const detailsId = `camp-card-${course.id}-details`

  return (
    <article
      className={`camp-card${bootcamp.enrollmentOpen ? '' : ' camp-card--closed'}${isExpanded ? ' camp-card--expanded' : ''}${isPinned ? ' camp-card--pinned' : ''}`}
      data-catalogue-card
      onPointerEnter={onPointerEnter}
      onFocus={onFocus}
      onBlur={onBlur}
      onClick={onCardClick}
    >
      <Link className="camp-card__media" to={`/bootcamps/${course.slug}`}>
        <img
          src={cover.src}
          alt={cover.alt}
          loading="lazy"
          decoding="async"
          // نسبة موحّدة تمنع اختلاف ارتفاع البطاقات باختلاف أبعاد الصور.
          width={1200}
          height={675}
        />
        {badge ? (
          <span className={`camp-card__badge camp-card__badge--${badge.tone}`}>
            {badge.text}
          </span>
        ) : null}
        {isNew ? <span className="camp-card__new">جديد</span> : null}
      </Link>

      <div id={detailsId} className="camp-card__body">
        <h3 className="camp-card__title">
          <Link to={`/bootcamps/${course.slug}`}>{course.title}</Link>
        </h3>

        <PartnerLockup partners={bootcamp.partners} variant="chip" />

        {course.shortDescription ? (
          <p className="camp-card__summary">{course.shortDescription}</p>
        ) : null}

        {/* المقاعد لا تُعرض إلا حين تكون قليلة فعلاً — ندرة مصطنعة تُفقد الثقة. */}
        {bootcamp.seatsLeft !== null && bootcamp.seatsLeft <= 5 ? (
          <p className="camp-card__scarcity">
            باقي {formatArNumber(bootcamp.seatsLeft)} مقاعد
          </p>
        ) : null}

        {/*
          الكاش باك للمدفوع وحده، وبصيغة «حتى»: المبلغ على سعر القائمة، والكوبون
          أو خصم الطالب ينقصانه. المبلغ الدقيق في صفحة المعسكر قبل الدفع.
        */}
        {cashback && pricing.kind === 'paid' ? (
          <p className="camp-card__cashback">
            <span className="camp-card__cashback-rate">
              <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
                <path d="M4 10a6 6 0 1 0 1.76-4.24M4 3.5v3h3" />
              </svg>
              كاش باك {formatCashbackRate(cashback.rateBps)}
            </span>
            <span className="camp-card__cashback-amount">
              يرجع لمحفظتك حتى{' '}
              <SaudiRiyalAmount amount={Number(cashback.maxAwardMinor) / 100} fractionDigits={0} />
            </span>
          </p>
        ) : null}

        <div className="camp-card__footer">
          {/*
            السعران مصفوفان رأسياً لا متجاورين: متجاورين يقرأهما البصر رقمين
            متنافسين فيتردّد أيّهما المطلوب. والحالي أوّلاً وأكبر، والقديم
            تحته مشطوباً — ترتيب لا لبس فيه.
          */}
          <div className="camp-card__price">
            {pricing.kind === 'free' ? (
              <>
                <span className="camp-card__price-free">مجاناً</span>
                {/*
                  المجاني بسعرٍ قديم خصمٌ كامل — وإخفاؤه يمحو قيمة ما أُعطي.
                  يُعرض بنفس بنية المدفوع: المشطوب تحت الحالي ثم الموفَّر.
                */}
                {pricing.compareAt !== null ? (
                  <span className="camp-card__price-before">
                    <SaudiRiyalAmount
                      amount={pricing.compareAt}
                      fractionDigits={0}
                      struck
                    />
                    <span className="camp-card__saving">
                      وفّرت{' '}
                      <SaudiRiyalAmount
                        amount={pricing.savings ?? 0}
                        fractionDigits={0}
                      />
                    </span>
                  </span>
                ) : null}
              </>
            ) : pricing.kind === 'unknown' ? (
              <span className="camp-card__price-pending">
                السعر يُعلن قريباً
              </span>
            ) : (
              <>
                <span className="camp-card__price-now">
                  <SaudiRiyalAmount amount={pricing.price} fractionDigits={0} />
                </span>
                {pricing.compareAt !== null ? (
                  <span className="camp-card__price-before">
                    <SaudiRiyalAmount
                      amount={pricing.compareAt}
                      fractionDigits={0}
                      struck
                    />
                    {/*
                      المبلغ الموفَّر لا النسبة: «وفّرت ٢٠٠ ريال» رقم يعرفه
                      القارئ في جيبه، و«خصم ٤٠٪» يطلب منه أن يحسب.
                    */}
                    <span className="camp-card__saving">
                      وفّرت{' '}
                      <SaudiRiyalAmount
                        amount={pricing.savings ?? 0}
                        fractionDigits={0}
                      />
                    </span>
                  </span>
                ) : null}
              </>
            )}
          </div>

          <Link className="camp-card__action" to={`/bootcamps/${course.slug}`}>
            اكتشف المعسكر
          </Link>
        </div>
      </div>
    </article>
  )
}
