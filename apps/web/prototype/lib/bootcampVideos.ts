/**
 * حالة مقاطع دروس المعسكر في شاشة الأدمن «الرفع نيابةً عن المرشد».
 *
 * نقيّة عن React كي تُختبر: الشكل يطابق `GET /lesson-videos/admin/courses/:id`.
 */

export type VideoSource = "UPLOAD" | "LINK" | "NONE";

export type VideoPerson = { id: string; name: string };

export type BootcampVideoLesson = {
  id: string;
  title: string;
  type: string;
  order: number;
  source: VideoSource;
  hasLink: boolean;
  current: {
    uploadId: string;
    fileName: string;
    uploadedBy: VideoPerson;
    byAdmin: boolean;
  } | null;
  pending: {
    uploadId: string;
    fileName: string;
    uploadedBy: VideoPerson;
    byAdmin: boolean;
    complete: boolean;
    processingStatus: string | null;
    processingProgress: number | null;
  }[];
};

export type BootcampVideos = {
  course: { id: string; title: string; kind: string; mentor: VideoPerson | null };
  modules: { id: string; title: string; order: number; lessons: BootcampVideoLesson[] }[];
  summary: {
    lessons: number;
    videoLessons: number;
    withVideo: number;
    missing: number;
    awaitingReview: number;
  };
};

export type BootcampVideoFilter = "all" | "missing" | "review";

export type LessonVideoStatus = {
  tone: "success" | "info" | "warning" | "gray" | "brand";
  label: string;
  detail: string | null;
};

const LESSON_TYPE: Record<string, string> = {
  VIDEO: "فيديو",
  PDF: "ملف PDF",
  FILE: "ملف",
  TEXT: "نص",
};

/** رفعة المرشد المكتملة التي تنتظر قرار الأدمن — إن وُجدت. */
export function mentorUploadAwaitingReview(lesson: BootcampVideoLesson) {
  return lesson.pending.find((p) => !p.byAdmin && p.complete) ?? null;
}

/**
 * ما يُعرض للأدمن عن الدرس، بأولوية ما يحتاج فعلاً منه: رفعته الجارية أولاً،
 * ثم مقطع المرشد المنتظر، ثم ما يعمل في الدرس الآن.
 */
export function lessonVideoStatus(lesson: BootcampVideoLesson): LessonVideoStatus {
  const adminWorking = lesson.pending.find((p) => p.byAdmin);
  if (adminWorking)
    return {
      tone: "brand",
      label: adminWorking.complete ? "رفعتك قيد المعالجة" : "رفعتك لم تكتمل",
      detail: `«${adminWorking.fileName}»`,
    };
  const mentorWaiting = mentorUploadAwaitingReview(lesson);
  if (mentorWaiting)
    return {
      tone: "warning",
      label: "مقطع المرشد بانتظار مراجعتك",
      detail: `«${mentorWaiting.fileName}» — ${mentorWaiting.uploadedBy.name}`,
    };
  if (lesson.source === "UPLOAD")
    return {
      tone: "success",
      label: lesson.current?.byAdmin ? "مرفوع من الإدارة" : "مقطع مرفوع",
      detail: lesson.current
        ? `«${lesson.current.fileName}» — رفعه ${lesson.current.uploadedBy.name}`
        : null,
    };
  if (lesson.source === "LINK")
    return { tone: "info", label: "رابط خارجي", detail: "يعمل برابط يوتيوب أو رابط خارجي" };
  return lesson.type === "VIDEO"
    ? { tone: "gray", label: "بلا مقطع", detail: null }
    : { tone: "gray", label: LESSON_TYPE[lesson.type] ?? lesson.type, detail: null };
}

export function matchesVideoFilter(
  lesson: BootcampVideoLesson,
  filter: BootcampVideoFilter,
): boolean {
  if (filter === "missing") return lesson.type === "VIDEO" && lesson.source === "NONE";
  if (filter === "review") return mentorUploadAwaitingReview(lesson) !== null;
  return true;
}

/** وحدات المعسكر بعد التصفية — الوحدة الفارغة تُخفى إلا في «كل الدروس». */
export function filterBootcampModules(
  modules: BootcampVideos["modules"],
  filter: BootcampVideoFilter,
) {
  return modules
    .map((module) => ({
      ...module,
      lessons: module.lessons.filter((lesson) => matchesVideoFilter(lesson, filter)),
    }))
    .filter((module) => filter === "all" || module.lessons.length > 0);
}
