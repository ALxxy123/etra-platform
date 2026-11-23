import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { CircleAlert, Clapperboard, Clock, Film, Upload } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import { LessonVideoUploader } from "../components/LessonVideoUploader/LessonVideoUploader";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { StatCard } from "../components/StatCard/StatCard";
import { BackendError, backendErrorMessage, backendGet } from "../lib/backendClient";
import {
  resourceFailure,
  resourceLoading,
  resourceSuccess,
  type ResourceState,
} from "../lib/backendResource";
import {
  filterBootcampModules,
  lessonVideoStatus,
  mentorUploadAwaitingReview,
  type BootcampVideoFilter as Filter,
  type BootcampVideos as CourseVideos,
} from "../lib/bootcampVideos";
import { formatArNumber } from "../lib/formatAr";
import "./admin-tables.css";
import "./adminBootcampVideos.css";

/**
 * مقاطع دروس معسكرٍ واحد — الأدمن يرفع نيابةً عن المرشد.
 *
 * الرفع نفسه هو رافع المرشد (`LessonVideoUploader`) في وضع الأدمن: المسارات
 * ذاتها، والاستكمال بعد الانقطاع، والمعالجة إلى جودات. الفرق في الخادم: رفعة
 * الأدمن تُعتمد ذاتياً حين تجهز، ولا تُحسب على سقف المرشد، ويصله إشعار.
 */
export function AdminBootcampVideos() {
  const { courseId = "" } = useParams();
  const [state, setState] = useState<ResourceState<CourseVideos | null>>(() =>
    resourceLoading(null),
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<string | null>(null);

  /*
   * التحديث بعد كل رفعة صامت: إعادة الحالة إلى «جارٍ التحميل» تُفكّك الرافع
   * المفتوح فتقطع رفعاً جارياً.
   */
  const load = useCallback(
    async (silent = false) => {
      if (!courseId) return;
      if (!silent) setState(resourceLoading(null));
      try {
        const data = await backendGet<CourseVideos>(`/lesson-videos/admin/courses/${courseId}`);
        setState(resourceSuccess<CourseVideos | null>(data, (d) => d === null));
      } catch (error) {
        if (silent) return;
        setState(
          resourceFailure<CourseVideos | null>(
            null,
            backendErrorMessage(error, "تعذّر تحميل دروس المعسكر."),
            error instanceof BackendError ? error.status : null,
          ),
        );
      }
    },
    [courseId],
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Container>
      <DashboardResourceState
        state={state}
        onRetry={() => void load()}
        emptyTitle="لا بيانات لهذا المعسكر"
        emptyDescription="تأكّد من الرابط، أو ارجع لقائمة المعسكرات."
        notFoundTitle="المعسكر غير موجود"
      >
        {(data) =>
          data ? (
            <CourseVideosView
              data={data}
              filter={filter}
              setFilter={setFilter}
              open={open}
              setOpen={setOpen}
              reload={() => void load(true)}
            />
          ) : null
        }
      </DashboardResourceState>
    </Container>
  );
}

function CourseVideosView({
  data,
  filter,
  setFilter,
  open,
  setOpen,
  reload,
}: {
  data: CourseVideos;
  filter: Filter;
  setFilter: (filter: Filter) => void;
  open: string | null;
  setOpen: (id: string | null) => void;
  reload: () => void;
}) {
  const { course, summary } = data;
  const mentorName = course.mentor?.name ?? null;
  const modules = useMemo(() => filterBootcampModules(data.modules, filter), [data.modules, filter]);
  let index = 0;

  return (
    <>
      <PageHeader
        title="مقاطع الدروس"
        subtitle={course.title}
        meta={
          <span className="admin-detail__meta">
            {mentorName ? (
              <Badge tone="brand">المرشد: {mentorName}</Badge>
            ) : (
              <Badge tone="gray">بلا مرشد مسؤول</Badge>
            )}
          </span>
        }
        actions={
          <>
            <Button size="sm" variant="secondary" to={`/admin/preview/courses/${course.id}`}>
              معاينة كما يراه الطالب
            </Button>
            <Button size="sm" variant="ghost" to="/admin/lesson-videos">
              طابور المراجعة
            </Button>
            <Button size="sm" variant="ghost" to={`/admin/bootcamps/${course.id}`}>
              تفاصيل المعسكر
            </Button>
          </>
        }
      />

      <div className="abv-intro" role="note">
        <Upload size={18} aria-hidden />
        <p>
          ارفع هنا مقاطع الدروس نيابةً عن {mentorName ?? "المرشد"} حين يتعذّر عليه ذلك. رفعتك
          تُعالَج بالجودات نفسها ثم <strong>تُعتمد تلقائياً</strong> دون طابور مراجعة، ولا تُحسب
          على سقف رفعاته، ويصله إشعار بأن الإدارة أضافت المقطع عنه. رفعُ مقطعٍ لدرسٍ فيه مقطع
          يستبدله فور انتهاء المعالجة.
        </p>
      </div>

      <div className="admin-stat-grid abv-stats">
        <StatCard icon={<Film size={20} aria-hidden />} label="دروس الفيديو" value={formatArNumber(summary.videoLessons)} />
        <StatCard icon={<Clapperboard size={20} aria-hidden />} label="دروس لها مقطع" value={formatArNumber(summary.withVideo)} />
        <StatCard icon={<CircleAlert size={20} aria-hidden />} label="دروس فيديو بلا مقطع" value={formatArNumber(summary.missing)} />
        <StatCard icon={<Clock size={20} aria-hidden />} label="بانتظار مراجعتك" value={formatArNumber(summary.awaitingReview)} />
      </div>

      <div className="admin-filter-row abv-filters" role="tablist" aria-label="تصفية الدروس">
        {(
          [
            ["all", "كل الدروس", summary.lessons],
            ["missing", "بلا مقطع", summary.missing],
            ["review", "بانتظار المراجعة", summary.awaitingReview],
          ] as const
        ).map(([value, label, count]) => (
          <Button
            key={value}
            size="sm"
            role="tab"
            aria-selected={filter === value}
            variant={filter === value ? "primary" : "ghost"}
            onClick={() => setFilter(value)}
          >
            {label} ({formatArNumber(count)})
          </Button>
        ))}
      </div>

      {data.modules.length === 0 ? (
        <div className="abv-empty">
          <strong>لا وحدات ولا دروس في هذا المعسكر بعد.</strong>
          <p>ينشئ المرشد الوحدات والدروس من «محتوى المعسكر»، ثم تظهر هنا لترفع مقاطعها.</p>
        </div>
      ) : modules.length === 0 ? (
        <div className="abv-empty">
          <strong>
            {filter === "missing" ? "كل دروس الفيديو لها مقطع." : "لا مقاطع تنتظر مراجعتك."}
          </strong>
        </div>
      ) : (
        modules.map((module) => (
          <section key={module.id} className="abv-module" aria-labelledby={`abv-m-${module.id}`}>
            <header className="abv-module__head">
              <h2 id={`abv-m-${module.id}`} className="etra-h4">
                {module.title}
              </h2>
              <span className="abv-muted">{formatArNumber(module.lessons.length)} درس</span>
            </header>
            {module.lessons.length === 0 ? (
              <p className="abv-muted abv-module__empty">لا دروس في هذه الوحدة.</p>
            ) : (
              <ol className="abv-lessons">
                {module.lessons.map((lesson) => {
                  index += 1;
                  const status = lessonVideoStatus(lesson);
                  const expanded = open === lesson.id;
                  const isVideo = lesson.type === "VIDEO";
                  const mentorWaiting = mentorUploadAwaitingReview(lesson) !== null;
                  return (
                    <li key={lesson.id} className={`abv-lesson${expanded ? " abv-lesson--open" : ""}`}>
                      <div className="abv-lesson__row">
                        <span className="abv-lesson__num" aria-hidden>
                          {formatArNumber(index)}
                        </span>
                        <div className="abv-lesson__main">
                          <strong className="abv-lesson__title">{lesson.title}</strong>
                          <span className="abv-lesson__status">
                            <Badge tone={status.tone}>{status.label}</Badge>
                            {status.detail ? <span className="abv-muted">{status.detail}</span> : null}
                          </span>
                        </div>
                        <div className="abv-lesson__actions">
                          {mentorWaiting ? (
                            <Button size="sm" variant="secondary" to="/admin/lesson-videos">
                              راجع مقطع المرشد
                            </Button>
                          ) : null}
                          {isVideo ? (
                            <Button
                              size="sm"
                              variant={expanded ? "ghost" : "primary"}
                              aria-expanded={expanded}
                              aria-controls={`abv-up-${lesson.id}`}
                              onClick={() => setOpen(expanded ? null : lesson.id)}
                            >
                              {expanded
                                ? "إغلاق"
                                : lesson.source === "NONE"
                                  ? "رفع مقطع"
                                  : "استبدال المقطع"}
                            </Button>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            to={`/admin/preview/courses/${data.course.id}/lessons/${lesson.id}`}
                          >
                            معاينة
                          </Button>
                        </div>
                      </div>
                      {expanded ? (
                        <div id={`abv-up-${lesson.id}`} className="abv-lesson__uploader">
                          {mentorWaiting ? (
                            <p className="abv-warn">
                              للمرشد مقطع لهذا الدرس ينتظر مراجعتك. إن رفعت مقطعاً الآن فسيُعتمد
                              مقطعك، ولن يُقبل اعتماد مقطع المرشد الأقدم بعده.
                            </p>
                          ) : null}
                          <LessonVideoUploader
                            lessonId={lesson.id}
                            mode="admin"
                            onBehalfOf={mentorName}
                            onChange={reload}
                          />
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        ))
      )}
    </>
  );
}
