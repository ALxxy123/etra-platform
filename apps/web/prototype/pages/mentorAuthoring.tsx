import { useCallback, useEffect, useMemo, useState } from "react";
import { Upload } from "lucide-react";
import { Badge } from "../components/Badge/Badge";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { HtmlAttachmentPreviewButton } from "../components/HtmlAttachmentPreview/HtmlAttachmentPreview";
import {
  InputField,
  SelectField,
  TextAreaField,
} from "../components/InputField/InputField";
import { LessonVideoUploader } from "../components/LessonVideoUploader/LessonVideoUploader";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import {
  backendDelete,
  backendErrorMessage,
  backendGet,
  backendPatch,
  backendPost,
} from "../lib/backendClient";
import { isHtmlAttachmentName, lessonVideoUrlProblem } from "@etra/validators";
import { HtmlAttachmentFormatError, isStoredLessonHtml } from "../lib/htmlAttachment";
import { uploadFileToStorage } from "../lib/storageUpload";
import { formatArNumber, formatArPercent } from "../lib/formatAr";
import { useBackendResource } from "../lib/useBackendResource";
import type {
  CourseLesson,
  CourseModule,
  CourseStructure,
  LessonResource,
} from "./learnScreens";
import "./mentor-dashboard.css";
import "./mentor-authoring.css";

type MentorCourse = { id: string; title: string; status?: string };
type MentorCoursePage = { items: MentorCourse[]; total: number };

const EMPTY_COURSE_PAGE: MentorCoursePage = { items: [], total: 0 };

const LESSON_TYPES = [
  { value: "VIDEO", label: "فيديو" },
  { value: "TEXT", label: "نص" },
  { value: "PDF", label: "ملف PDF" },
  { value: "FILE", label: "مرفق" },
] as const;

type Notice = { tone: "ok" | "error"; text: string } | null;

/** شريط رسائل موحّد: كل إجراء كتابة هنا يؤكّد نجاحه أو يعرض رسالة الخادم. */
function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return (
    <p
      className={
        notice.tone === "error"
          ? "mentor-notice mentor-notice--error"
          : "mentor-notice"
      }
      role="status"
    >
      {notice.text}
    </p>
  );
}

/** اختيار الدورة المشترك بين المحرر ومنشئ الاختبارات. */
function useCoursePicker() {
  const coursesResource = useBackendResource<MentorCoursePage>({
    path: "/courses/admin?pageSize=100",
    initial: EMPTY_COURSE_PAGE,
    isEmpty: (page) => page.items.length === 0,
    errorMessage: "تعذّر تحميل المعسكرات المسندة إليك.",
  });
  const courses = coursesResource.data;
  const [courseId, setCourseId] = useState("");

  useEffect(() => {
    const first = courses.items[0];
    if (!courseId && first) setCourseId(first.id);
  }, [courses.items, courseId]);

  return { coursesResource, courses: courses.items, courseId, setCourseId };
}

// ===========================================================================
// محرر المحتوى
// ===========================================================================

type LessonDraft = {
  title: string;
  description: string;
  type: CourseLesson["type"];
  order: number;
  isPreview: boolean;
  /** عرض فقط (لا يُرسَل): الدرس معلَّم مجانياً ولم يوافق الأدمن بعد. */
  previewPending: boolean;
  videoUrl: string;
  durationSeconds: number;
  content: string;
};

function emptyLessonDraft(order: number): LessonDraft {
  return {
    title: "",
    description: "",
    type: "VIDEO",
    order,
    isPreview: false,
    previewPending: false,
    videoUrl: "",
    durationSeconds: 0,
    content: "",
  };
}

function draftFromLesson(lesson: CourseLesson): LessonDraft {
  return {
    title: lesson.title,
    description: lesson.description ?? "",
    type: lesson.type,
    order: lesson.order,
    isPreview: lesson.isPreview,
    previewPending: lesson.isPreview && !lesson.previewApprovedAt,
    videoUrl: lesson.videoUrl ?? "",
    durationSeconds: lesson.durationSeconds,
    content: lesson.content ?? "",
  };
}

/**
 * الحقول الاختيارية تُرسَل فقط حين تحمل قيمة: مخطط الباكند يرفض `videoUrl: ''`
 * لأنه يشترط رابطاً صالحاً، ويرفض `undefined` بلا مشكلة.
 *
 * عدا الرابط: يُرسَل `null` حين يُفرَّغ، وإلا بقي القديم محفوظاً — فمرشدٌ يمسح
 * رابط Drive معطوباً لينتقل إلى الرفع عبر المنصة يظنّه زال وهو باقٍ.
 */
function lessonPayload(draft: LessonDraft) {
  return {
    title: draft.title.trim(),
    type: draft.type,
    order: draft.order,
    isPreview: draft.isPreview,
    durationSeconds: draft.durationSeconds,
    ...(draft.description.trim()
      ? { description: draft.description.trim() }
      : {}),
    videoUrl: draft.videoUrl.trim() || null,
    ...(draft.content.trim() ? { content: draft.content.trim() } : {}),
  };
}

export function MentorContentEditor() {
  const { coursesResource, courses, courseId, setCourseId } = useCoursePicker();
  const [structure, setStructure] = useState<CourseStructure | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [editingLesson, setEditingLesson] = useState<{
    moduleId: string;
    lessonId?: string;
    draft: LessonDraft;
  } | null>(null);
  /*
   * مرفقٌ رُفع ملفه وامتلأ رابطه ولم يُضغط له «إضافة مرفق» بعد.
   *
   * الحفظ يُفرّغ `editingLesson` فيُسقط `LessonResources` بحالته كلها — ومعها
   * الرابط. فلو حُفظ الدرس هنا لضاع الملف في R2 بلا سجل يشير إليه: لا يراه
   * الطالب في الدرس ولا المرشد في لوحته، ويظنّ أنه سلّمه.
   */
  const [pendingResource, setPendingResource] = useState(false);

  const load = useCallback(async () => {
    if (!courseId) {
      setStructure(null);
      return;
    }
    setLoading(true);
    try {
      setStructure(
        await backendGet<CourseStructure>(`/courses/${courseId}/structure`),
      );
    } catch (error) {
      setStructure(null);
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر تحميل هيكل المعسكر"),
      });
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    void load();
  }, [load]);

  const course = courses.find((c) => c.id === courseId);
  const lessonCount = useMemo(
    () => structure?.modules.reduce((sum, m) => sum + m.lessons.length, 0) ?? 0,
    [structure],
  );

  /** مرفقات الدرس المفتوح تُقرأ من الهيكل المحمَّل — لا مسار منفصل لجلبها. */
  const editingLessonResources = useMemo(() => {
    const id = editingLesson?.lessonId;
    if (!id || !structure) return [];
    return (
      structure.modules
        .flatMap((m) => m.lessons)
        .find((lesson) => lesson.id === id)?.resources ?? []
    );
  }, [editingLesson?.lessonId, structure]);

  async function run(action: () => Promise<unknown>, successText: string) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      await load();
      setNotice({ tone: "ok", text: successText });
    } catch (error) {
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر تنفيذ الإجراء"),
      });
    } finally {
      setBusy(false);
    }
  }

  function addModule() {
    const title = newModuleTitle.trim();
    if (title.length < 2) {
      setNotice({ tone: "error", text: "عنوان الوحدة يحتاج حرفين على الأقل" });
      return;
    }
    void run(async () => {
      await backendPost("/content/modules", {
        courseId,
        title,
        order: structure?.modules.length ?? 0,
      });
      setNewModuleTitle("");
    }, "أُضيفت الوحدة");
  }

  function renameModule(module: CourseModule) {
    const title = window.prompt("عنوان الوحدة", module.title)?.trim();
    if (!title || title === module.title) return;
    void run(
      () => backendPatch(`/content/modules/${module.id}`, { title }),
      "حُدّث عنوان الوحدة",
    );
  }

  function removeModule(module: CourseModule) {
    const warning = module.lessons.length
      ? `سيُحذف ${formatArNumber(module.lessons.length)} درساً داخل «${module.title}». متابعة؟`
      : `حذف الوحدة «${module.title}»؟`;
    if (!window.confirm(warning)) return;
    void run(
      () => backendDelete(`/content/modules/${module.id}`),
      "حُذفت الوحدة",
    );
  }

  function saveLesson() {
    if (!editingLesson) return;
    const { moduleId, lessonId, draft } = editingLesson;
    if (draft.title.trim().length < 2) {
      setNotice({ tone: "error", text: "عنوان الدرس يحتاج حرفين على الأقل" });
      return;
    }
    // الخادم يرفضه أيضاً؛ التوقّف هنا يوفّر رحلة ذهاب وإياب برسالة أوضح.
    const videoProblem = lessonVideoUrlProblem(draft.videoUrl);
    if (draft.type === "VIDEO" && videoProblem) {
      setNotice({ tone: "error", text: videoProblem });
      return;
    }
    /*
     * الحفظ يُغلق المحرّر، وإغلاقه يمحو المرفق المرفوع الذي لم يُضَف. نوقفه
     * هنا بدل أن نبتلع الملف صامتين — الرسالة تقول للمرشد أين الزرّ بالضبط.
     */
    if (pendingResource) {
      setNotice({
        tone: "error",
        text: "رفعتَ ملفاً ولم تُضِفه بعد — اضغط «إضافة مرفق» أسفل النموذج، ثم احفظ الدرس.",
      });
      return;
    }
    void run(
      async () => {
        if (lessonId) {
          await backendPatch(
            `/content/lessons/${lessonId}`,
            lessonPayload(draft),
          );
        } else {
          await backendPost("/content/lessons", {
            moduleId,
            ...lessonPayload(draft),
          });
        }
        setEditingLesson(null);
      },
      lessonId ? "حُفظ الدرس" : "أُضيف الدرس",
    );
  }

  function removeLesson(lesson: CourseLesson) {
    if (!window.confirm(`حذف الدرس «${lesson.title}»؟`)) return;
    void run(
      () => backendDelete(`/content/lessons/${lesson.id}`),
      "حُذف الدرس",
    );
  }

  /*
   * ⛔ لا زرّ نشر هنا عمداً.
   *
   * كان في هذه الشاشة زرّا «نشر المعسكر» و«إعادة إلى مسودة» يرسلان
   * `PATCH /courses/:id { status }` — و`status` ضمن `ADMIN_ONLY_FIELDS` في
   * `courses.service.ts`، فـ`stripCommerceFields` **يحذفه صامتاً** للمرشد.
   * النتيجة: ٢٠٠ OK ورسالة «نُشر المعسكر» والحالة لم تتغيّر إطلاقاً.
   *
   * والقرار الأمني صحيح وموثَّق عند الدالة (النشر قرار تجاري للمنصّة لا
   * للمرشد)، فالعلاج إزالة الوعد لا منح الصلاحية. الحالة تُعرض للقراءة فقط.
   */

  if (coursesResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إدارة المحتوى" />
        <DashboardResourceState
          state={coursesResource}
          emptyTitle="لا توجد معسكرات مسندة إليك"
          emptyDescription="يُنشئ الأدمن المعسكر ويُسنده إليك، ثم يظهر هنا فوراً."
          onRetry={coursesResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إدارة المحتوى"
        actions={
          course ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {/*
                فحص ما رُفع بعين الطالب قبل تسليمه للأدمن. المرشد كان يرفع
                الدروس ولا يرى قطّ كيف تُعرض: ترتيب الوحدات، ومشغّل الفيديو،
                والمرفقات — فيُكتشف الخطأ بعد النشر من الطالب.
              */}
              <Button
                size="sm"
                variant="secondary"
                to={`/mentor/preview/courses/${courseId}`}
              >
                معاينة كطالب
              </Button>
              <Badge tone={course.status === "PUBLISHED" ? "success" : "gray"}>
                {course.status === "PUBLISHED"
                  ? "منشور"
                  : "مسودة — يعتمدها الأدمن"}
              </Badge>
            </div>
          ) : undefined
        }
      />

      <Card className="mentor-card mentor-authoring-bar">
        <SelectField
          label="المعسكر"
          id="authoring-course"
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
        >
          {courses.length ? (
            courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))
          ) : (
            <option value="">لا توجد معسكرات</option>
          )}
        </SelectField>
        <p className="mentor-authoring-bar__meta">
          {formatArNumber(structure?.modules.length ?? 0)} وحدة ·{" "}
          {formatArNumber(lessonCount)} درساً
        </p>
      </Card>

      <NoticeLine notice={notice} />

      {!courses.length ? (
        <Card className="mentor-card">
          <p className="mentor-empty-line">
            لا توجد معسكرات مسندة إليك بعد. يُنشئ الأدمن المعسكر ويُسنده إليك،
            ثم يظهر هنا فوراً — منشوراً كان أو مسودة — لتضيف وحداته ودروسه.
          </p>
        </Card>
      ) : loading ? (
        <Card className="mentor-card">
          <p className="mentor-empty-line">جارٍ تحميل هيكل المعسكر...</p>
        </Card>
      ) : (
        <div className="mentor-editor">
          <div className="mentor-authoring-tree">
            <Card className="mentor-card">
              <div className="mentor-card__head">
                <h3>وحدات المعسكر</h3>
              </div>
              <div className="mentor-authoring-add">
                <InputField
                  label="وحدة جديدة"
                  value={newModuleTitle}
                  placeholder="مثال: أساسيات الشبكات"
                  onChange={(e) => setNewModuleTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addModule();
                  }}
                />
                <Button variant="secondary" onClick={addModule} disabled={busy}>
                  إضافة
                </Button>
              </div>

              {structure?.modules.length ? (
                structure.modules.map((module, index) => (
                  <section className="mentor-authoring-module" key={module.id}>
                    <header>
                      <strong>
                        {formatArNumber(index + 1)}. {module.title}
                      </strong>
                      <div className="mentor-authoring-module__tools">
                        <button
                          type="button"
                          onClick={() => renameModule(module)}
                          disabled={busy}
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          className="is-danger"
                          onClick={() => removeModule(module)}
                          disabled={busy}
                        >
                          حذف
                        </button>
                      </div>
                    </header>

                    <ul>
                      {module.lessons.map((lesson) => (
                        <li key={lesson.id}>
                          <button
                            type="button"
                            className={
                              editingLesson?.lessonId === lesson.id
                                ? "is-current"
                                : undefined
                            }
                            onClick={() =>
                              setEditingLesson({
                                moduleId: module.id,
                                lessonId: lesson.id,
                                draft: draftFromLesson(lesson),
                              })
                            }
                          >
                            {lesson.title}
                            <small>
                              {
                                LESSON_TYPES.find(
                                  (t) => t.value === lesson.type,
                                )?.label
                              }
                              {lesson.quizzes.length
                                ? ` · ${formatArNumber(lesson.quizzes.length)} اختبار`
                                : ""}
                              {/* رابط حُفظ قبل منع الروابط المعطوبة — الطالب يراه معطّلاً الآن. */}
                              {lesson.type === "VIDEO" &&
                              !lesson.bunnyVideoId &&
                              !lesson.videoUploadId &&
                              lessonVideoUrlProblem(lesson.videoUrl) ? (
                                <span className="mentor-lesson-warning">
                                  {" "}
                                  · ⚠ رابط الفيديو لا يعمل للطلاب
                                </span>
                              ) : null}
                            </small>
                          </button>
                          <button
                            type="button"
                            className="is-danger"
                            onClick={() => removeLesson(lesson)}
                            disabled={busy}
                            aria-label={`حذف ${lesson.title}`}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>

                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() =>
                        setEditingLesson({
                          moduleId: module.id,
                          draft: emptyLessonDraft(module.lessons.length),
                        })
                      }
                    >
                      + درس جديد
                    </Button>
                  </section>
                ))
              ) : (
                <p className="mentor-empty-line">
                  لا توجد وحدات — ابدأ بإضافة وحدة.
                </p>
              )}
            </Card>
          </div>

          <Card className="mentor-card">
            <div className="mentor-card__head">
              <h3>{editingLesson?.lessonId ? "تعديل الدرس" : "درس جديد"}</h3>
              {editingLesson ? (
                <button
                  type="button"
                  className="mentor-link-btn"
                  onClick={() => {
                    if (
                      pendingResource &&
                      !window.confirm(
                        "رفعتَ ملفاً ولم تُضِفه مرفقاً. الإلغاء يُهمله — أتريد المتابعة؟",
                      )
                    )
                      return;
                    setPendingResource(false);
                    setEditingLesson(null);
                  }}
                >
                  إلغاء
                </button>
              ) : null}
            </div>

            {editingLesson ? (
              <>
                <LessonForm
                  draft={editingLesson.draft}
                  lessonId={editingLesson.lessonId}
                  busy={busy}
                  onChange={(draft) =>
                    setEditingLesson({ ...editingLesson, draft })
                  }
                  onSave={saveLesson}
                />
                {/*
                  `key` بالدرس يُعيد بناء المكوّن عند الانتقال لدرسٍ آخر: بدونه
                  يبقى ملفٌ رُفع لدرسٍ معلّقاً في الحقل فيُضاف للدرس التالي.
                */}
                <LessonResources
                  key={editingLesson.lessonId}
                  lessonId={editingLesson.lessonId}
                  resources={editingLessonResources}
                  busy={busy}
                  run={run}
                  onPendingChange={setPendingResource}
                />
              </>
            ) : (
              <p className="mentor-empty-line">
                اختر درساً من القائمة لتعديله، أو أضف درساً جديداً لوحدة.
              </p>
            )}
          </Card>
        </div>
      )}
    </Container>
  );
}

/**
 * مرفقات الدرس — بالرفع المباشر أو بلصق رابط.
 *
 * الرفع يمرّ من المتصفح إلى R2 مباشرة برابط موقّع يصدره الخادم، فالبايتات لا
 * تلمس الـAPI. وإن لم يكن تخزين R2 مهيّأً يردّ الخادم ٥٠٣ برسالة صريحة،
 * فيبقى إدخال الرابط اليدوي متاحاً دائماً كمخرج.
 */
function LessonResources({
  lessonId,
  resources,
  busy,
  run,
  onPendingChange,
}: {
  lessonId?: string;
  resources: LessonResource[];
  busy: boolean;
  run: (action: () => Promise<unknown>, ok: string) => Promise<void>;
  /** يُعلم الأب بملفٍ رُفع ولم يُضَف، كي لا يُغلق المحرّر فوقه. */
  onPendingChange: (pending: boolean) => void;
}) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [touched, setTouched] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  /** ملفٌ رُفع في هذه الجلسة — يميّزه عن رابطٍ لُصق يدوياً. */
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);

  /*
   * ما دام الملف مرفوعاً ولم يُضَف، فإغلاق المحرّر يُضيعه. نُبقي الأب على
   * علمٍ بذلك، ونُطفئ العلم عند إزالة المكوّن فلا يبقى قفلاً بعد رحيله.
   */
  const pending = Boolean(uploadedFile && url.trim());
  useEffect(() => {
    onPendingChange(uploading || pending);
  }, [uploading, pending, onPendingChange]);
  useEffect(() => () => onPendingChange(false), [onPendingChange]);

  /**
   * يرفع الملف المختار ثم يملأ حقل الرابط بنتيجته — لا يُنشئ المرفق بنفسه.
   * الفصل مقصود: المرشد يراجع الاسم قبل الإضافة، والرابط يبقى قابلاً للّصق
   * يدوياً كما هو.
   */
  async function uploadFile(file: File) {
    setUploadError(null);
    setUploading(true);
    try {
      setUrl(await uploadFileToStorage(file));
      if (!title.trim()) setTitle(file.name);
      setTouched(false);
      setUploadedFile(file);
    } catch (error) {
      setUploadError(error instanceof HtmlAttachmentFormatError
        ? error.message
        : backendErrorMessage(error, "تعذّر رفع الملف."));
    } finally {
      setUploading(false);
    }
  }

  const trimmedUrl = url.trim();
  const urlValid = isHttpUrl(trimmedUrl);
  const fileType = isStoredLessonHtml(trimmedUrl) ? "html" : guessFileType(trimmedUrl);
  const canAdd =
    Boolean(lessonId) && title.trim().length >= 1 && urlValid && !busy && !uploading;

  function add() {
    if (!lessonId || !canAdd) {
      setTouched(true);
      return;
    }
    void run(async () => {
      await backendPost("/content/resources", {
        lessonId,
        title: title.trim(),
        fileUrl: trimmedUrl,
        ...(fileType ? { fileType } : {}),
      });
      setTitle("");
      setUrl("");
      setTouched(false);
      setUploadedFile(null);
    }, "أُضيف المرفق.");
  }

  if (!lessonId) {
    return (
      <div className="mentor-resources">
        <h4>المرفقات</h4>
        <p className="mentor-empty-line">احفظ الدرس أولاً ثم أضف مرفقاته.</p>
      </div>
    );
  }

  return (
    <div className="mentor-resources">
      <h4>المرفقات ({formatArNumber(resources.length)})</h4>

      {resources.length ? (
        <ul className="mentor-resource-list">
          {resources.map((resource) => (
            <li key={resource.id}>
              <div>
                <strong><bdi>{resource.title}</bdi></strong>
                {isStoredLessonHtml(resource.fileUrl) ? (
                  <HtmlAttachmentPreviewButton title={resource.title} source={resource.fileUrl} />
                ) : (
                  <a href={resource.fileUrl} target="_blank" rel="noreferrer">
                    {resource.fileUrl}
                  </a>
                )}
              </div>
              <button
                type="button"
                className="is-danger"
                disabled={busy}
                aria-label={`حذف ${resource.title}`}
                onClick={() => {
                  if (!window.confirm(`حذف المرفق «${resource.title}»؟`))
                    return;
                  void run(
                    () => backendDelete(`/content/resources/${resource.id}`),
                    "حُذف المرفق.",
                  );
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mentor-empty-line">لا مرفقات لهذا الدرس.</p>
      )}

      <div className="mentor-form-grid">
        <InputField
          label="اسم المرفق"
          value={title}
          disabled={busy || uploading}
          placeholder="ملخّص الوحدة"
          onChange={(e) => setTitle(e.target.value)}
        />
        <InputField
          label="رابط الملف"
          value={url}
          disabled={busy || uploading}
          placeholder="https://..."
          error={
            touched && !urlValid ? "أدخل رابطاً يبدأ بـ https://" : undefined
          }
          onChange={(e) => {
            setUrl(e.target.value);
            setUploadedFile(null);
          }}
          onBlur={() => setTouched(true)}
        />
      </div>
      <div className="mentor-upload-row">
        <label className="mentor-upload-label">
          <input
            type="file"
            disabled={busy || uploading}
            aria-describedby="mentor-resource-upload-help"
            onChange={(e) => {
              const file = e.target.files?.[0];
              // تصفير القيمة يسمح بإعادة اختيار الملف نفسه بعد فشل الرفع.
              e.target.value = "";
              if (file) void uploadFile(file);
            }}
          />
          <Upload size={18} aria-hidden="true" />
          <span>{uploading ? "جارٍ الرفع…" : "اختر ملفاً من جهازك"}</span>
        </label>
        <span id="mentor-resource-upload-help" className="mentor-upload-or">
          يدعم ملفات HTML وHTM حتى ٥ ميغابايت. يمكنك أيضاً لصق رابط الملف أعلاه.
        </span>
      </div>
      {uploading ? <p className="mentor-hint-box" role="status">جارٍ رفع المرفق…</p> : null}

      {uploadError ? (
        <p className="mentor-error-line" role="alert">
          {uploadError}
        </p>
      ) : null}

      {/*
        الرفع يملأ الرابط ولا يُنشئ المرفق. بدون هذا السطر يرى المرشد ملفه
        «مرفوعاً» فيحفظ الدرس ويمضي — والملف لم يُسجَّل في الدرس إطلاقاً.
      */}
      {pending && uploadedFile ? (
        <div className="mentor-hint-box mentor-upload-result">
          <span role="status">
            رُفع <bdi>{uploadedFile.name}</bdi> لكن <strong>لم يُضَف المرفق بعد</strong> — اضغط
            «إضافة مرفق» ليظهر في الدرس. حفظ الدرس وحده لا يضيفه.
          </span>
          {isHtmlAttachmentName(uploadedFile.name) ? (
            <HtmlAttachmentPreviewButton title={uploadedFile.name} source={uploadedFile} />
          ) : null}
        </div>
      ) : null}

      <Button variant="secondary" onClick={add} disabled={!canAdd}>
        إضافة مرفق
      </Button>
    </div>
  );
}

/** الخادم يشترط رابطاً صالحاً؛ نفحصه هنا لنمنع ٤٠٠ بعد الإرسال. */
function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/** امتداد الملف من مسار الرابط — يتجاهل معاملات الاستعلام. */
function guessFileType(value: string): string | undefined {
  try {
    const path = new URL(value).pathname;
    const match = /\.([a-z0-9]{2,5})$/i.exec(path);
    return match?.[1]?.toLowerCase();
  } catch {
    return undefined;
  }
}

function LessonForm({
  draft,
  lessonId,
  busy,
  onChange,
  onSave,
}: {
  draft: LessonDraft;
  /** غائب في درسٍ لم يُحفظ بعد — والرفع يحتاج درساً موجوداً يُنسب إليه. */
  lessonId?: string;
  busy: boolean;
  onChange: (draft: LessonDraft) => void;
  onSave: () => void;
}) {
  const set = <K extends keyof LessonDraft>(key: K, value: LessonDraft[K]) =>
    onChange({ ...draft, [key]: value });

  return (
    <>
      <div className="mentor-form-grid">
        <InputField
          label="عنوان الدرس"
          value={draft.title}
          onChange={(e) => set("title", e.target.value)}
        />
        <SelectField
          label="نوع الدرس"
          id="lesson-type"
          value={draft.type}
          onChange={(e) => set("type", e.target.value as LessonDraft["type"])}
        >
          {LESSON_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </SelectField>
      </div>

      <TextAreaField
        label="وصف الدرس"
        id="lesson-desc"
        rows={3}
        value={draft.description}
        onChange={(e) => set("description", e.target.value)}
      />

      {draft.type === "VIDEO" ? (
        <>
          {/*
            يوتيوب أولاً: هو الطريقة المعتمَدة لأنها لا تكلّف المنصة تخزيناً
            ولا حزمة. والرفع عبر المنصة تحته، بديلاً حين يتعذّر — ويمرّ
            بموافقة الإدارة قبل أن يراه أي طالب.
          */}
          <InputField
            label="رابط الفيديو (YouTube أو مباشر)"
            placeholder="https://youtube.com/watch?v=... أو https://.../video.mp4"
            hint="الطريقة المعتمَدة في إترا. فيديو YouTube يجب أن يكون «عاماً» أو «غير مدرج» ومسموحاً بتضمينه. روابط Google Drive لا تعمل."
            error={lessonVideoUrlProblem(draft.videoUrl) ?? undefined}
            value={draft.videoUrl}
            onChange={(e) => set("videoUrl", e.target.value)}
          />
          {lessonId ? (
            <LessonVideoUploader lessonId={lessonId} />
          ) : (
            <p className="etra-small">
              احفظ الدرس أولاً ليمكن رفع مقطع له عبر المنصة.
            </p>
          )}
          <InputField
            label="مدة الفيديو بالدقائق"
            type="number"
            min={0}
            hint="يفتح زر «إكمال الدرس» للطالب بعد مشاهدة ٩٠٪ من هذه المدة. اتركها صفراً للسماح بالإكمال في أي وقت."
            value={
              draft.durationSeconds
                ? Math.round(draft.durationSeconds / 60)
                : ""
            }
            onChange={(e) =>
              set(
                "durationSeconds",
                Math.max(0, Number(e.target.value) || 0) * 60,
              )
            }
          />
        </>
      ) : null}

      {draft.type === "TEXT" ? (
        <TextAreaField
          label="نص الدرس"
          id="lesson-content"
          rows={10}
          value={draft.content}
          onChange={(e) => set("content", e.target.value)}
        />
      ) : null}

      {draft.type === "PDF" || draft.type === "FILE" ? (
        <p className="mentor-hint-box">
          يُعرض للطالب <strong>أول مرفق</strong> في هذا الدرس — أضِفه من قسم
          «المرفقات» أسفل هذا النموذج بعد حفظ الدرس.
        </p>
      ) : null}

      <label className="mentor-checkbox">
        <input
          type="checkbox"
          checked={draft.isPreview}
          onChange={(e) => set("isPreview", e.target.checked)}
        />
        درس تجريبي مجاني (يظهر لغير المسجَّلين)
      </label>
      {draft.isPreview && draft.previewPending ? (
        <p className="mentor-hint-box" role="status">
          <strong>بانتظار موافقة الأدمن</strong> — لن يُفتح هذا الدرس للزوار
          قبلها.
        </p>
      ) : (
        <p className="mentor-hint-box">
          أول درس فيديو أو نص في المعسكر يُفتح معاينةً مجانية تلقائياً. فتح
          درس إضافي من هنا يحتاج موافقة الأدمن قبل أن يظهر للزوار.
        </p>
      )}

      <Button
        variant="primary"
        onClick={onSave}
        disabled={busy}
        style={{ marginTop: 14 }}
      >
        {busy ? "جارٍ الحفظ..." : "حفظ الدرس"}
      </Button>
    </>
  );
}

// ===========================================================================
// منشئ الاختبارات
// ===========================================================================

type ManagedOption = {
  id?: string;
  text: string;
  isCorrect: boolean;
  order: number;
};
type ManagedQuestion = {
  id: string;
  type: "MCQ" | "TRUE_FALSE";
  text: string;
  points: number;
  order: number;
  options: Array<{
    id: string;
    text: string;
    isCorrect: boolean;
    order: number;
  }>;
};
type ManagedQuiz = {
  id: string;
  courseId: string;
  lessonId?: string | null;
  title: string;
  description?: string | null;
  passingScore: number;
  timeLimitMin?: number | null;
  maxAttempts: number;
  questions: ManagedQuestion[];
};
type QuizListRow = {
  id: string;
  title: string;
  passingScore: number;
  lesson?: { id: string; title: string } | null;
  _count: { questions: number; attempts: number };
};

type QuestionDraft = {
  type: "MCQ" | "TRUE_FALSE";
  text: string;
  points: number;
  options: ManagedOption[];
};

const TRUE_FALSE_OPTIONS: ManagedOption[] = [
  { text: "صح", isCorrect: true, order: 0 },
  { text: "خطأ", isCorrect: false, order: 1 },
];

function emptyQuestionDraft(): QuestionDraft {
  return {
    type: "MCQ",
    text: "",
    points: 1,
    options: [
      { text: "", isCorrect: true, order: 0 },
      { text: "", isCorrect: false, order: 1 },
    ],
  };
}

export function MentorQuizBuilder() {
  const { coursesResource, courses, courseId, setCourseId } = useCoursePicker();
  const [quizzes, setQuizzes] = useState<QuizListRow[]>([]);
  const [quizId, setQuizId] = useState("");
  const [quiz, setQuiz] = useState<ManagedQuiz | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<QuestionDraft | null>(null);
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(
    null,
  );

  // المدة والمحاولات «فارغة» = بلا حدّ، كما يفهمها الخادم (`timeLimitMin`
  // غائب، و`maxAttempts = 0`).
  const [newQuiz, setNewQuiz] = useState({
    title: "",
    passingScore: 60,
    timeLimitMin: "",
    maxAttempts: "",
  });

  const loadQuizzes = useCallback(async () => {
    if (!courseId) {
      setQuizzes([]);
      return;
    }
    try {
      const rows = await backendGet<QuizListRow[]>(
        `/quizzes/course/${courseId}`,
      );
      setQuizzes(rows);
      setQuizId((current) =>
        rows.some((r) => r.id === current) ? current : (rows[0]?.id ?? ""),
      );
    } catch (error) {
      setQuizzes([]);
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر تحميل الاختبارات"),
      });
    }
  }, [courseId]);

  const loadQuiz = useCallback(async () => {
    if (!quizId) {
      setQuiz(null);
      return;
    }
    try {
      setQuiz(await backendGet<ManagedQuiz>(`/quizzes/${quizId}/manage`));
    } catch (error) {
      setQuiz(null);
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر تحميل الاختبار"),
      });
    }
  }, [quizId]);

  useEffect(() => {
    void loadQuizzes();
  }, [loadQuizzes]);
  useEffect(() => {
    void loadQuiz();
    setDraft(null);
    setEditingQuestionId(null);
  }, [loadQuiz]);

  async function run(action: () => Promise<unknown>, successText: string) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
      await loadQuizzes();
      await loadQuiz();
      setNotice({ tone: "ok", text: successText });
    } catch (error) {
      setNotice({
        tone: "error",
        text: backendErrorMessage(error, "تعذّر تنفيذ الإجراء"),
      });
    } finally {
      setBusy(false);
    }
  }

  function createQuiz() {
    const title = newQuiz.title.trim();
    if (title.length < 2) {
      setNotice({
        tone: "error",
        text: "عنوان الاختبار يحتاج حرفين على الأقل",
      });
      return;
    }
    const timeLimitMin = Math.floor(Number(newQuiz.timeLimitMin));
    const maxAttempts = Math.floor(Number(newQuiz.maxAttempts));
    void run(async () => {
      const created = await backendPost<{ id: string }>("/quizzes", {
        courseId,
        title,
        passingScore: newQuiz.passingScore,
        ...(timeLimitMin > 0 ? { timeLimitMin } : {}),
        maxAttempts: maxAttempts > 0 ? maxAttempts : 0,
      });
      setNewQuiz({ title: "", passingScore: 60, timeLimitMin: "", maxAttempts: "" });
      setQuizId(created.id);
    }, "أُنشئ الاختبار");
  }

  function saveQuestion() {
    if (!draft || !quizId) return;
    const text = draft.text.trim();
    if (text.length < 2) {
      setNotice({ tone: "error", text: "نص السؤال يحتاج حرفين على الأقل" });
      return;
    }
    const options = draft.options
      .map((option, index) => ({
        ...option,
        text: option.text.trim(),
        order: index,
      }))
      .filter((option) => option.text);
    if (options.length < 2) {
      setNotice({
        tone: "error",
        text: "السؤال يحتاج خيارين على الأقل بنص غير فارغ",
      });
      return;
    }
    if (options.filter((option) => option.isCorrect).length !== 1) {
      setNotice({ tone: "error", text: "حدّد إجابة صحيحة واحدة بالضبط" });
      return;
    }

    const payload = { type: draft.type, text, points: draft.points, options };
    void run(
      async () => {
        if (editingQuestionId) {
          await backendPatch(
            `/quizzes/questions/${editingQuestionId}`,
            payload,
          );
        } else {
          await backendPost(`/quizzes/${quizId}/questions`, {
            ...payload,
            order: quiz?.questions.length ?? 0,
          });
        }
        setDraft(null);
        setEditingQuestionId(null);
      },
      editingQuestionId ? "حُفظ السؤال" : "أُضيف السؤال",
    );
  }

  function removeQuestion(question: ManagedQuestion) {
    if (!window.confirm("حذف هذا السؤال؟")) return;
    void run(
      () => backendDelete(`/quizzes/questions/${question.id}`),
      "حُذف السؤال",
    );
  }

  function editQuestion(question: ManagedQuestion) {
    setEditingQuestionId(question.id);
    setDraft({
      type: question.type,
      text: question.text,
      points: question.points,
      options: question.options.map((o) => ({
        text: o.text,
        isCorrect: o.isCorrect,
        order: o.order,
      })),
    });
  }

  const selected = quizzes.find((q) => q.id === quizId);
  const locked = (selected?._count.attempts ?? 0) > 0;

  if (coursesResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="منشئ الاختبارات" />
        <DashboardResourceState
          state={coursesResource}
          emptyTitle="لا توجد معسكرات مسندة إليك"
          emptyDescription="لا يمكن إنشاء اختبار قبل إسناد معسكر إليك."
          onRetry={coursesResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="منشئ الاختبارات"
        meta="أسئلة اختيار متعدد وصح/خطأ تُصحَّح آلياً فور تسليم الطالب."
      />

      <Card className="mentor-card mentor-authoring-bar">
        <SelectField
          label="المعسكر"
          id="quiz-course"
          value={courseId}
          onChange={(e) => setCourseId(e.target.value)}
        >
          {courses.length ? (
            courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))
          ) : (
            <option value="">لا توجد معسكرات</option>
          )}
        </SelectField>
        <SelectField
          label="الاختبار"
          id="quiz-select"
          value={quizId}
          onChange={(e) => setQuizId(e.target.value)}
        >
          {quizzes.length ? (
            quizzes.map((q) => (
              <option key={q.id} value={q.id}>
                {q.title} ({formatArNumber(q._count.questions)} أسئلة)
              </option>
            ))
          ) : (
            <option value="">لا توجد اختبارات</option>
          )}
        </SelectField>
      </Card>

      <NoticeLine notice={notice} />

      <div className="mentor-editor mentor-editor--quiz">
        <Card className="mentor-card">
          <div className="mentor-card__head">
            <h3>أسئلة الاختبار</h3>
            {quizId ? (
              <div className="mentor-authoring-module__tools">
                {/* النتائج متاحة من أول محاولة: من أجاب صحيحاً وخطأً، وأيّ الأسئلة أصعب. */}
                <Button
                  size="sm"
                  variant="secondary"
                  to={`/mentor/quizzes/${quizId}/results`}
                >
                  النتائج ({formatArNumber(selected?._count.attempts ?? 0)} محاولة)
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy || locked}
                  onClick={() => {
                    setEditingQuestionId(null);
                    setDraft(emptyQuestionDraft());
                  }}
                >
                  + سؤال
                </Button>
              </div>
            ) : null}
          </div>

          {locked ? (
            <p className="mentor-hint-box">
              سجّل {formatArNumber(selected?._count.attempts ?? 0)} طالب محاولات
              على هذا الاختبار — لم يعد قابلاً للتعديل حفاظاً على صحة النتائج.
              أنشئ اختباراً جديداً بدلاً منه.
            </p>
          ) : null}

          {quiz?.questions.length ? (
            <ol className="mentor-question-list">
              {quiz.questions.map((question, index) => (
                <li key={question.id}>
                  <div>
                    <strong>
                      {formatArNumber(index + 1)}. {question.text}
                    </strong>
                    <small>
                      {question.type === "TRUE_FALSE"
                        ? "صح/خطأ"
                        : "اختيار متعدد"}{" "}
                      · {formatArNumber(question.points)} نقطة ·{" "}
                      {formatArNumber(question.options.length)} خيارات
                    </small>
                  </div>
                  <div className="mentor-authoring-module__tools">
                    <button
                      type="button"
                      onClick={() => editQuestion(question)}
                      disabled={busy || locked}
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      className="is-danger"
                      onClick={() => removeQuestion(question)}
                      disabled={busy || locked}
                    >
                      حذف
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          ) : quizId ? (
            <p className="mentor-empty-line">
              لا أسئلة بعد — الاختبار لن يظهر للطالب حتى تُضاف أسئلة.
            </p>
          ) : (
            <p className="mentor-empty-line">
              أنشئ اختباراً لهذا المعسكر أولاً.
            </p>
          )}

          <div className="mentor-authoring-newquiz">
            <h4>اختبار جديد</h4>
            <div className="mentor-form-grid">
              <InputField
                label="العنوان"
                value={newQuiz.title}
                placeholder="اختبار الوحدة الأولى"
                onChange={(e) =>
                  setNewQuiz({ ...newQuiz, title: e.target.value })
                }
              />
              <InputField
                label="درجة النجاح ٪"
                type="number"
                min={0}
                max={100}
                value={newQuiz.passingScore}
                onChange={(e) =>
                  setNewQuiz({
                    ...newQuiz,
                    passingScore: Math.min(
                      100,
                      Math.max(0, Number(e.target.value) || 0),
                    ),
                  })
                }
              />
              <InputField
                label="المدة بالدقائق"
                type="number"
                min={1}
                value={newQuiz.timeLimitMin}
                placeholder="بلا حد زمني"
                onChange={(e) =>
                  setNewQuiz({ ...newQuiz, timeLimitMin: e.target.value })
                }
              />
              <InputField
                label="عدد المحاولات"
                type="number"
                min={1}
                value={newQuiz.maxAttempts}
                placeholder="غير محدود"
                onChange={(e) =>
                  setNewQuiz({ ...newQuiz, maxAttempts: e.target.value })
                }
              />
            </div>
            <Button
              variant="secondary"
              onClick={createQuiz}
              disabled={busy || !courseId}
            >
              إنشاء الاختبار
            </Button>
          </div>
        </Card>

        <Card className="mentor-card">
          <div className="mentor-card__head">
            <h3>{editingQuestionId ? "تعديل السؤال" : "سؤال جديد"}</h3>
            {draft ? (
              <button
                type="button"
                className="mentor-link-btn"
                onClick={() => {
                  setDraft(null);
                  setEditingQuestionId(null);
                }}
              >
                إلغاء
              </button>
            ) : null}
          </div>

          {draft ? (
            <QuestionForm
              draft={draft}
              busy={busy}
              onChange={setDraft}
              onSave={saveQuestion}
              quizPassingScore={quiz?.passingScore ?? 60}
            />
          ) : (
            <p className="mentor-empty-line">
              اختر سؤالاً لتعديله أو أضف سؤالاً جديداً.
            </p>
          )}
        </Card>
      </div>
    </Container>
  );
}

function QuestionForm({
  draft,
  busy,
  onChange,
  onSave,
  quizPassingScore,
}: {
  draft: QuestionDraft;
  busy: boolean;
  onChange: (draft: QuestionDraft) => void;
  onSave: () => void;
  quizPassingScore: number;
}) {
  function setType(type: QuestionDraft["type"]) {
    onChange({
      ...draft,
      type,
      // صح/خطأ خياران ثابتان — تحويل النوع يعيد ضبطهما بدل ترك خيارات معلّقة
      options:
        type === "TRUE_FALSE"
          ? TRUE_FALSE_OPTIONS.map((o) => ({ ...o }))
          : draft.options,
    });
  }

  function setOption(index: number, patch: Partial<ManagedOption>) {
    onChange({
      ...draft,
      options: draft.options.map((option, i) =>
        i === index ? { ...option, ...patch } : option,
      ),
    });
  }

  function markCorrect(index: number) {
    onChange({
      ...draft,
      options: draft.options.map((option, i) => ({
        ...option,
        isCorrect: i === index,
      })),
    });
  }

  return (
    <>
      <div className="mentor-form-grid">
        <SelectField
          label="نوع السؤال"
          id="question-type"
          value={draft.type}
          onChange={(e) => setType(e.target.value as QuestionDraft["type"])}
        >
          <option value="MCQ">اختيار متعدد</option>
          <option value="TRUE_FALSE">صح أم خطأ</option>
        </SelectField>
        <InputField
          label="النقاط"
          type="number"
          min={1}
          value={draft.points}
          onChange={(e) =>
            onChange({
              ...draft,
              points: Math.max(1, Number(e.target.value) || 1),
            })
          }
        />
      </div>

      <TextAreaField
        label="نص السؤال"
        id="question-text"
        rows={3}
        value={draft.text}
        onChange={(e) => onChange({ ...draft, text: e.target.value })}
      />

      <fieldset className="mentor-options">
        <legend>الخيارات — اختر الدائرة أمام الإجابة الصحيحة</legend>
        {draft.options.map((option, index) => (
          <div className="mentor-options__row" key={index}>
            <input
              type="radio"
              name="correct-option"
              checked={option.isCorrect}
              onChange={() => markCorrect(index)}
              aria-label={`الخيار ${index + 1} هو الصحيح`}
            />
            <input
              className="etra-input"
              value={option.text}
              placeholder={`الخيار ${index + 1}`}
              readOnly={draft.type === "TRUE_FALSE"}
              onChange={(e) => setOption(index, { text: e.target.value })}
            />
            {draft.type === "MCQ" && draft.options.length > 2 ? (
              <button
                type="button"
                className="is-danger"
                aria-label={`حذف الخيار ${index + 1}`}
                onClick={() =>
                  onChange({
                    ...draft,
                    options: draft.options.filter((_, i) => i !== index),
                  })
                }
              >
                ×
              </button>
            ) : null}
          </div>
        ))}

        {draft.type === "MCQ" && draft.options.length < 10 ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              onChange({
                ...draft,
                options: [
                  ...draft.options,
                  { text: "", isCorrect: false, order: draft.options.length },
                ],
              })
            }
          >
            + خيار
          </Button>
        ) : null}
      </fieldset>

      <p className="mentor-hint-box">
        ينجح الطالب عند {formatArPercent(quizPassingScore)} من مجموع النقاط.
      </p>

      <Button
        variant="primary"
        onClick={onSave}
        disabled={busy}
        style={{ marginTop: 14 }}
      >
        {busy ? "جارٍ الحفظ..." : "حفظ السؤال"}
      </Button>
    </>
  );
}
