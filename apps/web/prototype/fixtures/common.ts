import { formatArCurrency, formatArNumber, formatArPercent } from '../lib/formatAr'

export type PrototypeCourse = {
  id: string
  /** المعرّف النصّي في الرابط العام `/courses/:slug` — مصدره الباكند. */
  slug: string
  domain: string
  title: string
  instructor: string
  price: string
  rating: string
  ratingValue: number
  reviews: string
  progress: number
  filterKey: 'mentoring' | 'bootcamp' | 'workshop' | 'bit'
  cardBadge: string
  org: string
  visualTitle: string
  gradient: 'a' | 'b' | 'c' | 'd'
  discountPct?: number
  priceSar: number
  durationHours: number
  durationLabel: string
  summary: string
  detailBullets: string[]
}

export const sampleCourses: PrototypeCourse[] = []

export const domains: Array<{ name: string; desc: string }> = []

export const statsLanding: Array<{ value: string; label: string; prefix?: string }> = [
  { value: '0', label: 'دورة منشورة', prefix: '' },
  { value: '0', label: 'مقال منشور', prefix: '' },
  { value: '4', label: 'أدوار مفعلة', prefix: '' },
  { value: '1', label: 'بوابة دفع', prefix: '' },
]

export const trustLine = 'البيانات المعروضة مرتبطة بالباكند'

export function replaceCourses(courses: PrototypeCourse[]) {
  sampleCourses.splice(0, sampleCourses.length, ...courses)

  const nextDomains = Array.from(new Set(courses.map((course) => course.domain))).map((name) => ({
    name,
    desc: `مسار ${name} في منصة إترا`,
  }))
  domains.splice(0, domains.length, ...nextDomains)

  statsLanding[0] = {
    value: formatArNumber(courses.length),
    label: 'دورة منشورة',
    prefix: '',
  }
}

export function setPublishedBlogCount(count: number) {
  statsLanding[1] = {
    value: formatArNumber(count),
    label: 'مقال منشور',
    prefix: '',
  }
}

export { formatArCurrency, formatArNumber, formatArPercent }
