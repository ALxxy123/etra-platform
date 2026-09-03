import { Link, useParams } from "react-router-dom";
import { ChevronLeft } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { PlainProse } from "../components/PlainProse/PlainProse";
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
import { formatArNumber } from "../lib/formatAr";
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
        <p>المعسكرات المباشرة التي اشتركت فيها، بمواعيد جلساتها وتسجيلاتها.</p>
      </header>

      <DashboardResourceState
        state={bootcamps}
        onRetry={bootcamps.retry}
        emptyTitle="لم تشترك في أي معسكر بعد"
        emptyDescription="المعسكرات دفعات مباشرة بمواعيد معلنة — تظهر هنا فور اشتراكك."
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

function EnrolledBootcampView({ bootcamp }: { bootcamp: EnrolledBootcamp }) {
  const sessions = bootcamp.sessions ?? [];
  const upNext = nextSession(sessions);
  const done = completedCount(sessions);
  const rangeAndMentor = [
    formatBootcampRange(bootcamp),
    bootcamp.mentor?.fullName ?? null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <header className="student-bootcamp__head">
        <h1>{bootcamp.course.title}</h1>
        {/*
          السطر يُركَّب من الموجود لا من قوالب ثابتة: معسكر بلا مواعيد كان
          يبدأ سطرُه بفاصلة معلَّقة « · اسم المرشد».
        */}
        {rangeAndMentor ? (
          <p className="student-bootcamp__range">{rangeAndMentor}</p>
        ) : null}
        {sessions.length ? (
          <p className="student-bootcamp__progress">
            انتهت {formatArNumber(done)} من {formatArNumber(sessions.length)}{" "}
            جلسات
          </p>
        ) : null}
      </header>

      {/*
        المعسكر المسجّل لا جلسة قادمة له — محتواه جاهز من لحظة الشراء، والسؤال
        الأول لمشتريه «من أين أبدأ؟». المشغّل نفسه الذي كانت تستعمله الدورات
        (`/student/courses/:id`) هو مشغّل الوحدات والدروس، وقد بقي بعد حذف
        الدورات لأنه تجربة التعلّم لا نوع المنتج. وبلا هذا الرابط يفتح مشتري
        معسكرٍ مسجّل صفحةً بجدول جلسات فارغ ولا طريق له إلى ما دفع ثمنه.
      */}
      {isRecordedBootcamp(bootcamp) ? (
        <div className="student-bootcamp__next">
          <p className="student-bootcamp__next-label">محتوى المعسكر</p>
          <h2>الوحدات والدروس</h2>
          <p>محتوى مسجّل جاهز — ابدأه متى شئت وبالوتيرة التي تناسبك.</p>
          <Link
            className="student-bootcamp__content-link"
            to={`/student/courses/${bootcamp.course.id}`}
          >
            افتح المحتوى
          </Link>
        </div>
      ) : null}

      {/*
        الجلسة التالية مبرزة أعلى الصفحة: السؤال الأول لمن اشترى «متى وأين
        ألحق؟» — لا أن يمسح جدولاً بحثاً عنها.
      */}
      {upNext ? (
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

      <h2 className="student-bootcamp__section">جدول الجلسات</h2>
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
    </>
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
          {session.recordingUrl ? (
            <a
              className="etra-btn etra-btn--secondary etra-btn--sm"
              href={session.recordingUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              شاهد التسجيل
            </a>
          ) : state === "ENDED" ? (
            <span className="student-bootcamp__pending">
              التسجيل يُرفع قريباً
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

  const url = session.meetingUrl ?? fallbackUrl;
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
    >
      {state === "RUNNING" ? "ادخل الجلسة الآن" : "ادخل الجلسة"}
    </a>
  );
}
