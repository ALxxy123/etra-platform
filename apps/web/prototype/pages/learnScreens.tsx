import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CirclePlay, FileText, FolderOpen, Paperclip } from 'lucide-react'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { HtmlAttachmentPreviewButton } from '../components/HtmlAttachmentPreview/HtmlAttachmentPreview'
import {
  YouTubeVideo,
  type PlaybackClock,
  type PlaybackSeek,
} from '../components/YouTubeVideo/YouTubeVideo'
import { LessonVideoNotes } from '../components/LessonVideoNotes/LessonVideoNotes'
import { LessonTutor } from '../components/LessonTutor/LessonTutor'
import { lessonVideoSource } from '@etra/validators'
import { BunnyVideo } from '../components/BunnyVideo'
import { EtraVideoPlayer, type PlaybackSession } from '../components/EtraVideoPlayer/EtraVideoPlayer'
import { QuizAttemptReview } from '../components/QuizAttemptReview/QuizAttemptReview'
import {
  BootcampContentAudit,
  type AuditRole,
} from '../components/BootcampContentAudit/BootcampContentAudit'
import type { AttemptReview } from '../lib/studentWork'
import { createProgressSaver, watchDelta } from '../lib/lessonWatch'
import { formatPlayerTime } from '../lib/youtubePlayer'
import {
  backendErrorMessage,
  backendGet,
  backendPost,
} from '../lib/backendClient'
import { formatArNumber, formatArPercent, formatLessonsCount } from '../lib/formatAr'
import { isStoredLessonHtml } from '../lib/htmlAttachment'
import { AnalyticsEvent, track } from '../../lib/analytics'
import './student-dashboard.css'
import './learn.css'

// ---------------------------------------------------------------------------
// عقود الباكند — مطابقة لما يعيده `GET /courses/:id/structure` فعلياً
// ---------------------------------------------------------------------------

export type LessonQuiz = {
  id: string
  title: string
  description?: string | null
  passingScore: number
  timeLimitMin?: number | null
  maxAttempts: number
  _count?: { questions: number }
}

export type LessonResource = {
  id: string
  title: string
  fileUrl: string
  fileType?: string | null
}

export type CourseLesson = {
  id: string
  title: string
  description?: string | null
  type: 'VIDEO' | 'PDF' | 'FILE' | 'TEXT'
  order: number
  isPreview: boolean
  /** موافقة الأدمن على علامة المعاينة؛ فارغ مع `isPreview` = طلب معلَّق. */
  previewApprovedAt?: string | null
  bunnyVideoId?: string | null
  /** مقطع CranL المعتمد — يسبق Bunny والرابط في التشغيل. */
  videoUploadId?: string | null
  videoUrl?: string | null
  durationSeconds: number
  content?: string | null
  /** عدد المقاطع المرفوعة عبر المنصة التي تنتظر موافقة الإدارة لهذا الدرس. */
  _count?: { videoUploads: number }
  resources: LessonResource[]
  quizzes: LessonQuiz[]
}

export type CourseModule = {
  id: string
  title: string
  description?: string | null
  order: number
  lessons: CourseLesson[]
}

export type CourseStructure = {
  id: string
  title: string
  description?: string | null
  level?: string | null
  modules: CourseModule[]
  category?: { name?: string | null } | null
}

type LessonProgressRow = {
  lessonId: string
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED'
  watchedSeconds: number
}

type EnrollmentProgress = {
  id: string
  progressPercent: number
  status: string
  lessonProgress: LessonProgressRow[]
}

// ---------------------------------------------------------------------------
// أدوات مشتركة
// ---------------------------------------------------------------------------

type Async<T> =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ready'; data: T }

/** التقاطع يوزَّع على أعضاء الاتحاد، فيبقى التمييز بـ`state` صالحاً للتضييق. */
type AsyncHandle<T> = Async<T> & { reload: () => void }

/**
 * `useBackendData` يبتلع الأخطاء ويعيد القيمة الابتدائية، وهو مقبول للوحات
 * الملخّص لكنه كارثي هنا: «لست مسجّلاً في هذه الدورة» يظهر كدورة فارغة. هذا
 * الخطّاف يُبقي الخطأ ظاهراً.
 */
function useAsync<T>(load: () => Promise<T>, deps: unknown[]): AsyncHandle<T> {
  const [result, setResult] = useState<Async<T>>({ state: 'loading' })
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    setResult({ state: 'loading' })
    load()
      .then((data) => {
        if (!cancelled) setResult({ state: 'ready', data })
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setResult({
            state: 'error',
            message: backendErrorMessage(error, 'تعذّر تحميل البيانات'),
          })
        }
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, nonce])

  return { ...result, reload: () => setNonce((n) => n + 1) }
}

function flattenLessons(course: CourseStructure): CourseLesson[] {
  return course.modules.flatMap((m) => m.lessons)
}

function durationLabel(seconds: number): string {
  if (seconds <= 0) return 'بدون مدة محددة'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${formatArNumber(minutes)} دقيقة`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest
    ? `${formatArNumber(hours)} ساعة و${formatArNumber(rest)} دقيقة`
    : `${formatArNumber(hours)} ساعة`
}

const LESSON_TYPE_ICON: Record<CourseLesson['type'], React.ReactNode> = {
  VIDEO: <CirclePlay size={15} strokeWidth={1.8} aria-hidden />,
  TEXT: <FileText size={15} strokeWidth={1.8} aria-hidden />,
  PDF: <FileText size={15} strokeWidth={1.8} aria-hidden />,
  FILE: <Paperclip size={15} strokeWidth={1.8} aria-hidden />,
}
const SIDEBAR_LESSON_ICON: Record<CourseLesson['type'], React.ReactNode> = {
  VIDEO: <CirclePlay size={14} strokeWidth={1.8} aria-hidden />,
  TEXT: <FileText size={14} strokeWidth={1.8} aria-hidden />,
  PDF: <FileText size={14} strokeWidth={1.8} aria-hidden />,
  FILE: <FolderOpen size={14} strokeWidth={1.8} aria-hidden />,
}

function LearnMessage({
  title,
  text,
  action,
}: {
  title: string
  text: string
  action?: React.ReactNode
}) {
  return (
    <div className="learn-message">
      <h2>{title}</h2>
      <p>{text}</p>
      {/* غلاف صريح: حالات الخطأ تحمل زرّين، والشظية لا تُنتج عنصراً يُنسَّق. */}
      {action ? <div className="learn-message__actions">{action}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------------------
// صفحة الدورة — الهيكل الحقيقي وحالة الإكمال
// ---------------------------------------------------------------------------

/**
 * وضع الشاشة: طالبٌ يتعلّم، أو مسؤولٌ يعاين ما رُفع قبل نشره.
 *
 * الشاشتان واحدة عمداً. معاينةٌ تُبنى بمكوّن ثانٍ تفترق عن الأصل بصمت بعد
 * تعديلين، فيفحص الأدمن شيئاً لا يراه الطالب — وهذا نقيض غرضها.
 *
 * `basePath` يُبقي شكل المسار واحداً (`{basePath}/:courseId/lessons/:lessonId`)
 * فلا تتفرّع بناة الروابط، و`backTo` وجهة الخروج من الشاشة.
 */
export type LearnViewProps = {
  /** معاينة إدارية: بلا قراءة تقدّم ولا كتابته. */
  preview?: boolean
  /** جذر مسار الدروس. الافتراضي مسار الطالب. */
  basePath?: string
  /** وجهة زرّ الرجوع عند تعذّر التحميل أو الخروج من المعاينة. */
  backTo?: string
  /** دور المعاين — يُظهر «ما أرفقه المرشد» بحلول الاختبارات. للمعاينة وحدها. */
  auditRole?: AuditRole
}

const STUDENT_BASE_PATH = '/student/courses'
const STUDENT_BACK_TO = '/student/bootcamps'

/** تقدّمٌ صفريّ للمعاينة: لا نداء شبكة، وبقيّة الشاشة تقرأه كما تقرأ الحقيقي. */
const EMPTY_PROGRESS: EnrollmentProgress = {
  id: 'preview',
  progressPercent: 0,
  status: 'PREVIEW',
  lessonProgress: [],
}

/**
 * مسار قراءة التقدّم، أو `null` إن وجب ألّا يُنادى.
 *
 * دالّة نقيّة مصدَّرة لا شرطٌ مدفونٌ في الخطّاف: القاعدة التي تحرسها أمنية —
 * `/enrollments/*` كلّه `@Roles(STUDENT)` — وقاعدة أمنية بلا اختبار تعود بصمت
 * بعد أول إعادة صياغة.
 */
export function progressRequestPath(
  courseId: string | undefined,
  preview: boolean,
): string | null {
  if (preview || !courseId) return null
  return `/enrollments/${courseId}/progress`
}

/**
 * شريط يُعلن أن ما يُعرض معاينة.
 *
 * بلا إعلان صريح يظنّ الأدمن أنه في حساب طالب فيتوقّع أن يُحفظ ما يفعله —
 * ولا يُحفظ شيء. والصراحة هنا أيضاً حماية: لا يُبلَّغ عن «تقدّم لا يُحفظ» عطلاً.
 */
function PreviewBanner({ backTo }: { backTo: string }) {
  return (
    <div className="learn-preview-banner" role="status">
      <div>
        <strong>معاينة كطالب</strong>
        <span>
          هذه الشاشة نفسها التي يراها المشترك. لا يُحتسب تقدّم ولا تُصدر شهادة،
          ولا يُحفظ شيء ممّا تفعله هنا.
        </span>
      </div>
      <Button to={backTo} variant="secondary" size="sm">
        إنهاء المعاينة
      </Button>
    </div>
  )
}

function useCourseLearning(courseId?: string, preview = false) {
  const structure = useAsync(
    () =>
      courseId
        ? backendGet<CourseStructure>(`/courses/${courseId}/structure`)
        : Promise.reject(new Error('missing_course')),
    [courseId],
  )
  /*
   * في المعاينة لا يُنادى `/enrollments/*` إطلاقاً.
   *
   * المتحكّم كلّه `@Roles(STUDENT)`، فالأدمن والمرشد يرتدّان ٤٠٣ — والشاشة
   * كانت ستُظهر خطأً على معاينة سليمة. والعلاج ليس توسيع الصلاحية: المعاينة
   * لا تقدّم لها أصلاً، ولا يصحّ أن تُكتب صفوف تقدّمٍ لمن ليس طالباً.
   */
  const progress = useAsync(() => {
    const path = progressRequestPath(courseId, preview)
    if (path) return backendGet<EnrollmentProgress>(path)
    // المعاينة تحصل على تقدّم صفريّ؛ وغياب المعرّف وحده خطأ.
    return preview
      ? Promise.resolve(EMPTY_PROGRESS)
      : Promise.reject(new Error('missing_course'))
  }, [courseId, preview])
  return { structure, progress }
}

export function StudentCoursePage({
  preview = false,
  basePath = STUDENT_BASE_PATH,
  backTo = STUDENT_BACK_TO,
  auditRole,
}: LearnViewProps = {}) {
  const { courseId } = useParams<{ courseId: string }>()
  const { structure, progress } = useCourseLearning(courseId, preview)

  const completedIds = useMemo(() => {
    if (progress.state !== 'ready') return new Set<string>()
    return new Set(
      progress.data.lessonProgress
        .filter((row) => row.status === 'COMPLETED')
        .map((row) => row.lessonId),
    )
  }, [progress])

  if (structure.state === 'loading') {
    return <LearnMessage title="جارٍ التحميل" text="نجهّز محتوى المعسكر..." />
  }
  if (structure.state === 'error') {
    return (
      <LearnMessage
        title="تعذّر فتح المعسكر"
        text={structure.message}
        action={
          <>
            {/*
              انقطاع شبكة عابر كان يترك الطالب في طريق مسدود: الخروج والعودة
              هما سبيله الوحيد لإعادة المحاولة. و`reload` كانت متاحة في
              الخطّاف بلا زرّ يستدعيها.
            */}
            <Button onClick={structure.reload} variant="primary">
              أعد المحاولة
            </Button>
            <Button to={backTo} variant="secondary">
              {preview ? 'إنهاء المعاينة' : 'العودة لمعسكراتي'}
            </Button>
          </>
        }
      />
    )
  }

  const course = structure.data
  const lessons = flattenLessons(course)
  const totalSeconds = lessons.reduce((sum, l) => sum + l.durationSeconds, 0)
  const percent = progress.state === 'ready' ? progress.data.progressPercent : 0
  const firstUnfinished = lessons.find((l) => !completedIds.has(l.id)) ?? lessons[0]

  return (
    <section className="student-page">
      {preview ? <PreviewBanner backTo={backTo} /> : null}

      <div className="student-page__header">
        <div>
          <p className="student-page__eyebrow">
            {course.category?.name ?? 'معسكر'} · {formatArNumber(lessons.length)} درساً ·{' '}
            {durationLabel(totalSeconds)}
          </p>
          <h1>{course.title}</h1>
        </div>
        {firstUnfinished ? (
          <div className="student-page__action">
            <Button
              to={`${basePath}/${course.id}/lessons/${firstUnfinished.id}`}
              variant="primary"
            >
              {preview
                ? 'افتح أول درس'
                : percent > 0
                  ? 'متابعة التعلّم'
                  : 'ابدأ المعسكر'}
            </Button>
          </div>
        ) : null}
      </div>

      {/* نسبة الإتمام بيان تقدّمٍ لا وجود له في المعاينة: صفرٌ دائم يُقرأ عطلاً. */}
      {preview ? null : (
        <article className="student-panel learn-course-progress">
          <div>
            <strong>{formatArPercent(percent)}</strong>
            <span>نسبة الإتمام</span>
          </div>
          <div className="student-progress" aria-label={`نسبة التقدّم ${percent}%`}>
            <span style={{ width: `${percent}%` }} />
          </div>
          <p>
            {formatArNumber(completedIds.size)} من {formatArNumber(lessons.length)} درساً مكتمل
            {percent >= 100 ? ' — شهادتك جاهزة في صفحة الشهادات.' : ''}
          </p>
        </article>
      )}

      {course.modules.length ? (
        <div className="learn-modules">
          {course.modules.map((module, moduleIndex) => (
            <article className="student-panel" key={module.id}>
              <h2 className="student-panel__title">
                الوحدة {formatArNumber(moduleIndex + 1)} · {module.title}
              </h2>
              {module.description ? (
                <p className="learn-module__desc">{module.description}</p>
              ) : null}
              {module.lessons.length ? (
                <ol className="learn-lesson-list">
                  {module.lessons.map((lesson) => {
                    const done = completedIds.has(lesson.id)
                    return (
                      <li key={lesson.id} className={done ? 'is-done' : ''}>
                        <Link to={`${basePath}/${course.id}/lessons/${lesson.id}`}>
                          <span className="learn-lesson-list__mark" aria-hidden="true">
                            {done ? '✓' : LESSON_TYPE_ICON[lesson.type]}
                          </span>
                          <span className="learn-lesson-list__title">
                            {lesson.title}
                            {lesson.quizzes.length ? (
                              <em> · يتضمن اختباراً</em>
                            ) : null}
                          </span>
                          <span className="learn-lesson-list__meta">
                            {lesson.durationSeconds > 0
                              ? durationLabel(lesson.durationSeconds)
                              : ''}
                          </span>
                        </Link>
                        <span className="learn-lesson-list__status">
                          {done ? (
                            <Badge tone="success">مكتمل</Badge>
                          ) : (
                            <Badge tone="gray">لم يبدأ</Badge>
                          )}
                        </span>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <p className="student-empty-line">لم تُضَف دروس لهذه الوحدة بعد.</p>
              )}
            </article>
          ))}
        </div>
      ) : (
        <article className="student-panel">
          <p className="student-empty-line">
            لم يُنشر محتوى هذا المعسكر بعد. سيصلك إشعار فور إضافة الدروس.
          </p>
        </article>
      )}

      {preview && auditRole ? (
        <BootcampContentAudit
          courseId={course.id}
          modules={course.modules}
          role={auditRole}
          lessonHref={(lessonId) => `${basePath}/${course.id}/lessons/${lessonId}`}
        />
      ) : null}
    </section>
  )
}

// ---------------------------------------------------------------------------
// مشغّل الدرس
// ---------------------------------------------------------------------------

/** ثوانٍ يجب بلوغها قبل السماح بالإكمال — يطابق شرط الباكند (٩٠٪). */
function requiredSeconds(lesson: CourseLesson): number {
  return lesson.durationSeconds > 0 ? Math.ceil(lesson.durationSeconds * 0.9) : 0
}

/**
 * مشغّل إترا يرسل زمن التشغيل من أحداث الفيديو. بقيّة مصادر الفيديو تُقاس
 * من ساعة المشغّل. تُجمع مشاهدة الجلسة مع الرصيد المحفوظ ولو تأخّر تحميله.
 */
function useWatchTimer(lesson: CourseLesson | undefined, initialSeconds: number) {
  const [sessionSeconds, setSessionSeconds] = useState(0)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const clockRef = useRef<PlaybackClock | null>(null)
  const nativeRemainder = useRef(0)
  const nativeWatch = lesson?.type === 'VIDEO' && Boolean(lesson.videoUploadId)
  const duration = lesson?.durationSeconds ?? 0
  const onNativeWatch = useCallback((delta: number) => {
    const total = nativeRemainder.current + delta
    const wholeSeconds = Math.floor(total)
    nativeRemainder.current = total - wholeSeconds
    if (wholeSeconds > 0) setSessionSeconds((seconds) => seconds + wholeSeconds)
  }, [])

  useEffect(() => {
    if (!lesson || duration <= 0 || nativeWatch) return
    let previous: number | null = null
    let lastTick = performance.now()
    const tick = window.setInterval(() => {
      const now = performance.now()
      const elapsed = (now - lastTick) / 1000
      lastTick = now
      const source: PlaybackClock | null = videoRef.current ?? clockRef.current
      if (document.visibilityState !== 'visible') {
        previous = null
        return
      }
      const delta = lesson.type === 'VIDEO' ? watchDelta(source, previous, elapsed) : Math.min(elapsed, 1)
      previous = source?.currentTime ?? null
      if (delta > 0) setSessionSeconds((seconds) => seconds + delta)
    }, 1000)
    return () => window.clearInterval(tick)
  }, [duration, lesson, nativeWatch])

  return {
    seconds: duration > 0 ? Math.min(duration, initialSeconds + sessionSeconds) : initialSeconds,
    videoRef,
    clockRef,
    onNativeWatch: nativeWatch && duration > 0 ? onNativeWatch : undefined,
  }
}

/** مقطع رفعه المرشد أو الأدمن عبر المنصة — يُعرض أيّاً كان نوع الدرس. */
function hasUploadedVideo(lesson: CourseLesson) {
  return Boolean(lesson.videoUploadId || lesson.bunnyVideoId)
}

type LessonMediaProps = {
  lesson: CourseLesson
  videoRef: React.MutableRefObject<HTMLVideoElement | null>
  clockRef: React.MutableRefObject<PlaybackClock | null>
  seekRef: PlaybackSeek
  onNativeWatch?: (seconds: number) => void
}

/*
 * درس «ملف» أو «نص» قد يحمل مقطعاً رفعته الإدارة نيابةً عن المرشد (1.90.2).
 * المقطع يُعرض أولاً ثم الملف أو النص تحته — لا يُخفي أحدهما الآخر.
 */
function LessonMedia(props: LessonMediaProps) {
  if (props.lesson.type !== 'VIDEO' && hasUploadedVideo(props.lesson)) {
    return (
      <div className="learn-media-stack">
        <LessonMediaBody {...props} videoOnly />
        <LessonMediaBody {...props} />
      </div>
    )
  }
  return <LessonMediaBody {...props} />
}

function LessonMediaBody({
  lesson,
  videoRef,
  clockRef,
  seekRef,
  onNativeWatch,
  videoOnly = false,
}: LessonMediaProps & { videoOnly?: boolean }) {
  const playback = useAsync(
    () =>
      // نسخة الملف/النص في درسٍ مكدّس لا تعرض المقطع، فلا تطلب رابطه.
      lesson.bunnyVideoId && (videoOnly || lesson.type === 'VIDEO')
        ? backendGet<{ url: string }>(`/storage/video/${lesson.bunnyVideoId}/playback`)
        : Promise.resolve(null),
    [lesson.bunnyVideoId, videoOnly, lesson.type],
  )
  const source = lessonVideoSource(lesson.videoUrl)
  const [fileFailed, setFileFailed] = useState(false)

  if (lesson.type === 'TEXT' && !videoOnly) {
    return lesson.content ? (
      <div className="learn-text-content">
        {lesson.content.split('\n').map((line, index) =>
          line.trim() ? <p key={index}>{line}</p> : <br key={index} />,
        )}
      </div>
    ) : (
      <p className="student-empty-line">لا يوجد نص لهذا الدرس.</p>
    )
  }

  if ((lesson.type === 'PDF' || lesson.type === 'FILE') && !videoOnly) {
    const file = lesson.resources[0]
    return file ? (
      <div className="learn-file-box">
        <strong>{file.title}</strong>
        <a href={file.fileUrl} target="_blank" rel="noreferrer" className="etra-btn etra-btn--primary etra-btn--md">
          فتح الملف
        </a>
      </div>
    ) : (
      <p className="student-empty-line">لم يُرفَق ملف هذا الدرس بعد.</p>
    )
  }

  // VIDEO
  /*
   * مقطع CranL: جلسة مشاهدة مؤقتة يصدرها الخادم بعد فحص الصلاحية، ومشغّل HLS
   * يختار الجودة بحسب الاتصال. المفتاح معرّف الدرس فيُستكمل من آخر موضع.
   */
  if (lesson.videoUploadId) {
    return (
      <div className="learn-video-wrapper">
        <EtraVideoPlayer
          loadSession={() =>
            backendPost<PlaybackSession>('/lesson-videos/playback-session', { lessonId: lesson.id })
          }
          title={lesson.title}
          clockRef={clockRef}
          seekRef={seekRef}
          onWatch={onNativeWatch}
          resumeKey={lesson.id}
        />
      </div>
    )
  }

  if (lesson.bunnyVideoId) {
    if (playback.state === 'loading') {
      return <div className="learn-video-frame learn-video-frame--placeholder">جارٍ تجهيز الفيديو...</div>
    }
    if (playback.state === 'error') {
      return <p className="student-empty-line">{playback.message}</p>
    }
    if (playback.data?.url) {
      return (
        <div className="learn-video-wrapper">
          <BunnyVideo url={playback.data.url} title={lesson.title} clockRef={clockRef} seekRef={seekRef} />
        </div>
      )
    }
  }

  /*
   * درس YouTube يمرّ بمشغّل إترا لا بإطار YouTube المكشوف: الإطار الأصلي يعرض
   * اسم القناة و«Watch on YouTube» وقائمة «نسخ رابط الفيديو» — أي أنه يسلّم
   * رابط الدرس المدفوع لكل من يفتحه — كما أن ملء الشاشة فيه يخرج بالطالب من
   * الموقع. `YouTubeVideo` يخفي ذلك كلّه ويملأ الشاشة داخل إترا.
   */
  if (source?.kind === 'youtube') {
    return (
      <YouTubeVideo videoId={source.videoId} title={lesson.title} clockRef={clockRef} seekRef={seekRef} />
    )
  }

  if (source?.kind === 'file' && lesson.videoUrl) {
    /*
     * عنصر `<video>` لا يُظهر شيئاً حين يفشل الملف: يبقى أسود على 0:00 فيظنّ
     * الطالب العيب في جهازه. فشلُه يُقال بكلمات.
     */
    if (fileFailed) return <VideoLinkProblem />
    return (
      <div className="learn-video-wrapper">
        <video
          ref={videoRef}
          className="learn-video-frame"
          src={lesson.videoUrl}
          controls
          controlsList="nodownload"
          playsInline
          onError={() => setFileFailed(true)}
        />
      </div>
    )
  }

  /*
   * لا مقطع معتمد. رفعةٌ تنتظر الإدارة تعني أن الدرس ليس ناقصاً بل في الطابور —
   * والفرق بين الرسالتين هو الفرق بين «المرشد تكاسل» و«الطابور يتحرّك».
   * وتسبق رسالة الرابط المعطوب: مرشدٌ استبدل رابط Drive برفعةٍ تُراجَع أصلح ما عليه.
   */
  if ((lesson._count?.videoUploads ?? 0) > 0) {
    return <p className="student-empty-line">الفيديو قيد مراجعة الإدارة.</p>
  }

  /*
   * رابط محفوظ لا يشغّله المشغّل (مشاركة Google Drive مثلاً). كان يبلغ `<video>`
   * فيبقى أسود على 0:00. الخادم صار يرفضه عند الحفظ، وهذا لما حُفظ قبل ذلك.
   */
  if (source?.kind === 'unsupported') return <VideoLinkProblem />

  return <p className="student-empty-line">لم يُرفَع فيديو هذا الدرس بعد.</p>
}

function VideoLinkProblem() {
  return (
    <p className="student-empty-line student-empty-line--error" role="alert">
      تعذّر تشغيل فيديو هذا الدرس: رابطه لا يعمل داخل المنصة. المشكلة ليست في
      جهازك، وتُصلَح من جهة المرشد — وإن طال الأمر فراسل الدعم.
    </p>
  )
}

export function StudentLessonPage(props: LearnViewProps = {}) {
  const { courseId, lessonId } = useParams<{ courseId: string; lessonId: string }>()
  return <StudentLessonContent key={`${courseId}:${lessonId}:${Boolean(props.preview)}`} {...props} />
}

function StudentLessonContent({
  preview = false,
  basePath = STUDENT_BASE_PATH,
  backTo = STUDENT_BACK_TO,
}: LearnViewProps = {}) {
  const { courseId, lessonId } = useParams<{ courseId: string; lessonId: string }>()
  const navigate = useNavigate()
  const { structure, progress } = useCourseLearning(courseId, preview)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const course = structure.state === 'ready' ? structure.data : null
  const lessons = useMemo(() => (course ? flattenLessons(course) : []), [course])
  const index = lessons.findIndex((l) => l.id === lessonId)
  const lesson = index >= 0 ? lessons[index] : undefined

  const savedProgress =
    progress.state === 'ready'
      ? progress.data.lessonProgress.find((row) => row.lessonId === lessonId)
      : undefined
  const alreadyDone = savedProgress?.status === 'COMPLETED'

  const { seconds, videoRef, clockRef, onNativeWatch } = useWatchTimer(
    lesson,
    savedProgress?.watchedSeconds ?? 0,
  )
  const seekRef = useRef<((at: number) => void) | null>(null)
  const playerPanelRef = useRef<HTMLElement>(null)

  function readVideoTime() {
    const video = videoRef.current
    if (video && video.readyState >= HTMLMediaElement.HAVE_METADATA) return video.currentTime
    return seekRef.current ? clockRef.current?.currentTime ?? null : null
  }

  function seekVideo(at: number) {
    const video = videoRef.current
    try {
      if (video && video.readyState >= HTMLMediaElement.HAVE_METADATA) {
        video.currentTime = Math.min(at, video.duration || at)
      } else if (seekRef.current) {
        seekRef.current(at)
      } else {
        return false
      }
      playerPanelRef.current?.scrollIntoView({ block: 'start' })
      return true
    } catch {
      return false
    }
  }

  /*
   * فتحُ درسٍ ليس تقدّماً: `lesson_progress` لا يُنشأ صفّه إلا بأول حفظ، فدرسٌ
   * فُتح وتُرك لا يترك أثراً في القاعدة أبداً. هذا الحدث هو الشيء الوحيد الذي
   * يفصل «لم يفتحه» عن «فتحه ولم يكمله» — وهما تسرّبان مختلفان تماماً.
   *
   * وفي المعاينة لا يُرسل: المرشد يتفقّد درسه، لا يتعلّمه.
   */
  useEffect(() => {
    if (!lesson || preview) return
    track(AnalyticsEvent.LESSON_STARTED, {
      courseId,
      lessonId: lesson.id,
      alreadyCompleted: alreadyDone,
    })
  }, [alreadyDone, courseId, lesson, preview])

  /*
   * يسجّل فتح الدرس في الخادم مرة واحدة. الخادم يقيس مدة المشاهدة من هذه
   * اللحظة ولا يقبل الإكمال بدونها — العدّاد في المتصفح يُعرض فقط ولا يُصدَّق.
   */
  const saverRef = useRef<ReturnType<typeof createProgressSaver> | null>(null)
  const progressReady = progress.state === 'ready'
  useEffect(() => {
    if (!lesson || preview || !progressReady || alreadyDone) return
    const saver = createProgressSaver((watchedSeconds) => backendPost('/enrollments/progress', {
      lessonId: lesson.id, watchedSeconds, completed: false,
    }, true, { keepalive: true }), savedProgress?.watchedSeconds ?? 0)
    saverRef.current = saver
    const flush = () => { void saver.flush().then(() => {
      setNotice((current) => current?.text === 'تعذّر حفظ المشاهدة مؤقتاً — سنعيد المحاولة تلقائياً.' ? null : current)
    }).catch(() => {
      setNotice({ tone: 'error', text: 'تعذّر حفظ المشاهدة مؤقتاً — سنعيد المحاولة تلقائياً.' })
    }) }
    flush()
    const timer = window.setInterval(flush, 15_000)
    const hidden = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', flush)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', flush)
      void saver.flush().catch(() => undefined)
      if (saverRef.current === saver) saverRef.current = null
    }
  }, [lesson, preview, progressReady, alreadyDone, savedProgress])

  useEffect(() => {
    saverRef.current?.update(seconds)
  }, [seconds])

  const needed = lesson ? requiredSeconds(lesson) : 0
  const remaining = Math.max(0, needed - Math.floor(seconds))
  const canComplete = Boolean(lesson) && remaining === 0

  const markComplete = useCallback(async () => {
    // حارس ثانٍ: في المعاينة لا يُصيَّر الزرّ أصلاً، ولا كتابة تقدّم بحال.
    if (!lesson || preview) return
    setSaving(true)
    setNotice(null)
    try {
      await saverRef.current?.flush()
      const result = await backendPost<{ progressPercent: number; completed: boolean }>(
        '/enrollments/progress',
        { lessonId: lesson.id, watchedSeconds: Math.floor(seconds), completed: true },
      )
      progress.reload()
      track(AnalyticsEvent.LESSON_COMPLETED, {
        courseId,
        lessonId: lesson.id,
        watchedSeconds: seconds,
        courseCompleted: result.completed,
      })
      setNotice({
        tone: 'ok',
        text: result.completed
          ? 'أكملت المعسكر بالكامل — شهادتك قيد الإصدار.'
          : `تم حفظ التقدّم (${formatArPercent(result.progressPercent)}).`,
      })
      const next = lessons[index + 1]
      if (next && !result.completed) {
        window.setTimeout(
          () => navigate(`${basePath}/${courseId}/lessons/${next.id}`),
          900,
        )
      }
    } catch (error) {
      setNotice({
        tone: 'error',
        text: backendErrorMessage(error, 'تعذّر حفظ التقدّم — حاول مجدداً'),
      })
    } finally {
      setSaving(false)
    }
  }, [lesson, preview, seconds, lessons, index, courseId, basePath, navigate, progress])

  if (structure.state === 'loading') {
    return <LearnMessage title="جارٍ التحميل" text="نفتح الدرس..." />
  }
  if (structure.state === 'error') {
    return (
      <LearnMessage
        title="تعذّر فتح الدرس"
        text={structure.message}
        action={
          <>
            <Button onClick={structure.reload} variant="primary">
              أعد المحاولة
            </Button>
            <Button to={backTo} variant="secondary">
              {preview ? 'إنهاء المعاينة' : 'العودة لمعسكراتي'}
            </Button>
          </>
        }
      />
    )
  }
  if (!lesson || !course) {
    return (
      <LearnMessage
        title="الدرس غير موجود"
        text="ربما حُذف هذا الدرس أو تغيّر رابطه."
        action={
          <Button to={`${basePath}/${courseId}`} variant="secondary">
            العودة لصفحة المعسكر
          </Button>
        }
      />
    )
  }

  const previous = lessons[index - 1]
  const next = lessons[index + 1]
  const completedIds =
    progress.state === 'ready'
      ? new Set(
          progress.data.lessonProgress
            .filter((row) => row.status === 'COMPLETED')
            .map((row) => row.lessonId),
        )
      : new Set<string>()

  return (
    <section className="student-page">
      {preview ? <PreviewBanner backTo={backTo} /> : null}

      <div className="student-page__header">
        <div>
          <p className="student-page__eyebrow">
            <Link to={`${basePath}/${course.id}`} className="student-text-link">
              {course.title}
            </Link>{' '}
            · الدرس {formatArNumber(index + 1)} من {formatArNumber(lessons.length)}
          </p>
          <h1>{lesson.title}</h1>
        </div>
        <div className="student-page__action">
          {alreadyDone && !preview ? <Badge tone="success">مكتمل</Badge> : null}
        </div>
      </div>

      <div className="student-player-layout">
        <aside className="student-lesson-sidebar">
          <h2>محتوى المعسكر</h2>
          {course.modules.map((module) => (
            <details key={module.id} open={module.lessons.some((l) => l.id === lesson.id)}>
              <summary>
                <span className="sidebar-module__title" dir="auto">{module.title}</span>
                <span className="sidebar-module__count">{formatLessonsCount(module.lessons.length)}</span>
              </summary>
              {module.lessons.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={item.id === lesson.id ? 'is-current' : ''}
                  aria-label={`${completedIds.has(item.id) ? 'مكتمل: ' : ''}${item.title}${item.id === lesson.id ? ' (الدرس الحالي)' : ''}`}
                  aria-current={item.id === lesson.id ? 'true' : undefined}
                  onClick={() => navigate(`${basePath}/${course.id}/lessons/${item.id}`)}
                >
                  <span className="sidebar-lesson__icon" aria-hidden="true">
                    {completedIds.has(item.id) ? '✓' : SIDEBAR_LESSON_ICON[item.type]}
                  </span>
                  <span className="sidebar-lesson__title" dir="auto">{item.title}</span>
                </button>
              ))}
            </details>
          ))}
        </aside>

        <article ref={playerPanelRef} className="student-panel student-player-panel">
          <LessonMedia
            key={lesson.id}
            lesson={lesson}
            videoRef={videoRef}
            clockRef={clockRef}
            seekRef={seekRef}
            onNativeWatch={onNativeWatch}
          />

          {!preview && (hasUploadedVideo(lesson) || (lesson.type === 'VIDEO' && lessonVideoSource(lesson.videoUrl))) ? (
            <LessonVideoNotes lessonId={lesson.id} readTime={readVideoTime} seek={seekVideo} />
          ) : null}

          {lesson.description ? (
            <p className="learn-lesson__desc">{lesson.description}</p>
          ) : null}

          {!preview ? <LessonTutor lessonId={lesson.id} /> : null}

          {lesson.durationSeconds > 0 && !alreadyDone ? (
            <div className="learn-watch-meter">
              <div
                className="student-progress"
                role="progressbar"
                aria-label="التقدّم نحو إكمال الدرس"
                aria-valuemax={needed}
                aria-valuenow={needed - remaining}
              >
                <span
                  style={{
                    width: `${((needed - remaining) / needed) * 100}%`,
                  }}
                />
              </div>
              {/* في المعاينة لا زرّ إكمال، فنصٌّ يَعِد بفتحه يصف شيئاً غائباً. */}
              <small>
                {preview
                  ? `مدّة الدرس ${durationLabel(lesson.durationSeconds)} — ويُطلب من الطالب مشاهدة ${durationLabel(needed)} منها قبل إكماله.`
                  : canComplete
                    ? 'يمكنك إكمال الدرس الآن.'
                    : <>باقي <bdi dir="ltr">{formatPlayerTime(remaining)}</bdi> من المشاهدة قبل إكمال الدرس.</>}
              </small>
            </div>
          ) : null}

          {lesson.resources.length ? (
            <div className="learn-resources">
              <h3>مرفقات الدرس</h3>
              <ul>
                {lesson.resources.map((resource) => (
                  <li key={resource.id}>
                    {isStoredLessonHtml(resource.fileUrl) ? (
                      <div className="learn-html-resource">
                        <bdi>{resource.title}</bdi>
                        <HtmlAttachmentPreviewButton title={resource.title} source={resource.fileUrl} />
                      </div>
                    ) : (
                      <a href={resource.fileUrl} target="_blank" rel="noreferrer">
                        {resource.title}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {lesson.quizzes.length ? (
            <div className="learn-quiz-links">
              <h3>اختبارات هذا الدرس</h3>
              {lesson.quizzes.map((quiz) => (
                <div className="learn-quiz-links__row" key={quiz.id}>
                  <div>
                    <strong>{quiz.title}</strong>
                    <small>
                      درجة النجاح {formatArPercent(quiz.passingScore)}
                      {quiz._count ? ` · ${formatArNumber(quiz._count.questions)} أسئلة` : ''}
                    </small>
                  </div>
                  {/*
                    خوض الاختبار في المعاينة غير ممكن: مسارات المحاولة والتسليم
                    `@Roles(STUDENT)` كلّها، فزرٌّ يقود إلى ٤٠٣ أسوأ من زرّ معطّل
                    يقول سببه. والمعاين يرى هنا ما يهمّه: وجود الاختبار وعدد
                    أسئلته ودرجة نجاحه.
                  */}
                  <Button
                    to={preview ? undefined : `/student/quiz/${quiz.id}`}
                    variant="secondary"
                    size="sm"
                    disabled={preview || quiz._count?.questions === 0}
                  >
                    {preview
                      ? 'لا يُخاض في المعاينة'
                      : quiz._count?.questions === 0
                        ? 'لم تُضَف أسئلة'
                        : 'ابدأ الاختبار'}
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          {notice ? (
            <p
              className={notice.tone === 'error' ? 'student-empty-line' : 'student-text-link'}
              role="status"
            >
              {notice.text}
            </p>
          ) : null}

          <div className="student-actions-row learn-lesson-nav">
            <Button
              variant="ghost"
              disabled={!previous}
              onClick={() =>
                previous && navigate(`${basePath}/${course.id}/lessons/${previous.id}`)
              }
            >
              الدرس السابق
            </Button>
            {/* لا إكمال في المعاينة: لا تقدّم يُكتب، والتنقّل وحده ما يلزم الفاحص. */}
            {preview ? null : alreadyDone ? (
              <Badge tone="success">تم إكمال هذا الدرس</Badge>
            ) : (
              <Button
                variant="primary"
                onClick={markComplete}
                disabled={saving || !canComplete}
              >
                {saving ? 'جارٍ الحفظ...' : 'إكمال الدرس'}
              </Button>
            )}
            <Button
              variant="secondary"
              disabled={!next}
              onClick={() => next && navigate(`${basePath}/${course.id}/lessons/${next.id}`)}
            >
              الدرس التالي
            </Button>
          </div>
        </article>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// المعاينة الإدارية — نفس الشاشتين بلا تقدّم
// ---------------------------------------------------------------------------

/**
 * أغلفة المعاينة للأدمن والمرشد.
 *
 * الباكند لا يتغيّر: `ensureCanAccessCourse` يحوّل ADMIN/MENTOR إلى
 * `ensureCanManageCourse`، فبنية المعسكر ورابط تشغيل الفيديو متاحان لهما بلا
 * تسجيل وعلى المسودّات — وهو ما تحتاجه المعاينة بالضبط. أما `/enrollments/*`
 * فمقصورٌ على الطالب ولا يُنادى هنا إطلاقاً.
 *
 * شكل مسار المعاينة يطابق شكل مسار الطالب (`{basePath}/:courseId/lessons/:lessonId`)
 * فيبقى بناء الروابط واحداً بلا تفريع.
 */
const PREVIEW_ROLE_PATHS = {
  admin: { basePath: '/admin/preview/courses', backTo: '/admin/bootcamps' },
  mentor: { basePath: '/mentor/preview/courses', backTo: '/mentor/content' },
} as const

export type PreviewRole = keyof typeof PREVIEW_ROLE_PATHS

export function CoursePreviewPage({ role }: { role: PreviewRole }) {
  return <StudentCoursePage preview auditRole={role} {...PREVIEW_ROLE_PATHS[role]} />
}

export function LessonPreviewPage({ role }: { role: PreviewRole }) {
  return <StudentLessonPage preview {...PREVIEW_ROLE_PATHS[role]} />
}

// ---------------------------------------------------------------------------
// الاختبار
// ---------------------------------------------------------------------------

type QuizOption = { id: string; text: string; order: number }
type QuizQuestion = {
  id: string
  type: string
  text: string
  points: number
  order: number
  options: QuizOption[]
}
type StudentQuiz = {
  id: string
  courseId: string
  lessonId?: string | null
  title: string
  description?: string | null
  passingScore: number
  timeLimitMin?: number | null
  maxAttempts: number
  questions: QuizQuestion[]
}
type QuizAttemptRow = {
  id: string
  attemptNo: number
  score?: number | null
  passed: boolean
  status: string
  submittedAt?: string | null
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds)
  const minutes = Math.floor(safe / 60)
  const seconds = safe % 60
  return `${formatArNumber(minutes)}:${seconds.toString().padStart(2, '0')}`
}

export function StudentQuizPage() {
  const { quizId } = useParams<{ quizId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const reviewId = searchParams.get('review')
  const quiz = useAsync(
    () =>
      quizId
        ? backendGet<StudentQuiz>(`/quizzes/${quizId}`)
        : Promise.reject(new Error('missing_quiz')),
    [quizId],
  )
  const attempts = useAsync(
    () =>
      quizId
        ? backendGet<QuizAttemptRow[]>(`/quizzes/${quizId}/attempts`)
        : Promise.reject(new Error('missing_quiz')),
    [quizId],
  )
  /*
   * المراجعة تُقرأ من الرابط (`?review=<محاولة>`): بطاقة الاختبار في «الواجبات
   * والاختبارات» تفتحها مباشرة، وزرّ الرجوع في المتصفّح يعيد الطالب إلى ما كان فيه.
   */
  const review = useAsync(
    () =>
      reviewId
        ? backendGet<AttemptReview>(`/quizzes/attempts/${reviewId}/review`)
        : Promise.resolve(null),
    [reviewId],
  )
  const openReview = useCallback(
    (attemptId: string | null) => {
      const next = new URLSearchParams(searchParams)
      if (attemptId) next.set('review', attemptId)
      else next.delete('review')
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [current, setCurrent] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  /** تأكيد الإنهاء حين تبقى أسئلة بلا إجابة — نقرة واحدة كانت تُسلّم نصف اختبار. */
  const [confirmFinish, setConfirmFinish] = useState(false)
  /** لحظة انتهاء الاختبار (epoch ms). الوقت المتبقي يُشتقّ منها، فلا ينزاح
   *  العدّاد مع كل إعادة رسم كما يحدث لو خزّنّا الثواني وأنقصناها. */
  const [deadline, setDeadline] = useState<number | null>(null)
  const [remaining, setRemaining] = useState<number | null>(null)

  const questions = quiz.state === 'ready' ? quiz.data.questions : []

  /** يمنع تسليماً مزدوجاً: نبضة المؤقّت الأخيرة قد تسبق تحديث الحالة، والخادم
   *  يرفض المحاولة الثانية بخطأ يطمس النتيجة الصحيحة. */
  const submittingRef = useRef(false)

  // `attempts` كائن جديد كل رسم؛ الإشارة تمنع إعادة إنشاء `submit` وبالتالي
  // إعادة تشغيل المؤقّت مع كل تغيّر حالة.
  const attemptsRef = useRef(attempts.reload)
  attemptsRef.current = attempts.reload
  const openReviewRef = useRef(openReview)
  openReviewRef.current = openReview

  const submit = useCallback(
    async (auto = false) => {
      if (!attemptId || submittingRef.current) return
      submittingRef.current = true
      setBusy(true)
      setError('')
      setConfirmFinish(false)
      try {
        const payload = questions
          .map((question) => ({
            questionId: question.id,
            selectedOptionId: answers[question.id],
          }))
          .filter((row) => row.selectedOptionId !== undefined)
        if (!payload.length && questions[0]) {
          // الباكند يشترط إجابة واحدة على الأقل؛ نرسل أول سؤال بلا اختيار كي
          // تُحتسب المحاولة صفراً بدل أن تبقى معلّقة إلى الأبد عند انتهاء الوقت.
          payload.push({ questionId: questions[0].id, selectedOptionId: undefined })
        }
        await backendPost<{ score: number; passed: boolean }>(
          `/quizzes/attempts/${attemptId}/submit`,
          { answers: payload },
        )
        const submitted = attemptId
        setAttemptId(null)
        setDeadline(null)
        setRemaining(null)
        attemptsRef.current()
        // النتيجة تُعرض من مراجعة الخادم: الدرجة والصحيح والخاطئ من مصدر واحد.
        openReviewRef.current(submitted)
      } catch (err) {
        setError(
          backendErrorMessage(
            err,
            auto ? 'انتهى الوقت لكن تعذّر التسليم' : 'تعذّر تسليم الاختبار',
          ),
        )
      } finally {
        submittingRef.current = false
        setBusy(false)
      }
    },
    [attemptId, answers, questions],
  )

  const submitRef = useRef(submit)
  submitRef.current = submit

  // مؤقّت الاختبار — يسلّم تلقائياً عند الصفر
  useEffect(() => {
    if (deadline === null) {
      setRemaining(null)
      return
    }
    const sync = () => {
      const left = Math.ceil((deadline - Date.now()) / 1000)
      setRemaining(Math.max(0, left))
      if (left <= 0) void submitRef.current(true)
    }
    sync()
    const timer = window.setInterval(sync, 1000)
    return () => window.clearInterval(timer)
  }, [deadline])

  // مغادرة الصفحة أثناء محاولة جارية تُضيّعها وتُحتسب من المحاولات المسموحة.
  useEffect(() => {
    if (!attemptId) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [attemptId])

  async function start() {
    if (!quizId) return
    setBusy(true)
    setError('')
    try {
      const attempt = await backendPost<QuizAttemptRow>(`/quizzes/${quizId}/attempts`, {})
      openReview(null)
      setAttemptId(attempt.id)
      setAnswers({})
      setCurrent(0)
      setConfirmFinish(false)
      const limit = quiz.state === 'ready' ? quiz.data.timeLimitMin : null
      setDeadline(limit ? Date.now() + limit * 60_000 : null)
      attempts.reload()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر بدء المحاولة'))
    } finally {
      setBusy(false)
    }
  }

  if (quiz.state === 'loading') {
    return <LearnMessage title="جارٍ التحميل" text="نجهّز الاختبار..." />
  }
  if (quiz.state === 'error') {
    return (
      <LearnMessage
        title="تعذّر فتح الاختبار"
        text={quiz.message}
        action={
          <>
            <Button onClick={quiz.reload} variant="primary">
              أعد المحاولة
            </Button>
            <Button to="/student/assignments?tab=quizzes" variant="secondary">
              العودة للاختبارات
            </Button>
          </>
        }
      />
    )
  }

  const data = quiz.data
  const priorAttempts = attempts.state === 'ready' ? attempts.data : []
  const used = priorAttempts.length
  const exhausted = data.maxAttempts > 0 && used >= data.maxAttempts
  const graded = priorAttempts.filter((row) => row.status === 'GRADED')
  const best = graded.reduce<number | null>(
    (top, row) =>
      row.score !== null && row.score !== undefined && (top === null || row.score > top)
        ? row.score
        : top,
    null,
  )
  const question = questions[current]
  const answeredCount = Object.keys(answers).length
  const unanswered = questions.length - answeredCount
  const backLinks = (
    <>
      <Button to="/student/assignments?tab=quizzes" variant="ghost">
        كل الاختبارات
      </Button>
      <Button to={`/student/bootcamps/${data.courseId}`} variant="ghost">
        صفحة المعسكر
      </Button>
    </>
  )

  return (
    <section className="student-page">
      <div className="student-page__header">
        <div>
          <p className="student-page__eyebrow">
            درجة النجاح {formatArPercent(data.passingScore)} ·{' '}
            {data.maxAttempts > 0
              ? `${formatArNumber(used)} من ${formatArNumber(data.maxAttempts)} محاولات`
              : 'محاولات غير محدودة'}
          </p>
          <h1>{data.title}</h1>
        </div>
        {attemptId && remaining !== null ? (
          <div className="student-page__action">
            <Badge tone={remaining < 60 ? 'error' : 'warning'}>
              الوقت المتبقي {formatClock(remaining)}
            </Badge>
          </div>
        ) : null}
      </div>

      {!questions.length ? (
        <article className="student-panel">
          <p className="student-empty-line">
            لم تُضَف أسئلة لهذا الاختبار بعد. تواصل مع مرشد المعسكر.
          </p>
        </article>
      ) : attemptId ? (
        <article className="student-panel">
          <div className="student-quiz-head">
            <Badge tone="info">
              السؤال {formatArNumber(current + 1)} من {formatArNumber(questions.length)}
            </Badge>
            <div className="student-progress" aria-label="تقدم الاختبار">
              <span style={{ width: `${(answeredCount / questions.length) * 100}%` }} />
            </div>
          </div>

          {/* الانتقال إلى أي سؤال، وما أُجيب منه ظاهر — بدل «التالي» وحده. */}
          <nav className="learn-quiz-nav" aria-label="أسئلة الاختبار">
            {questions.map((row, index) => (
              <button
                key={row.id}
                type="button"
                className={[
                  index === current ? 'is-current' : '',
                  answers[row.id] ? 'is-answered' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                aria-current={index === current ? 'step' : undefined}
                aria-label={`السؤال ${formatArNumber(index + 1)}${answers[row.id] ? ' (مُجاب)' : ''}`}
                onClick={() => setCurrent(index)}
              >
                {formatArNumber(index + 1)}
              </button>
            ))}
          </nav>

          <h2 className="student-question">{question?.text}</h2>
          <div className="student-options" role="radiogroup" aria-label="الخيارات">
            {question?.options.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={answers[question.id] === option.id}
                className={answers[question.id] === option.id ? 'is-selected' : ''}
                onClick={() => {
                  setAnswers((prev) => ({ ...prev, [question.id]: option.id }))
                  setConfirmFinish(false)
                }}
              >
                {option.text}
              </button>
            ))}
          </div>

          {error ? <p className="student-empty-line">{error}</p> : null}

          {confirmFinish ? (
            <div className="learn-quiz-confirm" role="alert">
              <p>
                بقي {formatArNumber(unanswered)} من الأسئلة بلا إجابة، وتُحتسب خاطئة. أتريد
                الإنهاء الآن؟
              </p>
              <div className="student-actions-row">
                <Button variant="primary" onClick={() => submit()} disabled={busy}>
                  {busy ? 'جارٍ التسليم...' : 'نعم، أنهِ الاختبار'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setConfirmFinish(false)
                    const first = questions.findIndex((row) => !answers[row.id])
                    if (first >= 0) setCurrent(first)
                  }}
                >
                  ارجع للأسئلة المتبقية
                </Button>
              </div>
            </div>
          ) : (
            <div className="student-actions-row">
              <Button
                variant="ghost"
                disabled={current === 0}
                onClick={() => setCurrent((c) => Math.max(0, c - 1))}
              >
                السابق
              </Button>
              <Button
                variant="primary"
                disabled={current >= questions.length - 1}
                onClick={() => setCurrent((c) => Math.min(questions.length - 1, c + 1))}
              >
                التالي
              </Button>
              <Button
                variant="secondary"
                onClick={() => (unanswered > 0 ? setConfirmFinish(true) : submit())}
                disabled={busy}
              >
                {busy
                  ? 'جارٍ التسليم...'
                  : `إنهاء الاختبار (${formatArNumber(answeredCount)}/${formatArNumber(questions.length)})`}
              </Button>
            </div>
          )}
        </article>
      ) : reviewId ? (
        <article className="student-panel">
          {review.state === 'loading' ? (
            <p className="student-empty-line" role="status">جارٍ تحميل المراجعة...</p>
          ) : review.state === 'error' ? (
            <>
              <p className="student-empty-line">{review.message}</p>
              <div className="student-actions-row">
                <Button variant="secondary" onClick={review.reload}>
                  أعد المحاولة
                </Button>
                <Button variant="ghost" onClick={() => openReview(null)}>
                  العودة للاختبار
                </Button>
              </div>
            </>
          ) : review.data ? (
            <>
              <QuizAttemptReview review={review.data} />
              {error ? <p className="student-empty-line">{error}</p> : null}
              <div className="student-actions-row learn-quiz-review-actions">
                {!review.data.attempt.passed && !exhausted ? (
                  <Button variant="primary" onClick={start} disabled={busy}>
                    {busy ? 'جارٍ البدء...' : 'محاولة جديدة'}
                  </Button>
                ) : null}
                <Button variant="secondary" onClick={() => openReview(null)}>
                  تفاصيل الاختبار ومحاولاتك
                </Button>
                {backLinks}
              </div>
            </>
          ) : null}
        </article>
      ) : (
        <article className="student-panel learn-quiz-intro">
          {data.description ? <p>{data.description}</p> : null}
          <ul>
            <li>عدد الأسئلة: {formatArNumber(questions.length)}</li>
            <li>
              مدة الاختبار:{' '}
              {data.timeLimitMin ? `${formatArNumber(data.timeLimitMin)} دقيقة` : 'بدون حد زمني'}
            </li>
            {best !== null ? <li>أفضل نتيجة سابقة: {formatArPercent(best)}</li> : null}
          </ul>
          {data.timeLimitMin ? (
            <p className="learn-quiz-note">
              يبدأ العدّ عند الضغط على «ابدأ»، ويُسلَّم الاختبار تلقائياً عند انتهاء الوقت.
            </p>
          ) : null}
          {error ? <p className="student-empty-line">{error}</p> : null}
          <div className="student-actions-row">
            {exhausted ? (
              <p className="student-empty-line">استنفدت عدد المحاولات المسموح بها.</p>
            ) : (
              <Button variant="primary" onClick={start} disabled={busy}>
                {busy ? 'جارٍ البدء...' : used ? 'محاولة جديدة' : 'ابدأ الاختبار'}
              </Button>
            )}
            {backLinks}
          </div>

          {priorAttempts.length ? (
            <div className="learn-attempts">
              <h3>محاولاتك السابقة</h3>
              <ul>
                {priorAttempts.map((attempt) => (
                  <li key={attempt.id} className="learn-attempts__row">
                    <span>
                      المحاولة {formatArNumber(attempt.attemptNo)} —{' '}
                      {attempt.status === 'GRADED'
                        ? `${formatArPercent(attempt.score ?? 0)} (${attempt.passed ? 'ناجح' : 'لم يجتز'})`
                        : 'لم تُسلَّم'}
                    </span>
                    {attempt.status === 'GRADED' ? (
                      <Button size="sm" variant="ghost" onClick={() => openReview(attempt.id)}>
                        راجع إجاباتك
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </article>
      )}
    </section>
  )
}
