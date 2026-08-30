import { Link } from 'react-router-dom'
import { SaudiRiyalAmount } from '../SaudiRiyalAmount/SaudiRiyalAmount'
import { bootcampCover } from '../../lib/bootcampMedia'
import { bootcampPricing } from '../../lib/bootcampPricing'
import {
  bootcampBadge,
  formatBootcampDate,
  type Bootcamp,
} from '../../lib/bootcamps'
import { formatCohortDuration } from '../../lib/bootcampEditorial'
import { formatArNumber } from '../../lib/formatAr'
import './CampCard.css'

/**
 * بطاقة المعسكر.
 *
 * تحلّ محل `BootcampProgramme` بثلاث صيغها. الغرض أن يعرف القارئ في ثوانٍ:
 * ما المعسكر، ومتى يبدأ، وكم مدّته وسعره، وهل التسجيل مفتوح — بلا ازدحام.
 *
 * **التوقيع البصري لإترا** شريط رفيع بلون الهوية أعلى البطاقة يظهر عند التمرير،
 * وزاوية مشطوفة صغيرة على الوسائط. عنصر هندسي هادئ يتكرّر، لا تدرّجات ولا
 * توهّج — والهوية هنا ورقية تحريرية بزوايا صغيرة، لا بطاقات دائرية لامعة.
 */
export function CampCard({ bootcamp }: { bootcamp: Bootcamp }) {
  const { course } = bootcamp
  const cover = bootcampCover(bootcamp)
  const badge = bootcampBadge(bootcamp)
  const pricing = bootcampPricing(bootcamp)
  const startsAt = formatBootcampDate(course.startsAt)

  return (
    <article
      className={`camp-card${bootcamp.enrollmentOpen ? '' : ' camp-card--closed'}`}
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
      </Link>

      <div className="camp-card__body">
        <p className="camp-card__meta">
          <span>{startsAt || 'الموعد يُعلن قريباً'}</span>
          <span aria-hidden>·</span>
          <span>{formatCohortDuration(bootcamp)}</span>
        </p>

        <h3 className="camp-card__title">
          <Link to={`/bootcamps/${course.slug}`}>{course.title}</Link>
        </h3>

        {course.shortDescription ? (
          <p className="camp-card__summary">{course.shortDescription}</p>
        ) : null}

        {/* المقاعد لا تُعرض إلا حين تكون قليلة فعلاً — ندرة مصطنعة تُفقد الثقة. */}
        {bootcamp.seatsLeft !== null && bootcamp.seatsLeft <= 5 ? (
          <p className="camp-card__scarcity">
            باقي {formatArNumber(bootcamp.seatsLeft)} مقاعد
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
              <span className="camp-card__price-free">مجاناً</span>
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
                    <s>
                      <SaudiRiyalAmount
                        amount={pricing.compareAt}
                        fractionDigits={0}
                      />
                    </s>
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
