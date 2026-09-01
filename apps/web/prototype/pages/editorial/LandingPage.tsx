import { Link } from "react-router-dom";
import { Logo3D } from "../../components/Logo3D/Logo3D";
import { SaudiRiyalAmount } from "../../components/SaudiRiyalAmount/SaudiRiyalAmount";
import { Testimonials } from "../../components/Testimonials/Testimonials";
import { type Bootcamp } from "../../lib/bootcamps";
import type { ResourceState } from "../../lib/backendResource";
import { newestPublishedId } from "../../lib/productCatalogue";
import { useBackendResource } from "../../lib/useBackendResource";
import { CampGridSkeleton } from "../../components/CampCard/CampCardSkeleton";
import { BootcampCatalogue } from "../bootcampScreens";
import { BootcampResourceState } from "./BootcampResourceState";
import { EditorialDerivedState } from "./EditorialDerivedState";
import { FEATURED_MENTORS, normalizeMentorName } from "./featuredMentors";
import "./landing-editorial.css";

type PublicCourse = {
  id: string;
  title: string;
  slug: string;
  shortDescription: string | null;
  price: string | number;
  isFree: boolean;
  level: string;
  durationMinutes: number;
  category?: { name: string | null } | null;
};

type PublicCoursePage = {
  items: PublicCourse[];
  total: number;
};

type EditorialMentor = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
};

const NO_BOOTCAMPS: Bootcamp[] = [];
const EMPTY_COURSE_PAGE: PublicCoursePage = { items: [], total: 0 };
const isEmptyBootcamps = (rows: Bootcamp[]) => rows.length === 0;
const isEmptyCourses = (page: PublicCoursePage) => page.items.length === 0;

const LEVEL_LABELS: Record<string, string> = {
  BEGINNER: "مبتدئ",
  INTERMEDIATE: "متوسط",
  ADVANCED: "متقدم",
};

export function uniqueMentors(bootcamps: Bootcamp[]): EditorialMentor[] {
  const mentors = new Map<string, EditorialMentor>();

  for (const bootcamp of bootcamps) {
    const mentor = bootcamp.mentor;
    if (!mentor) continue;
    // الارتباط بمعسكر منشور ليس قراراً بعرض الوجه. لا يُسرد إلا من نشره
    // الأدمن من لوحة «ملفّات المرشدين».
    if (mentor.publishedOnLanding !== true) continue;
    // المعسكر مصدرُ العثور على المرشد لا صفةٌ تُعرض عنه: البطاقة تعرّف
    // بالشخص — اسماً وصورة ونبذة — ولا تنسبه إلى برنامج بعينه.
    if (mentors.has(mentor.id)) continue;
    mentors.set(mentor.id, {
      id: mentor.id,
      fullName: mentor.fullName,
      avatarUrl: mentor.avatarUrl ?? null,
      bio: mentor.bio ?? null,
    });
  }

  return Array.from(mentors.values());
}

/**
 * مرشدو الصفحة: من عرّفتهم الواجهة، ومن نشره الأدمن من الخادم.
 *
 * الترتيب مقصود — الثابتون أوّلاً لأنهم لا يعتمدون على شبكة. والمطابقة
 * بالاسم المُوحَّد تمنع ازدواج الوجه لو صار للمعرَّف هنا حسابٌ منشور
 * لاحقاً؛ عندها تفوز نسخة الخادم لأنها هي التي يحرّرها الأدمن.
 */
export function landingMentors(bootcamps: Bootcamp[]): EditorialMentor[] {
  const fromBackend = uniqueMentors(bootcamps);
  const claimed = new Set(
    fromBackend.map((mentor) => normalizeMentorName(mentor.fullName)),
  );

  const featured = FEATURED_MENTORS.filter(
    (mentor) => !claimed.has(normalizeMentorName(mentor.fullName)),
  ).map((mentor) => ({
    id: mentor.id,
    fullName: mentor.fullName,
    avatarUrl: mentor.avatarUrl,
    bio: mentor.bio,
  }));

  return [...featured, ...fromBackend];
}

function mentorInitials(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((part) => part[0])
      .join("") || "إ"
  );
}

function courseFallback(course: PublicCourse) {
  const context =
    `${course.category?.name ?? ""} ${course.level}`.toLowerCase();
  if (/(أمن|امن|security|cyber)/.test(context)) {
    return "/editorial/etra-security-fallback.webp";
  }
  if (/(جوال|mobile|تطبيقات)/.test(context)) {
    return "/editorial/etra-mobile-fallback.webp";
  }
  if (/(واجه|interface|design system|ui)/.test(context)) {
    return "/editorial/etra-interface-fallback.webp";
  }
  if (/(منتج|product|ux|تجربة المستخدم)/.test(context)) {
    return "/editorial/etra-product-fallback.webp";
  }
  if (/(بيانات|data|تحليل|analytics)/.test(context)) {
    return "/editorial/etra-data-fallback.webp";
  }
  return "/editorial/etra-code-fallback.webp";
}

function courseDuration(minutes: number) {
  if (!Number.isFinite(minutes) || minutes <= 0) return "المدة تُعلن قريباً";
  if (minutes < 60) return `${minutes.toLocaleString("ar-SA")} دقيقة`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours.toLocaleString("ar-SA")} ساعة`;
}

function coursePrice(course: PublicCourse) {
  if (course.isFree || Number(course.price) === 0)
    return <SaudiRiyalAmount amount={0} fractionDigits={0} />;
  const price = Number(course.price);
  if (!Number.isFinite(price)) return "السعر يُعلن قريباً";
  return <SaudiRiyalAmount amount={price} fractionDigits={0} />;
}

function CourseResourceState({
  status,
  error,
  onRetry,
}: {
  status: Exclude<ResourceState<unknown>["status"], "success">;
  error?: string | null;
  onRetry: () => void;
}) {
  if (status === "loading") {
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
    );
  }

  if (status === "empty") {
    return (
      <p className="editorial-course-state" role="status">
        لا توجد دورات منشورة الآن — ستظهر البرامج هنا فور اعتمادها.
      </p>
    );
  }

  return (
    <div
      className="editorial-course-state editorial-course-state--error"
      role="alert"
    >
      <p>{error ?? "تعذّر تحميل الدورات. حاول مجدداً."}</p>
      <button type="button" onClick={onRetry}>
        إعادة المحاولة
      </button>
    </div>
  );
}

export function LandingPage() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps",
    initial: NO_BOOTCAMPS,
    auth: false,
    isEmpty: isEmptyBootcamps,
    errorMessage: "تعذّر تحميل المعسكرات. حاول مجدداً.",
  });
  const courses = useBackendResource<PublicCoursePage>({
    path: "/courses?pageSize=24",
    initial: EMPTY_COURSE_PAGE,
    auth: false,
    isEmpty: isEmptyCourses,
    errorMessage: "تعذّر تحميل الدورات. حاول مجدداً.",
  });
  const mentors = landingMentors(bootcamps.data);
  // المرشدون المعرَّفون في الواجهة لا يمرّون بالشبكة، فلا يُخفيهم تعثّر طلب
  // المعسكرات ولا انتظاره. حالة القسم تتبع مصدره الفعلي: ما دامت فيه بطاقة
  // ثابتة فهو جاهز، وإلا فهو رهن الطلب الذي يجلب مرشدي الخادم وحدهم.
  const mentorsStatus =
    FEATURED_MENTORS.length > 0 ? "success" : bootcamps.status;
  const newestId = newestPublishedId(
    bootcamps.data.map(({ course }) => ({
      id: course.id,
      createdAt: course.createdAt,
    })),
  );

  return (
    <div className="editorial-landing">
      <section className="editorial-intro" aria-labelledby="etra-intro-title">
        <div className="editorial-intro__grid editorial-frame">
          <div className="editorial-intro__copy">
            {/* تسميات `editorial-index` تصنيفية لا رقمية: كان الترقيم يعرض
                ٠١ ثم ٠٢ ثم ٠٥ ثم ٠٦ ثم ٠٨ بعد حذف أقسام ولم يُعَد ترتيبه،
                فتظهر فجوات في تخطيط مرقَّم عمداً. والعنصر يبقى لأنه العمود
                الأول في شبكة `editorial-section-head`. */}
            <p className="editorial-index">عن إترا</p>
            <p className="editorial-intro__eyebrow">
              منصة سعودية للتعلّم التقني
            </p>
            <h1 id="etra-intro-title" className="editorial-intro__title">
              ستّ طرق لتتعلّم التقنية، ومسار واحد يجمعها.
            </h1>
            <p className="editorial-intro__definition">
              دورات مسجّلة، ومعسكرات مباشرة، وورش مركّزة، وجلسات إرشاد، وملخّصات
              «إترا Bit». تختار ما يناسب وقتك ومستواك، وتتابع تقدّمك من لوحة
              واحدة.
            </p>
            <div className="editorial-actions">
              <Link
                className="editorial-button editorial-button--primary"
                to="/store/products"
              >
                استعرض البرامج
              </Link>
              <Link
                className="editorial-button editorial-button--secondary"
                to="/about"
              >
                عن إترا
              </Link>
            </div>
          </div>

          {/*
            الشعار مجسَّماً بدل الإنفوجرافيك: متجهّه فيبقى حادّاً في كل مقاس،
            وببضعة كيلوبايت بدل صورة تُحمَّل — فلم يعد للهيرو عنصر LCP ثقيل.
          */}
          <div className="editorial-intro__media">
            <Logo3D />
          </div>
        </div>
      </section>

      <section
        className="editorial-bootcamps"
        aria-labelledby="home-bootcamps-title"
      >
        <div className="editorial-frame editorial-section-head">
          <p className="editorial-index">المعسكرات</p>
          <div>
            <h2 id="home-bootcamps-title">المعسكرات القادمة</h2>
            {/*
              الجملة السابقة («دفعات مباشرة بمواعيد ومقاعد منشورة من المنصة»)
              كانت تصف آلية العرض لا قيمة المعسكر: «منشورة من المنصة» شأن
              إداري لا يعني القارئ، و«دفعات» لفظ إداريّ آخر. والجملة هنا
              تقول ما يخرج به: مهارة مطبَّقة ومشروع مكتمل.
            */}
            <p>
              دفعة محدودة تجتمع بمواعيد معلنة، وتطبيق عملي يتبع كل جلسة، ومشروع
              يكتمل بمراجعة مرشد ممارس.
            </p>
          </div>
          <Link to="/bootcamps" className="editorial-text-link">
            كل المعسكرات ←
          </Link>
        </div>

        <div className="editorial-frame">
          {/*
            نفس مسار `/bootcamps` لا نسخةٌ ثانية منه.
            كانت الرئيسية تعرض شبكةً ساكنة ببطاقتين مختارتين سلفاً: بلا
            توسّع عند المرور، ولا أسهم، ولا عدّاد موضع — ولا وصول إلى ما
            بعد الثالث. فمعسكر مُضاف اليوم قد لا يظهر على أهمّ صفحة في
            الموقع. و`BootcampCatalogue` مكوّن مستقلّ أصلاً، فاستعماله هنا
            يجعل الشاشتين تتحسّنان معاً بدل نسختين تتباعدان.
          */}
          {bootcamps.status === "success" && bootcamps.data.length ? (
            <BootcampCatalogue
              bootcamps={bootcamps.data}
              newestId={newestId}
            />
          ) : bootcamps.status === "loading" ? (
            <CampGridSkeleton />
          ) : (
            <BootcampResourceState
              status={
                bootcamps.status === "success" ? "empty" : bootcamps.status
              }
              error={bootcamps.error}
              onRetry={bootcamps.retry}
            />
          )}
        </div>
      </section>

      <section
        className="editorial-catalogue"
        aria-labelledby="editorial-catalogue-title"
      >
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">البرامج</p>
            <div>
              <h2 id="editorial-catalogue-title">البرامج المنشورة</h2>
              <p>
                برامج منشورة بتفاصيلها الفعلية من السعر والمدة إلى حالة المقاعد.
              </p>
            </div>
            <Link to="/store/products" className="editorial-text-link">
              استعرض المتجر ←
            </Link>
          </div>

          {/*
            كان هنا «المعسكرات المنشورة» يعرض القائمة نفسها التي يعرضها قسم
            «المعسكرات القادمة» أعلاه — المعسكرات نفسها مرّتين في صفحة واحدة.
            كان الاختلاف البصري بين الصيغتين يواريه؛ وبعد توحيد البطاقة صار
            التكرار ظاهراً. القسم الأعلى يبقى، وصفحة /bootcamps هي القائمة
            الكاملة.
          */}
          <div className="editorial-catalogue__group">
            <h3>الدورات المنشورة</h3>
            {courses.status === "success" ? (
              <div className="editorial-courses__grid">
                {courses.data.items.slice(0, 6).map((course) => (
                  <article key={course.id} className="editorial-course-card">
                    <Link
                      to={`/courses/${course.slug}`}
                      className="editorial-course-card__media"
                    >
                      <img
                        src={courseFallback(course)}
                        alt={`مشهد تقني لدورة ${course.title}`}
                      />
                    </Link>
                    <div className="editorial-course-card__body">
                      <p>{course.category?.name ?? "دورة تقنية"}</p>
                      <h4>
                        <Link to={`/courses/${course.slug}`}>
                          {course.title}
                        </Link>
                      </h4>
                      <p className="editorial-course-card__description">
                        {course.shortDescription ??
                          "تفاصيل الدورة ستُنشر قريباً."}
                      </p>
                      <dl>
                        <div>
                          <dt>المستوى</dt>
                          <dd>{LEVEL_LABELS[course.level] ?? course.level}</dd>
                        </div>
                        <div>
                          <dt>المدة</dt>
                          <dd>{courseDuration(course.durationMinutes)}</dd>
                        </div>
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

      <section
        className="editorial-reviews"
        aria-labelledby="editorial-reviews-title"
      >
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">التجارب</p>
            <div>
              <h2 id="editorial-reviews-title">تجارب متعلّمي إترا</h2>
              <p>
                كلمات من مرّوا بالتجربة: إرشاد مباشر، ومتابعة أسبوعية، ومهارة
                تُبنى خطوة بخطوة.
              </p>
            </div>
          </div>
          <Testimonials />
        </div>
      </section>

      {/*
        مرشدو إترا — **القسم الختامي** للصفحة. القارئ يعرف المنصة ثم يجد
        وجوه من يقوده، والخاتمة دعوة انضمام: آخر ما يبقى في ذاكرته بابٌ
        مفتوح لا جدار.
      */}
      <section
        className="editorial-mentors"
        aria-labelledby="editorial-mentors-title"
      >
        <div className="editorial-frame">
          <div className="editorial-section-head">
            <p className="editorial-index">المرشدون</p>
            <div>
              <h2 id="editorial-mentors-title">مرشدو إترا</h2>
              <p>
                خبراء يمارسون المهنة اليوم، ينقلون للمتعلّم معايير سوق العمل
                وأدواته كما هي، ويجهّزونه لفرصته الأولى بمشروع يثبت جاهزيته.
              </p>
            </div>
          </div>
          <EditorialDerivedState
            status={mentorsStatus}
            subject="mentors"
            error={bootcamps.error}
            onRetry={bootcamps.retry}
            hasContent={mentors.length > 0}
            emptyCopy="لا توجد ملفّات مرشدين منشورة حالياً."
          >
            <div className="editorial-mentors__grid">
              {mentors.map((mentor) => (
                <article
                  key={mentor.id}
                  className="editorial-mentor-card"
                >
                  {/*
                    صورة المرشد كما رفعها الأدمن — تُعرض بحجم واضح لا رقاقة،
                    والحرفان الأولان احتياطٌ لمن لم تُرفع صورته بعد.
                  */}
                  {mentor.avatarUrl ? (
                    <img
                      className="editorial-mentor-card__photo"
                      src={mentor.avatarUrl}
                      alt={`المرشد ${mentor.fullName}`}
                      loading="lazy"
                      decoding="async"
                      width={112}
                      height={112}
                    />
                  ) : (
                    <span className="editorial-mentor-card__initials" aria-hidden>
                      {mentorInitials(mentor.fullName)}
                    </span>
                  )}
                  <h3>{mentor.fullName}</h3>
                  {/* النبذة وحدها تُعرِّف بالمرشد. من لم تُكتب نبذته لا
                      يُلفَّق له سطر: البطاقة تكتفي بالاسم والصورة. */}
                  {mentor.bio ? (
                    <p className="editorial-mentor-card__bio">{mentor.bio}</p>
                  ) : null}
                </article>
              ))}
            </div>
          </EditorialDerivedState>

          {/* الدعوة الختامية — خارج حالات التحميل: باب الانضمام مفتوح دائماً. */}
          <div className="editorial-mentors__cta">
            <p className="editorial-mentors__cta-title">
              كن أحد مرشدي إترا
            </p>
            <p className="editorial-mentors__cta-copy">
              خبرتك العملية هي أقصر طريق يختصره من يبدأ اليوم. قدّم ملفّك،
              وشارك في تجهيز الجيل القادم من المتخصصين.
            </p>
            <Link to="/mentor-join" className="editorial-mentors__cta-link">
              قدّم ملفّك ←
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
