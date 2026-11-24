import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { PartnerLockup } from "../components/PartnerLockup/PartnerLockup";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import {
  BootcampCourseWork,
  useBootcampCourseWork,
} from "../components/BootcampCourseWork/BootcampCourseWork";
import { BootcampNextStep } from "../components/BootcampNextStep/BootcampNextStep";
import { BootcampRoadmap } from "../components/BootcampRoadmap/BootcampRoadmap";
import { DiscordLiveAccess } from "../components/DiscordLiveAccess/DiscordLiveAccess";
import { BootcampNetworkLabs } from "../components/BootcampNetworkLabs/BootcampNetworkLabs";
import { QuizWorkCard } from "../components/StudentWorkCards/StudentWorkCards";
import type { MyQuiz } from "../lib/studentWork";
import { backendErrorMessage, backendGet } from "../lib/backendClient";
import { Button } from "../components/Button/Button";
import { bootcampCover } from "../lib/bootcampMedia";
import {
  bootcampBadge,
  formatBootcampDateTime,
  formatBootcampRange,
  isRecordedBootcamp,
  type Bootcamp,
} from "../lib/bootcamps";
import { nextBoundary, type BootcampSession } from "../lib/bootcampSession";
import { formatArNumber, formatArPercent } from "../lib/formatAr";
import {
  bootcampAgenda,
  certificatePath,
  isMissedSession,
  lessonOutline,
  orderedReplays,
  safeExternalUrl,
  type LearnerCourseWork,
  type LessonOutline,
  type LessonProgressSummary,
  type OutlineModule,
} from "../lib/bootcampLearning";
import { useBackendResource } from "../lib/useBackendResource";
import { useNow } from "../lib/useNow";
import { useDiscordLive } from "../lib/useDiscordLive";
import { accessSummary, type EnrollmentAccess } from "../lib/lifecycleUi";
import "./studentBootcamps.css";

/**
 * تجربة مشتري المعسكر.
 *
 * ## ما كان ناقصاً
 *
 * كان الخادم يوفّر `/courses/bootcamps/mine/list` و`/courses/bootcamps/:id/
 * enrolled` بجلساتها وتسجيلاتها ورابط دخولها — **ولا تستهلكهما الواجهة**. فمن
 * دفع ثمن معسكر يراه بطاقةَ دورة عادية في «دوراتي» بحالة «غير مبدوءة»، وهي
 * جملة بلا معنى لمعسكر مباشر لم ينطلق بعد: لا مواعيد، ولا رابط انضمام، ولا
 * تسجيلات. اشترى وعداً ولم يجد طريقاً إليه.
 */

type EnrolledBootcamp = Bootcamp & {
  sessions: BootcampSession[];
  joinUrl: string | null;
};

/** صفّ «معسكراتي»: المعسكر ومدة وصول الطالب إليه (سياسة الشهرين). */
type StudentBootcamp = Bootcamp & EnrollmentAccess;

const NO_BOOTCAMPS: StudentBootcamp[] = [];
const noRows = (rows: StudentBootcamp[]) => rows.length === 0;

/**
 * معسكر اشترك فيه الطالب ثم أزالته الإدارة. كان يختفي من «معسكراتي» بلا
 * أثر فيظنّ من دفع أن اشتراكه ضاع؛ الآن يبقى بعنوانه وتاريخ إزالته.
 */
type RemovedBootcamp = {
  courseId: string;
  title: string;
  enrolledAt: string;
  removedAt: string | null;
};

const NO_REMOVED: RemovedBootcamp[] = [];
const noRemoved = (rows: RemovedBootcamp[]) => rows.length === 0;

function useRemovedBootcamps() {
  return useBackendResource<RemovedBootcamp[]>({
    path: "/courses/bootcamps/mine/removed",
    initial: NO_REMOVED,
    isEmpty: noRemoved,
    errorMessage: "تعذّر تحميل المعسكرات المُزالة.",
  });
}

function formatRemovedDate(value: string | null): string | null {
  if (!value) return null;
  return new Intl.DateTimeFormat("ar-SA", {
    dateStyle: "long",
    calendar: "gregory",
    timeZone: "Asia/Riyadh",
  }).format(new Date(value));
}

/** قسم «أُزيلت من المنصة» أسفل قائمة المعسكرات — لا يُرسم إن لم يوجد شيء. */
function RemovedBootcampsSection({ rows }: { rows: RemovedBootcamp[] }) {
  if (!rows.length) return null;
  return (
    <section
      className="student-bootcamps__removed"
      aria-labelledby="removed-bootcamps-title"
    >
      <h2 id="removed-bootcamps-title">معسكرات أزالتها الإدارة</h2>
      <p>
        هذه معسكرات كنت مشتركاً فيها ثم أُزيلت من المنصة، فلم يعد محتواها
        متاحاً. اشتراكك فيها محفوظ في سجلّك، والدعم يجيبك عن الاسترداد أو
        البديل.
      </p>
      <ul className="student-bootcamps__list">
        {rows.map((row) => {
          const removedOn = formatRemovedDate(row.removedAt);
          return (
            <li key={row.courseId}>
              <Link
                className="student-bootcamps__row is-removed"
                to={`/student/bootcamps/${row.courseId}`}
              >
                <div className="student-bootcamps__row-copy">
                  <h2>{row.title}</h2>
                  <p>
                    {removedOn
                      ? `أُزيل من المنصة في ${removedOn}`
                      : "أُزيل من المنصة"}
                  </p>
                </div>
                <Badge tone="error">أُزيل المعسكر</Badge>
                <span className="student-bootcamps__row-cta" aria-hidden>
                  التفاصيل
                  <ChevronLeft size={18} strokeWidth={2} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** قائمة معسكرات الطالب. */
export function StudentBootcamps() {
  const bootcamps = useBackendResource<StudentBootcamp[]>({
    path: "/courses/bootcamps/mine/list",
    initial: NO_BOOTCAMPS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل معسكراتك.",
  });
  const removed = useRemovedBootcamps();

  return (
    <section className="student-bootcamps">
      <header className="student-bootcamps__head">
        <h1>معسكراتي</h1>
        <p>المعسكرات التي اشتركت فيها، بمحتواها وجلساتها ومهامها.</p>
      </header>

      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        // «لم تشترك بعد» تكذّب قسم المعسكرات المُزالة أسفلها.
        emptyTitle={
          removed.data.length
            ? "لا معسكر نشط في حسابك الآن"
            : "لم تشترك في أي معسكر بعد"
        }
        emptyDescription="المعسكرات المباشرة والمسجّلة التي تشترك فيها تظهر هنا فوراً."
        emptyAction={
          <Link
            className="etra-btn etra-btn--primary etra-btn--md"
            to="/bootcamps"
          >
            استعرض المعسكرات
          </Link>
        }
      >
        {(rows) => (
          <ul className="student-bootcamps__list">
            {rows.map((bootcamp) => {
              // حالة المعسكر («مسجّل — تسجيلات») تعد بما لم يعد متاحاً لمن
              // انتهت مدة وصوله؛ فشارته حالةُ تسجيله هو.
              const badge = bootcamp.accessExpired
                ? { text: "انتهت مدة الوصول", tone: "gray" as const }
                : bootcampBadge(bootcamp);
              return (
                <li key={bootcamp.course.id}>
                  <Link
                    className="student-bootcamps__row"
                    to={`/student/bootcamps/${bootcamp.course.id}`}
                  >
                    <img
                      src={bootcampCover(bootcamp).src}
                      alt=""
                      loading="lazy"
                      width={160}
                      height={90}
                    />
                    <div className="student-bootcamps__row-copy">
                      <h2>{bootcamp.course.title}</h2>
                      <PartnerLockup partners={bootcamp.partners} variant="chip" />
                      {/* لا فقرة فارغة لمعسكر بلا مواعيد — والشارة تحمل حالته. */}
                      {formatBootcampRange(bootcamp) ? (
                        <p>{formatBootcampRange(bootcamp)}</p>
                      ) : null}
                      <AccessLine access={bootcamp} />
                    </div>
                    {badge ? (
                      <Badge tone={badge.tone}>{badge.text}</Badge>
                    ) : null}
                    {/*
                      إشارة صريحة أن الصفّ يُفتح.
                      كان صفّاً ساكناً بلا سهم ولا زرّ، فلا يعرف المشترك أن
                      معسكره خلفه — بينما بطاقة الرئيسية تعرض «افتح المعسكر»
                      صراحةً. ليس زرّاً داخل رابط (تعشيش غير صالح) بل جزء من
                      الرابط نفسه.
                    */}
                    <span className="student-bootcamps__row-cta" aria-hidden>
                      افتح المعسكر
                      <ChevronLeft size={18} strokeWidth={2} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </DashboardResourceState>
      <RemovedBootcampsSection rows={removed.data} />
    </section>
  );
}

/** سطر مدة الوصول في صفّ المعسكر — لونه يتبع قرب الانتهاء. */
function AccessLine({ access }: { access: EnrollmentAccess }) {
  const summary = accessSummary(access);
  return (
    <p className={`student-bootcamps__access is-${summary.kind}`}>
      {summary.label}
    </p>
  );
}

/**
 * صفحة المعسكر للمشترك: الجدول والتسجيلات ورابط الدخول.
 *
 * مدة الوصول تُقرأ من «معسكراتي» قبل رسم الصفحة: المعسكر المنتهي يُعرض
 * بحالته لا بخطأ ٤٠٣، ولا تومض صفحة المحتوى ثم تختفي.
 */
export function StudentBootcampDetail() {
  const { courseId } = useParams<{ courseId: string }>();
  const mine = useBackendResource<StudentBootcamp[]>({
    path: "/courses/bootcamps/mine/list",
    initial: NO_BOOTCAMPS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل حالة الوصول.",
  });
  const removed = useRemovedBootcamps();

  if (mine.status === "loading" || removed.status === "loading") {
    return (
      <section className="student-bootcamp">
        <DashboardResourceState state={mine} onRetry={mine.retry} emptyTitle="">
          {() => null}
        </DashboardResourceState>
      </section>
    );
  }
  // فشل قراءة القائمة لا يحجب المعسكر: الخادم يحرس الوصول في كل الأحوال.
  const enrollment = mine.data.find((row) => row.course.id === courseId) ?? null;
  const removedRow = enrollment
    ? null
    : (removed.data.find((row) => row.courseId === courseId) ?? null);
  if (removedRow) {
    return <RemovedBootcampView bootcamp={removedRow} />;
  }
  if (enrollment?.accessExpired) {
    return <ExpiredBootcampView bootcamp={enrollment} />;
  }
  return <CurrentBootcampDetail courseId={courseId} access={enrollment} />;
}

function CurrentBootcampDetail({
  courseId,
  access,
}: {
  courseId?: string;
  access: EnrollmentAccess | null;
}) {
  const resource = useBackendResource<EnrolledBootcamp | null>({
    path: courseId ? `/courses/bootcamps/${courseId}/enrolled` : null,
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر تحميل المعسكر.",
  });

  return (
    <section className="student-bootcamp">
      <Link className="student-bootcamp__back" to="/student/bootcamps">
        معسكراتي ←
      </Link>

      <DashboardResourceState
        state={resource}
        onRetry={resource.retry}
        emptyTitle="لم نجد هذا المعسكر ضمن اشتراكاتك"
        emptyDescription="ربما فُتح الرابط بحساب آخر."
      >
        {(data) =>
          data ? <EnrolledBootcampView bootcamp={data} access={access} /> : null
        }
      </DashboardResourceState>
    </section>
  );
}

/**
 * معسكر أزالته الإدارة: كان رابطه يفتح «لم نجد هذا المعسكر ضمن اشتراكاتك»
 * — جملة تتّهم الطالب بخطأ لم يرتكبه. هنا يُقال ما جرى وما بقي له.
 */
function RemovedBootcampView({ bootcamp }: { bootcamp: RemovedBootcamp }) {
  const removedOn = formatRemovedDate(bootcamp.removedAt);
  return (
    <section className="student-bootcamp">
      <Link className="student-bootcamp__back" to="/student/bootcamps">
        معسكراتي ←
      </Link>
      <div className="student-bootcamp__expired is-removed" role="status">
        <Badge tone="error">أُزيل المعسكر</Badge>
        <h1>{bootcamp.title}</h1>
        <p>
          أزالت إدارة إترا هذا المعسكر من المنصة
          {removedOn ? ` في ${removedOn}` : ""}، فتوقّف محتواه وجلساته. لم
          يُحذف اشتراكك من سجلّك.
        </p>
        <ul className="student-bootcamp__preserved">
          <li>فواتيرك متاحة كما هي.</li>
          <li>الشهادات التي صدرت لك قابلة للتحميل والتحقق.</li>
          <li>تواصل مع الدعم للاستفسار عن الاسترداد أو نقلك إلى معسكر بديل.</li>
        </ul>
        <div className="student-bootcamp__preserved-links">
          <Link className="etra-btn etra-btn--primary etra-btn--sm" to="/student/support">
            تواصل مع الدعم
          </Link>
          <Link className="etra-btn etra-btn--secondary etra-btn--sm" to="/student/invoices">
            الفواتير
          </Link>
          <Link className="etra-btn etra-btn--secondary etra-btn--sm" to="/student/certificates">
            الشهادات
          </Link>
        </div>
      </div>
    </section>
  );
}

/**
 * معسكر انتهت مدة وصوله: يبقى في الحساب بتاريخه، ويوضّح ما توقّف وما بقي
 * متاحاً — لا صفحة خطأ ولا اختفاء.
 */
function ExpiredBootcampView({ bootcamp }: { bootcamp: StudentBootcamp }) {
  const summary = accessSummary(bootcamp);
  return (
    <section className="student-bootcamp">
      <Link className="student-bootcamp__back" to="/student/bootcamps">
        معسكراتي ←
      </Link>
      <div className="student-bootcamp__expired" role="status">
        <Badge tone="gray">انتهت مدة الوصول</Badge>
        <h1>{bootcamp.course.title}</h1>
        <p>
          {summary.label}. توقّف محتوى المعسكر وخدماته التعليمية لهذا التسجيل،
          ويبقى سجل تقدّمك محفوظاً.
        </p>
        <ul className="student-bootcamp__preserved">
          <li>فواتيرك متاحة كما هي.</li>
          <li>الشهادات التي صدرت لك قابلة للتحميل والتحقق.</li>
          <li>الدعم متاح لأي استفسار عن هذا المعسكر.</li>
        </ul>
        <div className="student-bootcamp__preserved-links">
          <Link className="etra-btn etra-btn--primary etra-btn--sm" to="/student/certificates">
            الشهادات
          </Link>
          <Link className="etra-btn etra-btn--secondary etra-btn--sm" to="/student/invoices">
            الفواتير
          </Link>
          <Link className="etra-btn etra-btn--secondary etra-btn--sm" to="/student/support">
            تواصل مع الدعم
          </Link>
        </div>
      </div>
    </section>
  );
}

type EnrollmentProgress = {
  progressPercent: number;
  lessonProgress: LessonProgressSummary[];
};
type CourseOutline = { modules: OutlineModule[] };

const FAILED = new Set(["error", "unauthorized", "forbidden"]);

/**
 * تقدّم الطالب في دروس المعسكر وخريطتها — تقرؤه بطاقة المحتوى وبطاقة الشهادة
 * معاً، فيُجلب مرّة واحدة هنا.
 */
function useLearningProgress(courseId: string) {
  const progress = useBackendResource<EnrollmentProgress | null>({
    path: `/enrollments/${courseId}/progress`,
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر تحميل تقدّمك.",
  });
  const structure = useBackendResource<CourseOutline | null>({
    path: `/courses/${courseId}/structure`,
    initial: null,
    isEmpty: (value) => value === null,
    errorMessage: "تعذّر تحميل محتوى المعسكر.",
  });
  const failed = FAILED.has(progress.status)
    ? progress
    : FAILED.has(structure.status)
      ? structure
      : null;
  return {
    loading: progress.status === "loading" || structure.status === "loading",
    error: failed ? failed.error : null,
    retry: () => {
      progress.retry();
      structure.retry();
    },
    percent: progress.data?.progressPercent ?? 0,
    outline: lessonOutline(
      structure.data?.modules ?? [],
      progress.data?.lessonProgress ?? [],
    ),
  };
}

type LearningProgress = ReturnType<typeof useLearningProgress>;

/**
 * المرساة في الرابط (`#homework` من زرّ «رفع واجب» في اللوحة) تُقصد بعد
 * التحميل: أقسام الصفحة تُرسم بعد وصول بياناتها، والمتصفّح يبحث عنها لحظة
 * الفتح فلا يجدها.
 */
function useScrollToHash(ready: boolean) {
  const { hash } = useLocation();
  useEffect(() => {
    if (!ready || !hash) return;
    document
      .getElementById(decodeURIComponent(hash.slice(1)))
      ?.scrollIntoView({ block: "start" });
  }, [ready, hash]);
}

function EnrolledBootcampView({
  bootcamp,
  access,
}: {
  bootcamp: EnrolledBootcamp;
  access: EnrollmentAccess | null;
}) {
  const courseId = bootcamp.course.id;
  /*
   * الرابط يصل من الخادم فقط داخل نافذة الدخول. حين تبلغها جلسةٌ والصفحة
   * مفتوحة يُجلب الرد من جديد بصمت — `retry()` يُفرغ الصفحة أثناء التحميل،
   * فتُستبدل الجلسات وحدها بدل ذلك.
   */
  const [freshSessions, setFreshSessions] = useState<BootcampSession[] | null>(null);
  const sessions = freshSessions ?? bootcamp.sessions ?? [];
  const refreshSessions = useCallback(() => {
    void backendGet<EnrolledBootcamp>(`/courses/bootcamps/${courseId}/enrolled`)
      .then((fresh) => setFreshSessions(fresh.sessions ?? []))
      .catch(() => undefined);
  }, [courseId]);
  const now = useNow(nextBoundary(sessions));
  const recorded = isRecordedBootcamp(bootcamp);
  const work = useBootcampCourseWork(courseId);
  const quizzes = useBootcampQuizzes(courseId);
  const learning = useLearningProgress(courseId);
  // مجتمع Discord والبث: قراءة واحدة تُمرَّر للبطاقة ولأزرار الدخول.
  const discord = useDiscordLive(courseId);
  useScrollToHash(!work.loading && !learning.loading);

  const agenda = bootcampAgenda({
    sessions: recorded ? [] : sessions,
    work: work.rows,
    outline: learning.outline,
    now,
  });
  const replays = recorded ? [] : orderedReplays(sessions, now);
  const hasLessons = learning.outline.total > 0;
  const path = certificatePath(learning.outline.total, learning.percent, work.rows);
  const hasHomework = work.rows.some((row) => row.kind === "HOMEWORK");
  const hasProjects = work.rows.some((row) => row.kind === "PROJECT");
  const rangeAndMentor = [
    formatBootcampRange(bootcamp),
    bootcamp.mentor?.fullName ?? null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <header className="student-bootcamp__head" id="overview">
        <h1>{bootcamp.course.title}</h1>
        {/*
          السطر يُركَّب من الموجود لا من قوالب ثابتة: معسكر بلا مواعيد كان
          يبدأ سطرُه بفاصلة معلَّقة « · اسم المرشد».
        */}
        {rangeAndMentor ? (
          <p className="student-bootcamp__range">{rangeAndMentor}</p>
        ) : null}
        {/* المشترك يبدأ المراسلة بنفسه — لا ينتظر أن يبدأها المرشد. */}
        {bootcamp.mentor ? (
          <Link
            className="etra-btn etra-btn--secondary etra-btn--sm student-bootcamp__message-mentor"
            to={`/student/chat?with=${bootcamp.mentor.id}`}
          >
            راسل مرشد المعسكر
          </Link>
        ) : null}
        {/* ما اشتراه الطالب «معسكر إترا × جهة» — يراه في حسابه كما رآه قبل الشراء. */}
        {bootcamp.partners?.length ? (
          <div className="student-bootcamp__partnership">
            <PartnerLockup partners={bootcamp.partners} variant="hero" />
          </div>
        ) : null}
        {access?.expiresAt ? (
          <p className={`student-bootcamp__access-policy is-${accessSummary(access).kind}`}>
            {accessSummary(access).label} بتوقيت الرياض · مدة الوصول شهران تقويميان
          </p>
        ) : null}
      </header>

      {/* الروابط تتبع ما يظهر فعلاً — لا رابط إلى قسم غير مرسوم. */}
      <nav className="student-bootcamp__nav" aria-label="أقسام المعسكر">
        <a href="#overview">نظرة عامة</a>
        {recorded || hasLessons ? <a href="#content">المحتوى</a> : null}
        {!recorded ? <a href="#sessions">خريطة الجلسات</a> : null}
        {replays.length ? <a href="#recordings">التسجيلات</a> : null}
        {hasHomework || (!hasHomework && !hasProjects) ? (
          <a href="#homework">الواجبات</a>
        ) : null}
        {hasProjects ? <a href="#projects">المشاريع</a> : null}
        {quizzes.length ? <a href="#quizzes">الاختبارات</a> : null}
      </nav>

      {/*
        قبل أي تمرير: ما خطوتي التالية؟ متى جلستي؟ ما المتأخّر؟ — بطاقة واحدة
        بإجراء واحد. تنتظر الواجبات والتقدّم كي لا تقفز الخطوة بعد لحظة من
        «انتظر جلستك» إلى «سلّم المتأخّر».
      */}
      {!work.loading && !learning.loading ? (
        <>
          {access ? (
            <RemainingBeforeExpiry
              courseId={courseId}
              access={access}
              learning={learning}
              work={work.rows}
            />
          ) : null}
          <BootcampNextStep
            agenda={agenda}
            now={now}
            courseId={courseId}
            fallbackUrl={bootcamp.joinUrl}
            recorded={recorded}
            discord={discord}
          />
        </>
      ) : null}

      <DiscordLiveAccess discord={discord} />

      <BootcampNetworkLabs courseId={courseId} />

      {/*
        المعسكر المسجّل لا جلسة قادمة له — محتواه جاهز من لحظة الشراء، والسؤال
        الأول لمشتريه «من أين أبدأ؟». المشغّل نفسه الذي كانت تستعمله الدورات
        (`/student/courses/:id`) هو مشغّل الوحدات والدروس، وقد بقي بعد حذف
        الدورات لأنه تجربة التعلّم لا نوع المنتج.
      */}
      {recorded ? (
        <LearningContent courseId={courseId} learning={learning} primary />
      ) : null}

      {path ? <CertificatePathCard path={path} /> : null}

      {/*
        خريطة المعسكر: كل جلسة عقدة مقفلة بعدّ تنازلي حتى يومها، ثم خضراء
        «بدأ البث» وقت البث، ثم «تابع المسجّل» بعده. تتبدّل بلا تحديث للصفحة.
      */}
      {!recorded ? (
        <BootcampRoadmap
          sessions={sessions}
          now={now}
          fallbackUrl={bootcamp.joinUrl}
          courseId={courseId}
          courseTitle={bootcamp.course.title}
          onLinkWindow={refreshSessions}
          discord={discord}
        />
      ) : null}

      {replays.length ? <ReplayLibrary replays={replays} /> : null}

      {!recorded && hasLessons ? (
        <LearningContent courseId={courseId} learning={learning} />
      ) : null}

      <BootcampCourseWork work={work} />

      {quizzes.length ? (
        <section className="student-bootcamp__quizzes" id="quizzes">
          <h2 className="student-bootcamp__section">الاختبارات</h2>
          <div className="quiz-card-grid">
            {quizzes.map((quiz) => (
              <QuizWorkCard key={quiz.id} quiz={quiz} showCourse={false} />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}

const EMPTY_QUIZZES: MyQuiz[] = [];

/**
 * اختبارات هذا المعسكر بحال الطالب فيها. اختبار المعسكر غير المربوط بدرس لم
 * يكن له مدخل قبلها — رابطه في مشغّل الدرس وحده. فشل الجلب لا يُسقط الصفحة:
 * القسم يغيب، و«الواجبات والاختبارات» تعرض الخطأ بإعادة المحاولة.
 */
function useBootcampQuizzes(courseId: string): MyQuiz[] {
  const quizzes = useBackendResource<MyQuiz[]>({
    path: "/quizzes/mine",
    initial: EMPTY_QUIZZES,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل الاختبارات.",
  });
  return quizzes.data.filter((quiz) => quiz.courseId === courseId);
}

/**
 * «ما المتبقي قبل انتهاء وصولي؟» — يظهر في آخر أسبوعين من المدة، حين يصير
 * الوقت قيداً فعلياً. قبلها تكفي بطاقة «خطوتك التالية» وسطر التاريخ.
 * القائمة من بيانات حقيقية: الدروس غير المكتملة، والمهام غير المسلَّمة أو
 * المعادة للتعديل — المطلوبة أولاً.
 */
function RemainingBeforeExpiry({
  courseId,
  access,
  learning,
  work,
}: {
  courseId: string;
  access: EnrollmentAccess;
  learning: LearningProgress;
  work: LearnerCourseWork[];
}) {
  const summary = accessSummary(access);
  if (summary.kind !== "ending") return null;
  const lessonsLeft = Math.max(0, learning.outline.total - learning.outline.completed);
  const pendingWork = work
    .filter(
      (row) =>
        !row.submission ||
        row.submission.status === "PENDING" ||
        row.submission.status === "RETURNED",
    )
    .sort((a, b) => Number(b.isRequired) - Number(a.isRequired));

  return (
    <section className="student-bootcamp__remaining" aria-labelledby="remaining-title">
      <p className="student-bootcamp__remaining-eyebrow">{summary.label}</p>
      <h2 id="remaining-title">ما المتبقي قبل انتهاء وصولي؟</h2>
      {learning.outline.next || pendingWork.length ? (
        <ul>
          {learning.outline.next ? (
            <li>
              <Link to={`/student/courses/${courseId}/lessons/${learning.outline.next.lessonId}`}>
                تابع درس «{learning.outline.next.title}»
              </Link>
              {lessonsLeft > 1 ? (
                <span> — وبعده {formatArNumber(lessonsLeft - 1)} من الدروس غير المكتملة</span>
              ) : null}
            </li>
          ) : null}
          {pendingWork.slice(0, 4).map((row) => (
            <li key={row.id}>
              <a href={`#work-${row.id}`}>
                {row.submission?.status === "RETURNED" ? "عدّل وأعد تسليم" : "سلّم"} «{row.title}»
              </a>
              {row.isRequired ? <span> — مطلوبة للشهادة</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>أنجزت الدروس والمهام المتاحة. يمكنك مراجعة المحتوى حتى تاريخ الانتهاء.</p>
      )}
    </section>
  );
}

function LearningContent({
  courseId,
  learning,
  primary = false,
}: {
  courseId: string;
  learning: LearningProgress;
  primary?: boolean;
}) {
  const { outline, percent } = learning;
  const started = percent > 0 || outline.completed > 0;
  const finished = outline.total > 0 && outline.completed >= outline.total;
  const destination = outline.next
    ? `/student/courses/${courseId}/lessons/${outline.next.lessonId}`
    : `/student/courses/${courseId}`;

  return (
    <div
      className={`student-bootcamp__next student-bootcamp__learning${primary ? "" : " student-bootcamp__learning--support"}`}
      id="content"
    >
      <p className="student-bootcamp__next-label">
        {primary ? "محتوى المعسكر المسجّل" : "محتوى مساند"}
      </p>
      {learning.loading ? (
        <p role="status">جارٍ تحميل تقدّمك...</p>
      ) : learning.error ? (
        <>
          <p className="student-bootcamp__progress-error" role="alert">
            {learning.error}
          </p>
          <button
            className="etra-btn etra-btn--secondary etra-btn--sm student-bootcamp__retry"
            type="button"
            onClick={learning.retry}
          >
            أعد المحاولة
          </button>
        </>
      ) : outline.total === 0 ? (
        <>
          <h2>المحتوى قيد الإعداد</h2>
          <p>يضيف المرشد الوحدات والدروس الآن — تظهر هنا فور نشرها.</p>
        </>
      ) : (
        <>
          <h2>
            {finished
              ? "أتممت جميع الدروس"
              : started
                ? "تابع من حيث توقفت"
                : "ابدأ الوحدات والدروس"}
          </h2>
          {outline.next && !finished ? <NextLesson outline={outline} /> : null}
          <div className="student-bootcamp__learning-progress">
            <div
              className="student-bootcamp__progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percent)}
              aria-label={`نسبة الإتمام ${formatArPercent(percent)}`}
            >
              <span style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
            </div>
            <p>
              الدروس المنجزة: {formatArNumber(outline.completed)} من{" "}
              {formatArNumber(outline.total)} · {formatArPercent(percent)}
            </p>
          </div>
          <Link className="student-bootcamp__content-link" to={destination}>
            {finished ? "راجع الدروس" : started ? "متابعة التعلّم" : "ابدأ المعسكر"}
          </Link>
        </>
      )}
    </div>
  );
}

function NextLesson({ outline }: { outline: LessonOutline }) {
  if (!outline.next) return null;
  return (
    <p className="student-bootcamp__next-lesson">
      <span>الدرس التالي</span>
      <strong>{outline.next.title}</strong>
      <small>{outline.next.moduleTitle}</small>
    </p>
  );
}

/**
 * «طريقك إلى الشهادة»: ما يشترطه الخادم وحده — لا وعد بإصدار تلقائي ولا شرط
 * حضور لا يفحصه أحد.
 */
function CertificatePathCard({
  path,
}: {
  path: NonNullable<ReturnType<typeof certificatePath>>;
}) {
  const contentDone = path.content ? path.content.percent >= 100 : true;
  const workDone = path.required ? path.required.done >= path.required.total : true;
  return (
    <section className="student-bootcamp__cert" aria-labelledby="cert-path-title">
      <h2 id="cert-path-title">طريقك إلى الشهادة</h2>
      <ol>
        {path.content ? (
          <li className={contentDone ? "is-done" : undefined}>
            <span aria-hidden>{contentDone ? "✓" : "١"}</span>
            <div>
              <strong>أتمّ دروس المعسكر</strong>
              <p>{formatArPercent(path.content.percent)} مكتمل</p>
            </div>
          </li>
        ) : null}
        {path.required ? (
          <li className={workDone ? "is-done" : undefined}>
            <span aria-hidden>{workDone ? "✓" : path.content ? "٢" : "١"}</span>
            <div>
              <strong>سلّم الواجبات والمشاريع المطلوبة</strong>
              <p>
                {formatArNumber(path.required.done)} من{" "}
                {formatArNumber(path.required.total)} مسلَّمة
                {path.required.nextId ? (
                  <>
                    {" · "}
                    <a href={`#work-${path.required.nextId}`}>التالية</a>
                  </>
                ) : null}
              </p>
            </div>
          </li>
        ) : null}
      </ol>
      {contentDone && workDone ? (
        <p className="student-bootcamp__cert-note">
          أكملت الشروط — تجد شهادتك في «شهاداتي» فور إصدارها.
        </p>
      ) : null}
    </section>
  );
}

function AutomaticReplay({ sessionId }: { sessionId: string }) {
  const [parts, setParts] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/live-classroom/${sessionId}/recordings`;
  async function open(part?: string) {
    setBusy(true);
    setError("");
    try {
      let id = part;
      if (!id) {
        const result = await backendGet<{ parts: string[] }>(path);
        if (result.parts.length !== 1) {
          setParts(result.parts);
          return;
        }
        id = result.parts[0];
      }
      const { url } = await backendGet<{ url: string }>(`${path}/${encodeURIComponent(id!)}`);
      if (new URL(url).protocol !== "https:") throw new Error("Invalid recording URL");
      window.location.assign(url);
    } catch (failure) {
      setError(backendErrorMessage(failure, "تعذّر فتح التسجيل. حاول مجدداً."));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="student-bootcamp__replay-parts">
      {parts?.length ? parts.map((id, index) => (
        <Button key={id} variant="secondary" size="sm" disabled={busy} onClick={() => void open(id)}>
          شاهد الجزء {formatArNumber(index + 1)}
        </Button>
      )) : (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => void open()}>
          {busy ? "جارٍ فتح التسجيل…" : parts ? "تحقّق من التسجيل مجددًا" : "شاهد تسجيل الفصل"}
        </Button>
      )}
      {error ? <span role="alert">{error}</span> : null}
    </div>
  );
}

function ReplayLibrary({ replays }: { replays: BootcampSession[] }) {
  return (
    <section className="student-bootcamp__replays" id="recordings">
      <h2 className="student-bootcamp__section">مكتبة تسجيلات الجلسات</h2>
      <p>عوّض أي جلسة فاتتك أو راجع ما حضرته — التسجيلات تبقى متاحة لك.</p>
      <ul>
        {replays.map((session) => (
          <li key={session.id}>
            <div>
              <strong>{session.title}</strong>
              <span>{formatBootcampDateTime(session.startAt)}</span>
              {isMissedSession(session) ? (
                <Badge tone="warning">لم يُسجَّل حضورك</Badge>
              ) : null}
            </div>
            {session.hasAutoRecording ? <AutomaticReplay sessionId={session.id} /> : <a
              className="etra-btn etra-btn--secondary etra-btn--sm"
              href={safeExternalUrl(session.recordingUrl) ?? undefined}
              target="_blank"
              rel="noreferrer noopener"
            >
              شاهد التسجيل
            </a>}
          </li>
        ))}
      </ul>
    </section>
  );
}
