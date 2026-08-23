import { Link } from 'react-router-dom'
import {
  bootcampBadge,
  formatBootcampDate,
  type Bootcamp,
} from '../../lib/bootcamps'
import {
  bootcampPrimaryAction,
  formatCohortDuration,
} from '../../lib/bootcampEditorial'

type Props = {
  bootcamp: Bootcamp
  variant: 'featured' | 'supporting' | 'list'
}

function programmeStillLife(bootcamp: Bootcamp) {
  const context = `${bootcamp.course.title} ${bootcamp.course.level}`.toLowerCase()
  if (/(أمن|امن|security|cyber)/.test(context)) {
    return '/editorial/etra-security-fallback.webp'
  }
  if (/(جوال|mobile|تطبيقات)/.test(context)) {
    return '/editorial/etra-mobile-fallback.webp'
  }
  if (/(واجه|interface|design system|ui)/.test(context)) {
    return '/editorial/etra-interface-fallback.webp'
  }
  if (/(منتج|product|ux|تجربة المستخدم)/.test(context)) {
    return '/editorial/etra-product-fallback.webp'
  }
  if (/(بيانات|data|تحليل|analytics)/.test(context)) {
    return '/editorial/etra-data-fallback.webp'
  }
  return '/editorial/etra-code-fallback.webp'
}

function programmePrice(bootcamp: Bootcamp) {
  const { isFree, price } = bootcamp.course
  if (typeof price === 'string' && price.trim() === '') return 'السعر يُعلن قريباً'
  const numericPrice = Number(price)
  if (!Number.isFinite(numericPrice)) return 'السعر يُعلن قريباً'
  if (isFree || numericPrice === 0) return 'مجاني'
  return new Intl.NumberFormat('ar-SA', {
    style: 'currency',
    currency: 'SAR',
    maximumFractionDigits: 0,
  }).format(numericPrice)
}

export function BootcampProgramme({ bootcamp, variant }: Props) {
  const { course } = bootcamp
  const badge = bootcampBadge(bootcamp)
  const date = formatBootcampDate(course.startsAt)
  const action = bootcampPrimaryAction(bootcamp)

  return (
    <article
      className={`editorial-programme editorial-programme--${variant}${bootcamp.enrollmentOpen ? '' : ' editorial-programme--closed'}`}
    >
      <div className="editorial-programme__media">
        <img
          src={programmeStillLife(bootcamp)}
          alt={`مساحة عمل تقنية لمعسكر ${course.title}`}
        />
        {badge ? (
          <span
            className={`editorial-programme__badge editorial-programme__badge--${badge.tone}`}
          >
            {badge.text}
          </span>
        ) : null}
      </div>

      <div className="editorial-programme__body">
        <p className="editorial-programme__kicker">معسكر تطبيقي مباشر</p>
        <h3>{course.title}</h3>
        <p className="editorial-programme__description">
          {course.shortDescription ?? 'تفاصيل البرنامج ستُنشر قريباً.'}
        </p>

        <dl className="editorial-programme__facts">
          <div>
            <dt>البداية</dt>
            <dd>{date || 'الموعد يُعلن قريباً'}</dd>
          </div>
          <div>
            <dt>المدة</dt>
            <dd>{formatCohortDuration(bootcamp)}</dd>
          </div>
          <div>
            <dt>السعر</dt>
            <dd>{programmePrice(bootcamp)}</dd>
          </div>
          {bootcamp.seatsLeft !== null ? (
            <div>
              <dt>المقاعد المتاحة</dt>
              <dd>{bootcamp.seatsLeft.toLocaleString('ar-SA')}</dd>
            </div>
          ) : null}
        </dl>

        <Link
          className={`editorial-programme__action${bootcamp.enrollmentOpen ? '' : ' editorial-programme__action--closed'}`}
          to={`/bootcamps/${course.slug}`}
        >
          {action}
        </Link>
      </div>
    </article>
  )
}
