import { Link } from 'react-router-dom'
import { type Bootcamp } from '../../lib/bootcamps'
import { selectEditorialBootcamps } from '../../lib/bootcampEditorial'
import { useBackendResource } from '../../lib/useBackendResource'
import { BootcampProgramme } from './BootcampProgramme'
import { BootcampResourceState } from './BootcampResourceState'
import { EditorialDerivedState } from './EditorialDerivedState'
import './landing-editorial.css'

type PublicCourse = {
  id: string
  title: string
  slug: string
  shortDescription: string | null
  price: string | number
  isFree: boolean
  level: string
  durationMinutes: number
  category?: { name: string | null } | null
}

type PublicCoursePage = {
  items: PublicCourse[]
  total: number
}

type EditorialMentor = {
  id: string
  fullName: string
  programmes: string[]
}

const NO_BOOTCAMPS: Bootcamp[] = []
const EMPTY_COURSE_PAGE: PublicCoursePage = { items: [], total: 0 }
const isEmptyBootcamps = (rows: Bootcamp[]) => rows.length === 0
const isEmptyCourses = (page: PublicCoursePage) => page.items.length === 0

const learningSteps = [
  {
    number: '01',
    title: 'اختر مسارك',
    description: 'ابدأ من هدف واضح وبرنامج يناسب مستواك ووقتك.',
  },
  {
    number: '02',
    title: 'تعلّم مباشرة',
    description: 'تعلّم ضمن دفعة صغيرة في جلسات يقودها ممارس.',
  },
  {
    number: '03',
    title: 'ابنِ مشروعك',
    description: 'حوّل المعرفة إلى منتج قابل للعرض والمراجعة.',
  },
  {
    number: '04',
    title: 'شارك إنجازك',
    description: 'وثّق ما بنيته واتخذ خطوتك التالية بثقة.',
  },
] as const

const LEVEL_LABELS: Record<string, string> = {
  BEGINNER: 'مبتدئ',
  INTERMEDIATE: 'متوسط',
  ADVANCED: 'متقدم',
}

function successful(status: string) {
  return status === 'success' || status === 'empty'
}

function uniqueCategories(courses: PublicCourse[]) {
  return Array.from(
    new Set(
      courses
        .map((course) => course.category?.name?.trim())
        .filter((name): name is string => Boolean(name)),
    ),
  )
}

function uniqueMentors(bootcamps: Bootcamp[]): EditorialMentor[] {
  const mentors = new Map<string, EditorialMentor>()

  for (const bootcamp of bootcamps) {
    const mentor = bootcamp.mentor
    if (!mentor) continue
    const current = mentors.get(mentor.id)
    if (current) {
      if (!current.programmes.includes(bootcamp.course.title)) {
        current.programmes.push(bootcamp.course.title)
      }
      continue
    }
    mentors.set(mentor.id, {
      id: mentor.id,
      fullName: mentor.fullName,
      programmes: [bootcamp.course.title],
    })
  }

  return Array.from(mentors.values())
}

function mentorInitials(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  return parts.slice(0, 2).map((part) => part[0]).join('') || 'إ'
}

function courseFallback(course: PublicCourse) {
  const context = `${course.category?.name ?? ''} ${course.level}`.toLowerCase()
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

function courseDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return 'المدة تُعلن قريباً'
  if (minutes < 60) return `${minutes.toLocaleString('ar-SA')} دقيقة`
  const hours = Math.round((minutes / 60) * 10) / 10
  return `${hours.toLocaleString('ar-SA')} ساعة`
}

function coursePrice(course: PublicCourse) {
  if (course.isFree || Number(course.price) === 0) return 'مجاني'
  const price = Number(course.price)
  if (!Number.isFinite(price)) return 'السعر يُعلن قريباً'
  return new Intl.NumberFormat('ar-SA', {
    style: 'currency',
    currency: 'SAR',
    maximumFractionDigits: 0,
  }).format(price)
}

function CourseResourceState({
  status,
  error,
  onRetry,
}: {
  status: 'loading' | 'empty' | 'error'
  error?: string | null
  onRetry: () => void
}) {
  if (status === 'loading') {
    return (
      <div
        className="editorial-course-state editorial-course-state--loading"
        aria-label="جارٍ تحميل الدورات"
        aria-live="polite"
      >
        {[0, 1, 2].map((item) => (
          <span key={item} aria-hidden />
        ))}
      </div>
    )
  }

  if (status === 'empty') {
    return (
      <p className="editorial-course-state" role="status">
        لا توجد دورات منشورة الآن — ستظهر البرامج هنا فور اعتمادها.
      </p>
    )
  }

  return (
    <div className="editorial-course-state editorial-course-state--error" role="alert">
      <p>{error ?? 'تعذّر تحميل الدورات. حاول مجدداً.'}</p>
      <button type="button" onClick={onRetry}>
        إعادة المحاولة
      </button>
    </div>
  )
}

export function LandingPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: '/courses/bootcamps',
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: 'تعذّر تحميل المعسكرات. حاول مجدداً.',
  })
  const courses = useBackendResource<PublicCoursePage>({
    path: '/courses?pageSize=24',
    initial: EMPTY_COURSE_PAGE,
    auth: false,
    isEmpty: isEmptyCourses,
    errorMessage: 'تعذّر تحميل الدورات. حاول مجدداً.',
  })
  const { featured, supporting } = selectEditorialBootcamps(bootcamps.data)
  const categories = uniqueCategories(courses.data.items)
  const mentors = uniqueMentors(bootcamps.data)
  const bootcampDataReady = successful(bootcamps.status)
  const courseDataReady = successful(courses.status)

  return (
    <div className="editorial-landing">
      <section className="editorial-intro" aria-labelledby="etra-intro-title">
        <div className="editorial-intro__grid editorial-frame">
          <div className="editorial-intro__copy">
            <p className="editorial-index">01 / عن إترا</p>
            <p className="editorial-intro__eyebrow">منصة سعودية · تعلّم يقود إلى عمل حقيقي</p>
            <h1 id="etra-intro-title" className="editorial-intro__title">
              تعلّم التقنية بمسار واضح، وابنِ منتجًا حقيقيًا.
            </h1>
            <p className="editorial-intro__definition">
              مسارات عملية مبنية على مشاريع حقيقية، بإشراف خبراء ممارسين من
              السوق السعودي، ومراجعة دقيقة لما تبنيه في كل خطوة.
            </p>
            <div className="editorial-actions">
              <Link className="editorial-button editorial-button--primary" to="/bootcamps">
                ابدأ مسارك
              </Link>
              <Link className="editorial-button editorial-button--secondary" to="/about">
                كيف تعمل المنصة؟
              </Link>
            </div>
            <ul className="editorial-manifesto" aria-label="أسلوب التعلّم في إترا">
              <li><span>01</span> تعلّم مباشر</li>
              <li><span>02</span> مراجعة من المرشد</li>
              <li><span>03</span> مشروع تطبيقي</li>
            </ul>
          </div>

          <figure className="editorial-intro__media">
            <img
              src="/editorial/etra-workshop-hero.webp"
              alt="مساحة عمل تقنية تضم شاشات برمجية ومخططات منتجات بلا أشخاص"
            />
            <figcaption>مساحة للعمل، التجريب، وبناء المنتج.</figcaption>
          </figure>
        </div>
      </section>

      <section className="editorial-bootcamps" aria-labelledby="home-bootcamps-title">
        <div className="editorial-frame editorial-section-head">
          <p className="editorial-index">02 / المعسكرات القادمة</p>
          <div>
            <h2 id="home-bootcamps-title">المعسكرات القادمة</h2>
            <p>دفعات مباشرة بمواعيد ومقاعد منشورة من المنصة.</p>
          </div>
          <Link to="/bootcamps" className="editorial-text-link">كل المعسكرات ←</Link>
        </div>

        <div className="editorial-frame">
          {bootcamps.status === 'success' && featured ? (
            <div
              className={`editorial-bootcamps__grid${supporting.length ? '' : ' editorial-bootcamps__grid--solo'}`}
            >
              <BootcampProgramme bootcamp={featured} variant="featured" />
              {supporting.length ? (
                <div className="editorial-bootcamps__supporting">
                  {supporting.map((bootcamp) => (
                    <BootcampProgramme
                      key={bootcamp.course.id}
                      bootcamp={bootcamp}
                      variant="supporting"
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <BootcampResourceState
              status={bootcamps.status === 'success' ? 'empty' : bootcamps.status}
              error={bootcamps.error}
              onRetry={bootcamps.retry}
            />
          )}
        </div>
      </section>

      <section className="editorial-live" aria-labelledby="editorial-live-title">
        <div className="editorial-frame">
          <div className="editorial-section-head editorial-section-head--compact">
            <p className="editorial-index">المؤشرات الحية</p>
            <h2 id="editorial-live-title">بيانات منشورة، بلا أرقام تقديرية</h2>
          </div>
          <dl className="editorial-live__grid">
            <div>
              <dt>المعسكرات المنشورة</dt>
              <dd>{bootcampDataReady ? bootcamps.data.length.toLocaleString('ar-SA') : '—'}</dd>
              <small>{bootcampDataReady ? 'من الواجهة العامة' : 'بانتظار البيانات'}</small>
            </div>
            <div>
              <dt>الدورات المتاحة</dt>
              <dd>{courseDataReady ? courses.data.total.toLocaleString('ar-SA') : '—'}</dd>
              <small>{courseDataReady ? 'إجمالي الكتالوج المنشور' : 'بانتظار البيانات'}</small>
            </div>
            <div>
              <dt>المرشدون المنشورون</dt>
              <dd>{bootcampDataReady ? mentors.length.toLocaleString('ar-SA') : '—'}</dd>
              <small>{bootcampDataReady ? 'سجلات فريدة في المعسكرات' : 'بانتظار البيانات'}</small>
            </div>
            <div className="editorial-live__unavailable">
              <dt>حجم المجتمع</dt>
              <dd>غير متاح</dd>
              <small>لا يتوفر إجمالي عام موثّق</small>
            </div>
          </dl>
        </div>
      </section>

      <section className="editorial-tracks" aria-labelledby="editorial-tracks-title">
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">03 / المسارات الاحترافية</p>
            <div>
              <h2 id="editorial-tracks-title">المسارات الاحترافية</h2>
              <p>مجالات مستخرجة من تصنيفات الدورات المنشورة حالياً.</p>
            </div>
            <Link to="/store/products" className="editorial-text-link">عرض الكتالوج ←</Link>
          </div>
          <EditorialDerivedState
            status={courses.status}
            subject="tracks"
            error={courses.error}
            onRetry={courses.retry}
            hasContent={categories.length > 0}
            emptyCopy="نجهّز تصنيفات المسارات من الدورات المنشورة — ستظهر هنا فور توفرها."
          >
            <ol className="editorial-tracks__grid">
              {categories.map((category, index) => (
                <li key={category}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <strong>{category}</strong>
                  <Link to="/store/products">استكشف المجال</Link>
                </li>
              ))}
            </ol>
          </EditorialDerivedState>
        </div>
      </section>

      <section className="editorial-learning" aria-labelledby="editorial-learning-title">
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">04 / كيف نتعلّم في إترا؟</p>
            <div>
              <h2 id="editorial-learning-title">كيف نتعلّم في إترا؟</h2>
              <p>أربع خطوات واضحة من الاختيار إلى مشاركة الإنجاز.</p>
            </div>
          </div>
          <ol className="editorial-learning__steps">
            {learningSteps.map((step) => (
              <li key={step.number}>
                <span>{step.number}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="editorial-catalogue" aria-labelledby="editorial-catalogue-title">
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">05 / الدورات والمعسكرات</p>
            <div>
              <h2 id="editorial-catalogue-title">الدورات والمعسكرات</h2>
              <p>برامج منشورة بتفاصيلها الفعلية من السعر والمدة إلى حالة المقاعد.</p>
            </div>
            <Link to="/store/products" className="editorial-text-link">عرض كل الدورات ←</Link>
          </div>

          <div className="editorial-catalogue__group">
            <h3>المعسكرات المنشورة</h3>
            {bootcamps.status === 'success' ? (
              <div className="editorial-catalogue__bootcamps">
                {bootcamps.data.map((bootcamp) => (
                  <BootcampProgramme
                    key={bootcamp.course.id}
                    bootcamp={bootcamp}
                    variant="list"
                  />
                ))}
              </div>
            ) : (
              <BootcampResourceState
                status={bootcamps.status}
                error={bootcamps.error}
                onRetry={bootcamps.retry}
              />
            )}
          </div>

          <div className="editorial-catalogue__group">
            <h3>الدورات المنشورة</h3>
            {courses.status === 'success' ? (
              <div className="editorial-courses__grid">
                {courses.data.items.slice(0, 6).map((course) => (
                  <article key={course.id} className="editorial-course-card">
                    <Link to={`/courses/${course.slug}`} className="editorial-course-card__media">
                      <img
                        src={courseFallback(course)}
                        alt={`مشهد تقني لدورة ${course.title}`}
                      />
                    </Link>
                    <div className="editorial-course-card__body">
                      <p>{course.category?.name ?? 'دورة تقنية'}</p>
                      <h4><Link to={`/courses/${course.slug}`}>{course.title}</Link></h4>
                      <p className="editorial-course-card__description">
                        {course.shortDescription ?? 'تفاصيل الدورة ستُنشر قريباً.'}
                      </p>
                      <dl>
                        <div><dt>المستوى</dt><dd>{LEVEL_LABELS[course.level] ?? course.level}</dd></div>
                        <div><dt>المدة</dt><dd>{courseDuration(course.durationMinutes)}</dd></div>
                      </dl>
                      <strong>{coursePrice(course)}</strong>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <CourseResourceState
                status={courses.status}
                error={courses.error}
                onRetry={courses.retry}
              />
            )}
          </div>
        </div>
      </section>

      <section className="editorial-mentors" aria-labelledby="editorial-mentors-title">
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">06 / مرشدين ممارسين</p>
            <div>
              <h2 id="editorial-mentors-title">تعلّم مع مرشدين ممارسين</h2>
              <p>أسماء منشورة مع معسكراتها الحالية، من دون صور شخصية أو ملفات وهمية.</p>
            </div>
            <Link to="/mentor-join" className="editorial-text-link">انضم كمرشد ←</Link>
          </div>
          <EditorialDerivedState
            status={bootcamps.status}
            subject="mentors"
            error={bootcamps.error}
            onRetry={bootcamps.retry}
            hasContent={mentors.length > 0}
            emptyCopy="لا توجد ملفات مرشدين منشورة ضمن المعسكرات الحالية."
          >
            <div className="editorial-mentors__grid">
              {mentors.map((mentor) => (
                <article key={mentor.id}>
                  <span className="editorial-mentor__initials" aria-hidden>
                    {mentorInitials(mentor.fullName)}
                  </span>
                  <div>
                    <h3>{mentor.fullName}</h3>
                    <p>إرشاد تطبيقي في {mentor.programmes.join('، ')}</p>
                  </div>
                </article>
              ))}
            </div>
          </EditorialDerivedState>
        </div>
      </section>

      <section className="editorial-companies" aria-labelledby="editorial-companies-title">
        <div className="editorial-frame editorial-companies__grid">
          <p className="editorial-index">07 / إترا للشركات</p>
          <div>
            <h2 id="editorial-companies-title">إترا للشركات</h2>
            <p>
              برامج تطبيقية تصمم حول احتياج فريقك، من تشخيص المهارات إلى بناء
              مشروع يرتبط بسياق العمل.
            </p>
          </div>
          <Link className="editorial-button editorial-button--light" to="/project-consulting-gate">
            ناقش احتياج فريقك
          </Link>
        </div>
      </section>

      <section className="editorial-reviews" aria-labelledby="editorial-reviews-title">
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">08 / تجارب متعلمي إترا</p>
            <div>
              <h2 id="editorial-reviews-title">تجارب متعلمي إترا</h2>
              <p>لا ننشر اقتباساً أو تقييماً قبل التحقق من مصدره.</p>
            </div>
          </div>
          <div className="editorial-reviews__empty" role="status">
            <span aria-hidden>“</span>
            <p>سننشر تجارب موثقة هنا فور اعتمادها</p>
          </div>
        </div>
      </section>

      <section className="editorial-closing" aria-labelledby="editorial-closing-title">
        <div className="editorial-frame editorial-closing__grid">
          <p className="editorial-index">09 / خطوتك التالية</p>
          <div>
            <h2 id="editorial-closing-title">جاهز تبدأ رحلتك التقنية؟</h2>
            <p>اختر معسكراً منشوراً وابدأ ببناء شيء تستطيع عرضه بثقة.</p>
          </div>
          <Link className="editorial-button editorial-button--primary" to="/bootcamps">
            استكشف المعسكرات
          </Link>
        </div>
      </section>
    </div>
  )
}
