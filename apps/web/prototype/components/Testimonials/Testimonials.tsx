import { useState } from 'react'
import { TESTIMONIALS, type Testimonial } from '../../lib/testimonials'
import { formatArNumber } from '../../lib/formatAr'
import './Testimonials.css'

const STARS = [1, 2, 3, 4, 5]

/** سبع ثوانٍ لكل بطاقة: السرعة نفسها مهما طال الشريط أو قصر. */
const SECONDS_PER_CARD = 7

/**
 * طولٌ يتجاوزه الاقتباس فيُطوى إلى خمسة أسطر مع زرّ لإكماله. بلا طيّ كانت
 * تجربة واحدة طويلة تمطّ صفّ الشريط كلّه فتصير البقية بطاقات نصفها فراغ.
 */
const LONG_QUOTE = 190

/**
 * الحرفان الأولان من الاسم داخل قرص بلون الهوية.
 *
 * لا صورة رمزية مُشتراة ولا رسم عام: صاحب التجربة لم يرسل صورته، ووضع وجه
 * لا يخصّه أسوأ من عدم وضع شيء. الحرف يقول «إنسان بعينه» بلا ادّعاء.
 */
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) =>
      // «الأحمد» حرفه الدالّ أ لا ا: أداة التعريف ليست من الاسم، وحرفان
      // ملتصقان مثل «خا» يُقرآن كلمةً مبتورة لا اختصاراً.
      part.length > 2 && part.startsWith('ال') ? part[2] : part[0],
    )
    .join(' ')
}

const STAR_PATH =
  'M10 1.6l2.47 5.3 5.53.72-4.06 3.9 1.04 5.68L10 14.4l-4.98 2.8 1.04-5.68L2 7.62l5.53-.72z'

/** قصّة واحدة لكل الأنصاف: الشكل نفسه، فمعرّف واحد يكفي ولا يتكرّر بلا داعٍ. */
const HALF_CLIP_ID = 'etra-star-half'

/**
 * نجوم التقييم — بأنصاف النجوم، لأن تقييماً مثل ٤٫٥ يُرسله صاحبه كما هو.
 *
 * النصف يُرسم بنجمة رمادية كاملة فوقها نجمة ملوّنة مقصوصة على نصفها الأيمن:
 * الشريط في صفحة عربية يمتلئ من اليمين، فالنصف المضيء هو الأقرب إلى بدايته.
 */
function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <p
      className="testimonial-card__stars"
      aria-label={`التقييم ${formatArNumber(rating, { maximumFractionDigits: 1 })} من ${formatArNumber(5)}`}
    >
      {STARS.map((star) => {
        const isHalf = star > rating && star - 0.5 <= rating
        return (
          <svg
            key={star}
            className={star <= rating ? 'is-filled' : undefined}
            viewBox="0 0 20 20"
            width={size}
            height={size}
            aria-hidden
            focusable="false"
          >
            <path d={STAR_PATH} />
            {isHalf && (
              <>
                <clipPath id={HALF_CLIP_ID}>
                  <rect x="10" y="0" width="10" height="20" />
                </clipPath>
                <path
                  className="is-filled"
                  clipPath={`url(#${HALF_CLIP_ID})`}
                  d={STAR_PATH}
                />
              </>
            )}
          </svg>
        )
      })}
    </p>
  )
}

/** «تجربة واحدة» / «تجربتان» / «١٠ تجارب» / «١١ تجربة». */
export function testimonialsCountLabel(count: number): string {
  if (count === 1) return 'تجربة واحدة'
  if (count === 2) return 'تجربتان'
  if (count >= 3 && count <= 10) return `${formatArNumber(count)} تجارب`
  return `${formatArNumber(count)} تجربة`
}

/**
 * متوسط تقييم التجارب **المنشورة هنا** — لا تقييم المنصة عامة. محسوبٌ من
 * المصفوفة نفسها فلا يسبق ما فيها ولا يتخلّف عنه، ويُقرَّب لخانة عشرية.
 */
export function testimonialsAverage(items: readonly Testimonial[]): number | null {
  if (items.length === 0) return null
  const total = items.reduce((sum, item) => sum + item.rating, 0)
  return Math.round((total / items.length) * 10) / 10
}

export function TestimonialsSummary({
  items = TESTIMONIALS,
}: {
  items?: Testimonial[]
}) {
  const average = testimonialsAverage(items)
  if (average === null) return null
  return (
    <div className="testimonials-summary">
      <strong>{formatArNumber(average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
      <div>
        <Stars rating={Math.round(average * 2) / 2} size={15} />
        <span>متوسط التقييم · {testimonialsCountLabel(items.length)}</span>
      </div>
    </div>
  )
}

export function TestimonialCard({
  testimonial,
  interactive = true,
}: {
  testimonial: Testimonial
  /** النسخة البصرية المكرّرة في الشريط لا تحمل أزراراً يصلها التركيز. */
  interactive?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const long = testimonial.quote.length > LONG_QUOTE

  return (
    <figure
      className={`testimonial-card${long && !expanded ? ' testimonial-card--clamped' : ''}`}
    >
      <div className="testimonial-card__top">
        <Stars rating={testimonial.rating} />
        <span className="testimonial-card__mark" aria-hidden>
          &#8221;
        </span>
      </div>
      <blockquote className="testimonial-card__quote">
        <p>{testimonial.quote}</p>
      </blockquote>
      {long && interactive ? (
        <button
          type="button"
          className="testimonial-card__more"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? 'عرض أقل' : 'اقرأ التجربة كاملة'}
        </button>
      ) : null}
      <figcaption className="testimonial-card__author">
        <span className="testimonial-card__monogram" aria-hidden>
          {initials(testimonial.name)}
        </span>
        <span className="testimonial-card__identity">
          <strong>{testimonial.name}</strong>
          <small>{testimonial.programme}</small>
        </span>
      </figcaption>
    </figure>
  )
}

/**
 * شريط التجارب — بطاقات متجاورة تنساب أفقياً بلا توقّف.
 *
 * الحلقة بنسختين من القائمة تتحرّكان نصف المسافة: عند اكتمال النصف تكون
 * النسخة الثانية في موضع الأولى تماماً، فتعود الحركة إلى الصفر دون قفزة.
 * النسخة الثانية `aria-hidden` وبلا أزرار — قارئ الشاشة يسمع كل تجربة مرّة.
 *
 * تتوقّف الحركة عند التمرير بالفأرة وعند وصول لوحة المفاتيح إلى داخلها،
 * وتُلغى كلياً لمن طلب تقليل الحركة — وحينها يُسحب الشريط باليد.
 */
export function Testimonials({
  items = TESTIMONIALS,
}: {
  items?: Testimonial[]
}) {
  if (items.length === 0) return null

  /**
   * النسخة الواحدة يجب أن تملأ أعرض شاشة وحدها، وإلا ظهرت فجوة تلاحق آخر
   * بطاقة — فتُكرَّر القائمة حتى ثماني بطاقات على الأقل.
   */
  const repeats = Math.ceil(8 / items.length)
  const sequence = Array.from({ length: repeats }, () => items).flat()

  return (
    <div
      className="testimonials-marquee"
      style={{
        ['--testimonials-duration' as string]: `${sequence.length * SECONDS_PER_CARD}s`,
      }}
    >
      {[0, 1].map((copy) => (
        <ul
          key={copy}
          className="testimonials-marquee__row"
          aria-hidden={copy === 1 || undefined}
        >
          {sequence.map((testimonial, index) => (
            <li key={`${copy}-${index}-${testimonial.id}`}>
              <TestimonialCard
                testimonial={testimonial}
                interactive={copy === 0 && index < items.length}
              />
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
