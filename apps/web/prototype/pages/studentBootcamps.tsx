import { useEffect } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import {
  BootcampCourseWork,
  useBootcampCourseWork,
} from "../components/BootcampCourseWork/BootcampCourseWork";
import { PlainProse } from "../components/PlainProse/PlainProse";
import { backendPost } from "../lib/backendClient";
import { bootcampCover } from "../lib/bootcampMedia";
import {
  bootcampBadge,
  formatBootcampDateTime,
  formatBootcampRange,
  isRecordedBootcamp,
  type Bootcamp,
} from "../lib/bootcamps";
import {
  SESSION_STATE_LABELS,
  canJoin,
  completedCount,
  nextSession,
  sessionState,
  type BootcampSession,
} from "../lib/bootcampSession";
import { formatArNumber, formatArPercent } from "../lib/formatAr";
import {
  certificatePath,
  isMissedSession,
  lessonOutline,
  missedSessions,
  orderedReplays,
  safeExternalUrl,
  type LessonOutline,
  type LessonProgressSummary,
  type OutlineModule,
} from "../lib/bootcampLearning";
import { useBackendResource } from "../lib/useBackendResource";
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

const NO_BOOTCAMPS: Bootcamp[] = [];
const noRows = (rows: Bootcamp[]) => rows.length === 0;

/** قائمة معسكرات الطالب. */
export function StudentBootcamps() {
  const bootcamps = useBackendResource<Bootcamp[]>({
    path: "/courses/bootcamps/mine/list",
    initial: NO_BOOTCAMPS,
    isEmpty: noRows,
    errorMessage: "تعذّر تحميل معسكراتك.",
  });

  return (
    <section className="student-bootcamps">
      <header className="student-bootcamps__head">
        <h1>معسكراتي</h1>
        <p>المعسكرات التي اشتركت فيها، بمحتواها وجلساتها ومهامها.</p>
      </header>

      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        emptyTitle="لم تشترك في أي معسكر بعد"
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
              const badge = bootcampBadge(bootcamp);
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
                      {/* لا فقرة فارغة لمعسكر بلا مواعيد — والشارة تحمل حالته. */}
                      {formatBootcampRange(bootcamp) ? (
                        <p>{formatBootcampRange(bootcamp)}</p>
                      ) : null}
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
    </section>
  );
}

/** صفحة المعسكر للمشترك: الجدول والتسجيلات ورابط الدخول. */
export function StudentBootcampDetail() {
  const { courseId } = useParams<{ courseId: string }>();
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
        {(data) => (data ? <EnrolledBootcampView bootcamp={data} /> : null)}
      </DashboardResourceState>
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

function EnrolledBootcampView({ bootcamp }: { bootcamp: EnrolledBootcamp }) {
  const sessions = bootcamp.sessions ?? [];
  const recorded = isRecordedBootcamp(bootcamp);
  const courseId = bootcamp.course.id;
  const work = useBootcampCourseWork(courseId);
  const learning = useLearningProgress(courseId);
  useScrollToHash(!work.loading && !learning.loading);

  const upNext = nextSession(sessions);
  const done = completedCount(sessions);
  const missed = recorded ? [] : missedSessions(sessions);
  const replays = recorded ? [] : orderedReplays(sessions);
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
        {!recorded && sessions.length ? (
          <p className="student-bootcamp__progress">
            انتهت {formatArNumber(done)} من {formatArNumber(sessions.length)}{" "}
            جلسات
          </p>
        ) : null}
      </header>

      {/* الروابط تتبع ما يظهر فعلاً — لا رابط إلى قسم غير مرسوم. */}
      <nav className="student-bootcamp__nav" aria-label="أقسام المعسكر">
        <a href="#overview">نظرة عامة</a>
        {recorded || hasLessons ? <a href="#content">المحتوى</a> : null}
        {!recorded ? <a href="#sessions">الجلسات</a> : null}
        {replays.length ? <a href="#recordings">التسجيلات</a> : null}
        {hasHomework || (!hasHomework && !hasProjects) ? (
          <a href="#homework">الواجبات</a>
        ) : null}
        {hasProjects ? <a href="#projects">المشاريع</a> : null}
      </nav>

      {/*
        من فاته يوم يجب أن يجد تعويضه قبل أن يبحث عنه: الشريط يعدّ ما لم
        يُسجَّل حضوره ويقفز إلى تسجيلاته.
      */}
      {missed.length ? <CatchUpBanner missed={missed} /> : null}

      {/*
        المعسكر المسجّل لا جلسة قادمة له — محتواه جاهز من لحظة الشراء، والسؤال
        الأول لمشتريه «من أين أبدأ؟». المشغّل نفسه الذي كانت تستعمله الدورات
        (`/student/courses/:id`) هو مشغّل الوحدات والدروس، وقد بقي بعد حذف
        الدورات لأنه تجربة التعلّم لا نوع المنتج.
      */}
      {recorded ? (
        <LearningContent courseId={courseId} learning={learning} primary />
      ) : null}

      {/*
        الجلسة التالية مبرزة أعلى الصفحة: السؤال الأول لمن اشترى «متى وأين
        ألحق؟» — لا أن يمسح جدولاً بحثاً عنها.
      */}
      {!recorded && upNext ? (
        <div className="student-bootcamp__next">
          <p className="student-bootcamp__next-label">
            {sessionState(upNext) === "RUNNING"
              ? "جارية الآن"
              : "جلستك القادمة"}
          </p>
          <h2>{upNext.title}</h2>
          <p>
            {formatBootcampDateTime(upNext.startAt) || "الموعد يُعلن قريباً"}
          </p>
          <SessionJoin session={upNext} fallbackUrl={bootcamp.joinUrl} />
        </div>
      ) : null}

      {path ? <CertificatePathCard path={path} /> : null}

      {!recorded ? (
        <section id="sessions">
          <h2 className="student-bootcamp__section">جدول الجلسات المباشرة</h2>
          {sessions.length ? (
            <ol className="student-bootcamp__sessions">
              {sessions.map((session, index) => (
                <SessionRow
                  key={session.id}
                  index={index + 1}
                  session={session}
                  fallbackUrl={bootcamp.joinUrl}
                />
              ))}
            </ol>
          ) : (
            <p className="student-bootcamp__empty" role="status">
              لم يُنشر جدول الجلسات بعد. سيظهر هنا فور اعتماده من المرشد.
            </p>
          )}
        </section>
      ) : null}

      {replays.length ? <ReplayLibrary replays={replays} /> : null}

      {!recorded && hasLessons ? (
        <LearningContent courseId={courseId} learning={learning} />
      ) : null}

      <BootcampCourseWork work={work} />
    </>
  );
}

/** العدد بصيغته العربية: «جلسة واحدة» و«جلستان» لا «١ جلسة». */
function missedHeadline(count: number): string {
  if (count === 1) return "جلسة واحدة لم يُسجَّل حضورك فيها";
  if (count === 2) return "جلستان لم يُسجَّل حضورك فيهما";
  return `${formatArNumber(count)} جلسات لم يُسجَّل حضورك فيها`;
}

function CatchUpBanner({ missed }: { missed: BootcampSession[] }) {
  const ready = missed.filter((session) => safeExternalUrl(session.recordingUrl));
  const readyLine =
    ready.length === missed.length
      ? missed.length === 1
        ? "تسجيلها جاهز — عوّض ما فاتك متى شئت."
        : "تسجيلاتها جاهزة — عوّض ما فاتك متى شئت."
      : ready.length
        ? `تسجيلات ${formatArNumber(ready.length)} منها جاهزة، والباقي يصلك إشعار به فور نشره.`
        : "يصلك إشعار فور نشر المرشد التسجيلات.";
  return (
    <div className="student-bootcamp__catchup" role="status">
      <div>
        <strong>{missedHeadline(missed.length)}</strong>
        <p>{readyLine}</p>
      </div>
      {ready.length ? (
        <a className="etra-btn etra-btn--primary etra-btn--sm" href="#recordings">
          شاهد ما فاتك
        </a>
      ) : null}
    </div>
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
            <a
              className="etra-btn etra-btn--secondary etra-btn--sm"
              href={safeExternalUrl(session.recordingUrl) ?? undefined}
              target="_blank"
              rel="noreferrer noopener"
            >
              شاهد التسجيل
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SessionRow({
  index,
  session,
  fallbackUrl,
}: {
  index: number;
  session: BootcampSession;
  fallbackUrl: string | null;
}) {
  const state = sessionState(session);
  const label = SESSION_STATE_LABELS[state];
  const missed = isMissedSession(session);

  return (
    <li
      className={`student-bootcamp__session student-bootcamp__session--${state.toLowerCase()}`}
    >
      <div className="student-bootcamp__session-mark" aria-hidden>
        {formatArNumber(index)}
      </div>
      <div className="student-bootcamp__session-body">
        <div className="student-bootcamp__session-head">
          <h3>{session.title}</h3>
          <Badge tone={label.tone}>{label.text}</Badge>
          {missed ? <Badge tone="warning">لم يُسجَّل حضورك</Badge> : null}
        </div>
        <p className="student-bootcamp__session-when">
          {formatBootcampDateTime(session.startAt) || "الموعد يُعلن قريباً"}
        </p>

        {session.description ? (
          <PlainProse
            className="student-bootcamp__session-desc"
            source={session.description}
          />
        ) : null}

        {session.summary ? (
          <PlainProse
            className="student-bootcamp__session-desc"
            source={session.summary}
          />
        ) : null}

        <div className="student-bootcamp__session-actions">
          <SessionJoin session={session} fallbackUrl={fallbackUrl} />

          {/*
            التسجيل يبقى متاحاً بعد انتهاء المعسكر: من فاتته الجلسة يتابعها،
            وهذا أصل الوعد الذي بيع له.
          */}
          {safeExternalUrl(session.recordingUrl) ? (
            <a
              className={`etra-btn etra-btn--sm ${missed ? "etra-btn--primary" : "etra-btn--secondary"}`}
              href={safeExternalUrl(session.recordingUrl) ?? undefined}
              target="_blank"
              rel="noreferrer noopener"
            >
              شاهد التسجيل
            </a>
          ) : state === "ENDED" ? (
            <span className="student-bootcamp__pending">
              التسجيل يُرفع قريباً — يصلك إشعار به
            </span>
          ) : null}
        </div>
      </div>
    </li>
  );
}

/**
 * زرّ الدخول.
 *
 * لا يظهر إلا حين يكون الدخول ممكناً فعلاً. ورابط ظاهر قبل موعده بأيام يُضغط
 * فيجد الطالب غرفة مغلقة — فيظنّ العطل في المنصة.
 *
 * والضغط يسجّل الحضور (`POST /sessions/:id/attendance`): إحصاءٌ لا بوّابة،
 * فلا يُنتظر ولا يمنع فشلُه فتحَ الرابط. وبه تعرف الصفحة لاحقاً أي الجلسات
 * لم يُسجَّل حضوره فيها فتقدّم له تسجيلاتها.
 */
function SessionJoin({
  session,
  fallbackUrl,
}: {
  session: BootcampSession;
  fallbackUrl: string | null;
}) {
  const state = sessionState(session);
  if (!canJoin(state)) return null;

  const url = safeExternalUrl(session.meetingUrl ?? fallbackUrl);
  if (!url) {
    return (
      <span className="student-bootcamp__pending" role="status">
        رابط الدخول يُنشر قبل الموعد.
      </span>
    );
  }

  return (
    <a
      className="etra-btn etra-btn--primary etra-btn--sm"
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      onClick={() => {
        void backendPost(`/sessions/${session.id}/attendance`, {}).catch(
          () => undefined,
        );
      }}
    >
      {state === "RUNNING" ? "ادخل الجلسة الآن" : "ادخل الجلسة"}
    </a>
  );
}
