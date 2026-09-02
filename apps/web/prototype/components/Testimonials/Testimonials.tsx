import { TESTIMONIALS, type Testimonial } from '../../lib/testimonials'
import { formatArNumber } from '../../lib/formatAr'
import './Testimonials.css'

const STARS = [1, 2, 3, 4, 5]

/** سبع ثوانٍ لكل بطاقة: السرعة نفسها مهما طال الشريط أو قصر. */
const SECONDS_PER_CARD = 7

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

/**
 * نجوم التقييم — بأنصاف النجوم، لأن تقييماً مثل ٤٫٥ يُرسله صاحبه كما هو.
 *
 * النصف يُرسم بنجمة رمادية كاملة فوقها نجمة ملوّنة مقصوصة على نصفها الأيمن:
 * الشريط في صفحة عربية يمتلئ من اليمين، فالنصف المضيء هو الأقرب إلى بدايته.
 * القصّ داخل SVG لا يتأثّر باتجاه الصفحة، فيبقى الشكل واحداً في الحالتين.
 */
/** قصّة واحدة لكل الأنصاف: الشكل نفسه، فمعرّف واحد يكفي ولا يتكرّر بلا داعٍ. */
const HALF_CLIP_ID = 'etra-star-half'

function Stars({ rating }: { rating: Testimonial['rating'] }) {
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
            width={16}
            height={16}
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

export function TestimonialCard({ testimonial }: { testimonial: Testimonial }) {
  return (
    <figure className="testimonial-card">
      <span className="testimonial-card__mark" aria-hidden>
        &#8220;
      </span>
      <blockquote className="testimonial-card__quote">
        <p>{testimonial.quote}</p>
      </blockquote>
      <figcaption className="testimonial-card__author">
        <span className="testimonial-card__monogram" aria-hidden>
          {initials(testimonial.name)}
        </span>
        <span className="testimonial-card__identity">
          <strong>{testimonial.name}</strong>
          <small>{testimonial.programme}</small>
        </span>
        <Stars rating={testimonial.rating} />
      </figcaption>
    </figure>
  )
}

/**
 * شريط التجارب — بطاقات متجاورة تنساب أفقياً بلا توقّف.
 *
 * الشريط لا الشبكة: التجارب كثيرة، وتكديسها صفوفاً يبتلع نصف الصفحة ويدفع
 * ما بعدها بعيداً عن العين. الحركة هنا سطرٌ واحد يمرّ، فيبقى القسم بارتفاع
 * بطاقة واحدة مهما بلغ عددها.
 *
 * الحلقة بنسختين من القائمة تتحرّكان نصف المسافة: عند اكتمال النصف تكون
 * النسخة الثانية في موضع الأولى تماماً، فتعود الحركة إلى الصفر دون أن يرى
 * القارئ قفزة. النسخة الثانية `aria-hidden` — قارئ الشاشة يسمع كل تجربة
 * مرّة واحدة، ويقرأ الشريط الأصل ساكناً.
 *
 * تتوقّف الحركة عند التمرير بالفأرة وعند وصول لوحة المفاتيح إلى داخلها
 * (`:focus-within`)، وتُلغى كلياً لمن طلب تقليل الحركة — وحينها يُسحب الشريط
 * باليد.
 */
export function Testimonials({
  items = TESTIMONIALS,
}: {
  items?: Testimonial[]
}) {
  if (items.length === 0) return null

  /**
   * النسخة الواحدة يجب أن تملأ أعرض شاشة وحدها، وإلا ظهرت فجوة بيضاء تلاحق
   * آخر بطاقة. أربع تجارب على شاشة ١٨٤٠px لا تكفي، فتُكرَّر القائمة حتى
   * تبلغ ثماني بطاقات على الأقل — ثم تُنسخ النسخة مرّة أخرى لإغلاق الحلقة.
   */
  const repeats = Math.ceil(8 / items.length)
  const sequence = Array.from({ length: repeats }, () => items).flat()

  return (
    <div
      className="testimonials-marquee"
      style={{
        // كل بطاقة تأخذ نصيبها الثابت من الزمن مهما تغيّر عددها.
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
              <TestimonialCard testimonial={testimonial} />
            </li>
          ))}
        </ul>
      ))}
    </div>
  )
}
