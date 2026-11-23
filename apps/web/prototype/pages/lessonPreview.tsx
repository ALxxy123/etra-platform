import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { lessonVideoSource } from "@etra/validators";
import { AnalyticsEvent, track } from "../../lib/analytics";
import { BunnyVideo } from "../components/BunnyVideo";
import { Button } from "../components/Button/Button";
import { Container } from "../components/Container/Container";
import {
  EtraVideoPlayer,
  type PlaybackSession,
} from "../components/EtraVideoPlayer/EtraVideoPlayer";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import {
  YouTubeVideo,
  type PlaybackClock,
} from "../components/YouTubeVideo/YouTubeVideo";
import { backendGet, backendPost } from "../lib/backendClient";
import { useBackendResource } from "../lib/useBackendResource";
import "./learn.css";
import "./lessonPreview.css";

type LessonPreview = {
  lesson: {
    id: string;
    title: string;
    description: string | null;
    type: "VIDEO" | "PDF" | "FILE" | "TEXT";
    durationSeconds: number;
    content: string | null;
  };
  course: { slug: string; title: string };
  video: "platform" | "bunny" | "url" | null;
  videoUrl: string | null;
};

const EMPTY: LessonPreview = {
  lesson: {
    id: "",
    title: "",
    description: null,
    type: "VIDEO",
    durationSeconds: 0,
    content: null,
  },
  course: { slug: "", title: "" },
  video: null,
  videoUrl: null,
};

/** مشغّل Bunny يحتاج رابطاً موقّعاً يصدره الخادم لدرس المعاينة وحده. */
function BunnyPreview({
  lessonId,
  title,
  clockRef,
}: {
  lessonId: string;
  title: string;
  clockRef: React.MutableRefObject<PlaybackClock | null>;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setUrl(null);
    setFailed(false);
    backendGet<{ url: string }>(
      `/lesson-previews/${lessonId}/bunny-playback`,
      false,
    )
      .then((data) => {
        if (!cancelled) setUrl(data.url);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  if (failed) {
    return <p className="lesson-preview__note">تعذّر تجهيز المقطع. أعد تحميل الصفحة.</p>;
  }
  if (!url) {
    return (
      <div className="learn-video-frame learn-video-frame--placeholder">
        جارٍ تجهيز الفيديو...
      </div>
    );
  }
  return (
    <div className="learn-video-wrapper">
      <BunnyVideo url={url} title={title} clockRef={clockRef} />
    </div>
  );
}

/**
 * جسم المعاينة. درس «نص» فيه مقطع مرفوع يعرض المقطع ثم النص — كصفحة الدرس
 * للطالب منذ 1.90.2. ودرس «ملف» فيه مقطع مرفوع يعرض المقطع وحده: المرفقات
 * لا تُعرض في المعاينة.
 */
function PreviewBody({ preview }: { preview: LessonPreview }) {
  const { lesson } = preview;
  const uploaded = preview.video === "platform" || preview.video === "bunny";

  if (lesson.type === "TEXT") {
    return (
      <>
        {uploaded ? <PreviewVideo preview={preview} /> : null}
        {lesson.content ? (
          <div className="learn-text-content">
            {lesson.content
              .split("\n")
              .map((line, index) =>
                line.trim() ? <p key={index}>{line}</p> : <br key={index} />,
              )}
          </div>
        ) : uploaded ? null : (
          <p className="lesson-preview__note">لا يوجد نص لهذا الدرس.</p>
        )}
      </>
    );
  }

  return <PreviewVideo preview={preview} />;
}

function PreviewVideo({ preview }: { preview: LessonPreview }) {
  const clockRef = useRef<PlaybackClock | null>(null);
  const [fileFailed, setFileFailed] = useState(false);
  const { lesson } = preview;

  if (preview.video === "platform") {
    return (
      <div className="learn-video-wrapper">
        <EtraVideoPlayer
          loadSession={() =>
            backendPost<PlaybackSession>(
              `/lesson-previews/${lesson.id}/playback-session`,
              {},
              false,
            )
          }
          title={lesson.title}
          clockRef={clockRef}
        />
      </div>
    );
  }

  if (preview.video === "bunny") {
    return (
      <BunnyPreview
        lessonId={lesson.id}
        title={lesson.title}
        clockRef={clockRef}
      />
    );
  }

  const source = lessonVideoSource(preview.videoUrl);
  if (source?.kind === "youtube") {
    return (
      <YouTubeVideo
        videoId={source.videoId}
        title={lesson.title}
        clockRef={clockRef}
      />
    );
  }
  if (source?.kind === "file" && preview.videoUrl && !fileFailed) {
    return (
      <div className="learn-video-wrapper">
        <video
          className="learn-video-frame"
          src={preview.videoUrl}
          controls
          controlsList="nodownload"
          playsInline
          onError={() => setFileFailed(true)}
        />
      </div>
    );
  }

  // ملف مرفق، أو رابط لا يُشغَّل: المعاينة مشاهدة، ولا نخترع محتوى بديلاً.
  return (
    <p className="lesson-preview__note">
      محتوى هذا الدرس غير متاح للعرض هنا. افتح صفحة المعسكر للاطلاع على المنهج
      كاملاً.
    </p>
  );
}

/**
 * درس المعاينة المجانية — يفتحه الزائر من منهج المعسكر **بلا حساب**.
 *
 * الخادم هو الحَكَم: `/lesson-previews/:id` لا يردّ إلا درساً علّمه المرشد
 * معاينةً في معسكر منشور، وأي درس آخر ٤٠٤. الصفحة لا تعرض مرفقات ولا واجبات
 * ولا تحفظ تقدّماً — مشاهدة ثم دعوة للتسجيل.
 */
export function LessonPreviewPublicPage() {
  const { slug, lessonId } = useParams<{ slug: string; lessonId: string }>();
  const resource = useBackendResource<LessonPreview>({
    path: lessonId ? `/lesson-previews/${lessonId}` : null,
    initial: EMPTY,
    auth: false,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل درس المعاينة.",
  });
  const preview = resource.data;
  const loaded = resource.status === "success" && preview.lesson.id !== "";

  useEffect(() => {
    if (!loaded) return;
    track(AnalyticsEvent.LESSON_PREVIEW_VIEWED, {
      lesson_id: preview.lesson.id,
      course_slug: preview.course.slug,
    });
  }, [loaded, preview.lesson.id, preview.course.slug]);

  if (!loaded) {
    return (
      <Container className="lesson-preview">
        <DashboardResourceState
          state={resource}
          emptyTitle="الدرس غير متاح"
          notFoundTitle="الدرس غير متاح للمعاينة"
          notFoundDescription="ربما أُزيل من المعاينة المجانية. تصفّح المعسكرات لترى المتاح الآن."
          onRetry={resource.retry}
        >
          {() => null}
        </DashboardResourceState>
        <div className="lesson-preview__fallback">
          <Button to={slug ? `/bootcamps/${slug}` : "/bootcamps"}>
            العودة إلى المعسكر
          </Button>
        </div>
      </Container>
    );
  }

  // الرابط يحمل اسم المعسكر للقراءة فقط؛ الحقيقة ما يقوله الخادم عن الدرس.
  if (slug !== preview.course.slug) {
    return (
      <Navigate
        to={`/bootcamps/${preview.course.slug}/preview/${preview.lesson.id}`}
        replace
      />
    );
  }

  const bootcampPath = `/bootcamps/${preview.course.slug}`;
  return (
    <Container className="lesson-preview">
      <Link className="lesson-preview__back" to={bootcampPath}>
        <ArrowRight aria-hidden size={16} strokeWidth={2} />
        {preview.course.title}
      </Link>

      <header className="lesson-preview__head">
        <span className="lesson-preview__tag">معاينة مجانية</span>
        <h1>{preview.lesson.title}</h1>
        {preview.lesson.description ? (
          <p>{preview.lesson.description}</p>
        ) : null}
      </header>

      <PreviewBody preview={preview} />

      <aside className="lesson-preview__cta" aria-labelledby="lesson-preview-cta">
        <div>
          <h2 id="lesson-preview-cta">هذا درس واحد من «{preview.course.title}»</h2>
          <p>
            اطّلع على المنهج كاملاً والمواعيد والسعر، وسجّل لتكمل بقية الدروس.
          </p>
        </div>
        <Button to={bootcampPath} variant="primary" size="lg">
          تفاصيل المعسكر والتسجيل
        </Button>
      </aside>
    </Container>
  );
}
