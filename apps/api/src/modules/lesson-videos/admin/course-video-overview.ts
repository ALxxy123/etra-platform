/**
 * حالة مقاطع دروس معسكرٍ واحد كما يحتاجها الأدمن حين يرفع نيابةً عن المرشد.
 *
 * دالة نقيّة: الخدمة تجلب الصفوف، وهنا يُحسم «ما مصدر مقطع هذا الدرس؟ ومن
 * رفعه؟ وهل ينتظر شيءٌ مراجعتي؟» — فيُختبر المنطق دون قاعدة.
 */

export type OverviewUploader = {
  id: string;
  fullName: string | null;
  email: string;
  role: string;
};

export type OverviewUpload = {
  id: string;
  lessonId: string;
  provider: 'BUNNY' | 'CRANL';
  fileName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'REPLACED';
  bunnyVideoId: string | null;
  sizeMb: number | null;
  processingStatus: string | null;
  processingProgress: number | null;
  reviewedAt: Date | null;
  createdAt: Date;
  uploadedBy: OverviewUploader;
};

export type OverviewLesson = {
  id: string;
  title: string;
  type: string;
  order: number;
  videoUrl: string | null;
  bunnyVideoId: string | null;
  videoUploadId: string | null;
};

export type OverviewModule = {
  id: string;
  title: string;
  order: number;
  lessons: OverviewLesson[];
};

/** مصدر ما يشاهده الطالب الآن، بترتيب أسبقية التشغيل نفسه. */
export type LessonVideoSource = 'UPLOAD' | 'LINK' | 'NONE';

const uploaderName = (user: OverviewUploader) => user.fullName?.trim() || user.email;

function describeUpload(upload: OverviewUpload) {
  return {
    uploadId: upload.id,
    provider: upload.provider,
    fileName: upload.fileName,
    uploadedBy: { id: upload.uploadedBy.id, name: uploaderName(upload.uploadedBy) },
    byAdmin: upload.uploadedBy.role === 'ADMIN',
    approvedAt: upload.reviewedAt,
  };
}

/**
 * رفعةٌ منتظرة «مكتملة» = فيها ما يُراجَع: وصل حجمها من المزوّد، وإن كانت
 * على CranL فقد غادرت مرحلة الرفع. غيرها رفعٌ جارٍ أو متروك.
 */
const isComplete = (upload: OverviewUpload) =>
  upload.sizeMb !== null &&
  (upload.provider === 'BUNNY' || upload.processingStatus !== 'UPLOADING');

export function buildCourseVideoOverview(
  modules: OverviewModule[],
  uploads: OverviewUpload[],
) {
  const byId = new Map(uploads.map((u) => [u.id, u]));
  const byBunny = new Map(
    uploads
      .filter((u) => u.provider === 'BUNNY' && u.status === 'APPROVED' && u.bunnyVideoId)
      .map((u) => [u.bunnyVideoId!, u]),
  );

  let lessons = 0;
  let videoLessons = 0;
  let withVideo = 0;
  let missing = 0;
  let awaitingReview = 0;

  const shaped = modules.map((module) => ({
    id: module.id,
    title: module.title,
    order: module.order,
    lessons: module.lessons.map((lesson) => {
      lessons += 1;
      const isVideo = lesson.type === 'VIDEO';
      if (isVideo) videoLessons += 1;

      // الأسبقية كما في التشغيل: مقطع CranL، ثم Bunny القديم، ثم الرابط الخارجي.
      const active =
        (lesson.videoUploadId && byId.get(lesson.videoUploadId)) ||
        (lesson.bunnyVideoId && byBunny.get(lesson.bunnyVideoId)) ||
        null;
      const source: LessonVideoSource =
        lesson.videoUploadId || lesson.bunnyVideoId
          ? 'UPLOAD'
          : lesson.videoUrl
            ? 'LINK'
            : 'NONE';
      if (source !== 'NONE') withVideo += 1;
      else if (isVideo) missing += 1;

      const pending = uploads
        .filter((u) => u.lessonId === lesson.id && u.status === 'PENDING')
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((u) => {
          const complete = isComplete(u);
          const byAdmin = u.uploadedBy.role === 'ADMIN';
          if (complete && !byAdmin) awaitingReview += 1;
          return {
            uploadId: u.id,
            provider: u.provider,
            fileName: u.fileName,
            uploadedBy: { id: u.uploadedBy.id, name: uploaderName(u.uploadedBy) },
            byAdmin,
            complete,
            processingStatus: u.processingStatus,
            processingProgress: u.processingProgress,
            createdAt: u.createdAt,
          };
        });

      return {
        id: lesson.id,
        title: lesson.title,
        type: lesson.type,
        order: lesson.order,
        source,
        hasLink: Boolean(lesson.videoUrl),
        current: active ? describeUpload(active) : null,
        pending,
      };
    }),
  }));

  return {
    modules: shaped,
    summary: { lessons, videoLessons, withVideo, missing, awaitingReview },
  };
}
