import { useState } from 'react'
import { BadgeCheck, ChevronDown, Quote, ShieldCheck, Star } from 'lucide-react'
import type { Bootcamp, BootcampReview } from '../../lib/bootcamps'
import { formatArNumber } from '../../lib/formatAr'
import './BootcampReviews.css'

/** ما يظهر قبل «عرض كل الآراء». */
const INITIAL_VISIBLE = 4
/** فوق هذا الطول يُطوى النص: رأي واحد طويل لا يدفع البقية خارج الشاشة. */
const CLAMP_FROM = 220

/** وصف النجوم كما يُقرأ عن «التجربة» — محلي كي لا تُحمَّل شيفرة الاستبيان في الصفحة العامة. */
const RATING_WORD = ['', 'تجربة ضعيفة', 'تجربة مقبولة', 'تجربة جيدة', 'تجربة جيدة جداً', 'تجربة ممتازة'] as const

/** ألوان الحرف الأول: ثابتة لكل اسم، فلا يتبدّل لون الخرّيج بين زيارة وأخرى. */
const AVATAR_TONES = 6

function toneFor(name: string): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0
  return hash % AVATAR_TONES
}

function writtenOn(iso: string): string | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('ar-SA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Riyadh',
    calendar: 'gregory',
    numberingSystem: 'arab',
  }).format(date)
}

function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const filled = Math.min(5, Math.max(0, Math.round(value)))
  return (
    <span className="bp-reviews__stars" role="img" aria-label={`${formatArNumber(filled)} من ٥ نجوم`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star key={star} aria-hidden size={size} strokeWidth={1.5} className={star <= filled ? 'is-on' : undefined} />
      ))}
    </span>
  )
}

function ReviewCard({ review }: { review: BootcampReview }) {
  const long = review.text.length > CLAMP_FROM
  const [open, setOpen] = useState(false)
  const date = writtenOn(review.writtenAt)
  const initial = [...review.name][0] ?? '؟'
  const rating = Math.min(5, Math.max(1, Math.round(review.rating)))

  return (
    <li className="bp-review">
      <article>
        <header className="bp-review__author">
          <span className={`bp-review__avatar bp-review__avatar--${toneFor(review.name)}`} aria-hidden>{initial}</span>
          <span className="bp-review__who">
            <strong>{review.name}</strong>
            <span className="bp-review__verified">
              <BadgeCheck aria-hidden size={15} strokeWidth={2} />
              خرّيج المعسكر
            </span>
          </span>
          <Quote className="bp-review__mark" aria-hidden size={28} strokeWidth={1.5} />
        </header>

        <div className="bp-review__rating">
          <Stars value={rating} />
          <span>{RATING_WORD[rating]}</span>
        </div>

        {/* `blockquote` لأنه كلام الخرّيج بنصّه؛ لا يُحرَّر ولا يُختصر في الخادم. */}
        <blockquote className={`bp-review__text${long && !open ? ' is-clamped' : ''}`}>{review.text}</blockquote>

        <footer className="bp-review__foot">
          {date ? <time dateTime={review.writtenAt}>{date}</time> : <span />}
          {long ? (
            <button type="button" className="bp-review__more" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? 'عرض أقل' : 'اقرأ المزيد'}
            </button>
          ) : null}
        </footer>
      </article>
    </li>
  )
}

export type BootcampReviewsProps = {
  reviews: BootcampReview[]
  total?: number
  rating?: Bootcamp['rating']
}

/**
 * آراء الخرّيجين في صفحة المعسكر العامة.
 *
 * كل رأي هنا كتبه صاحبه للنشر ووافق على ظهور اسمه الأول، ثم اعتمده الأدمن.
 * لوحة الملخّص تعرض التقييم المجمَّع من الخادم وحده — لا يُحسب متوسط من
 * الآراء المعتمدة لأنها عيّنة مختارة. المكوّن لا يُصيَّر بلا آراء.
 */
export function BootcampReviews({ reviews, total, rating }: BootcampReviewsProps) {
  const [showAll, setShowAll] = useState(false)
  if (reviews.length === 0) return null
  const visible = showAll ? reviews : reviews.slice(0, INITIAL_VISIBLE)
  const count = Math.max(total ?? 0, reviews.length)
  const hidden = reviews.length - visible.length

  return (
    <section className="bp-section bp-reviews" aria-labelledby="bootcamp-reviews-title">
      <div className="bp-reviews__intro">
        <h2 id="bootcamp-reviews-title">آراء الخرّيجين</h2>
        <p>تجارب كتبها من أتمّوا هذا المعسكر بأنفسهم.</p>
      </div>

      <div className={`bp-reviews__overview${rating ? '' : ' bp-reviews__overview--plain'}`}>
        {rating ? (
          <div className="bp-reviews__score">
            <strong>{formatArNumber(rating.average, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
            <span className="bp-reviews__score-meta">
              <Stars value={rating.average} size={18} />
              <span>من {formatArNumber(rating.count)} تقييماً لخرّيجي المعسكر</span>
            </span>
          </div>
        ) : null}
        <ul className="bp-reviews__facts">
          {rating && rating.skillsFullyPercent >= 50 ? (
            <li>
              <strong>{formatArNumber(rating.skillsFullyPercent)}٪</strong>
              <span>قالوا إن المعسكر بنى مهاراتهم العملية تماماً</span>
            </li>
          ) : null}
          <li>
            <strong>{formatArNumber(count)}</strong>
            <span>{count === 1 ? 'رأي منشور' : 'آراء منشورة'} من خرّيجي المعسكر</span>
          </li>
          <li className="bp-reviews__trust">
            <ShieldCheck aria-hidden size={20} strokeWidth={1.8} />
            <span>تُنشر بموافقة أصحابها وبعد مراجعة فريق إترا، ولا يكتبها إلا من أتمّ المعسكر.</span>
          </li>
        </ul>
      </div>

      {/* أعمدة لا صفوف: بطاقة طويلة أو مفتوحة لا تترك فراغاً بجانب جارتها. */}
      <ul className="bp-reviews__grid">
        {visible.map((review) => <ReviewCard key={review.id} review={review} />)}
      </ul>

      {hidden > 0 ? (
        <button type="button" className="bp-reviews__all" onClick={() => setShowAll(true)}>
          عرض كل الآراء ({formatArNumber(reviews.length)})
          <ChevronDown aria-hidden size={18} strokeWidth={2} />
        </button>
      ) : null}
      {showAll && count > reviews.length ? (
        <p className="bp-reviews__note">نعرض أحدث {formatArNumber(reviews.length)} رأياً من {formatArNumber(count)}.</p>
      ) : null}
    </section>
  )
}
