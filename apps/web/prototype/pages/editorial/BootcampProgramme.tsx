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
          src={course.thumbnailUrl ?? '/editorial/etra-workshop-fallback.webp'}
          alt={`مساحة عمل تقنية لمعسكر ${course.title}`}
          onError={(event) => {
            event.currentTarget.onerror = null
            event.currentTarget.src = '/editorial/etra-code-fallback.webp'
          }}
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
