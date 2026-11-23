/**
 * «المعاينة المجانية» — **مصدر واحد** لسؤال: أي درس يُفتح للزائر بلا حساب؟
 *
 * الجواب: **تلقائياً** أول درس قابل للمشاهدة في المنهج، ومعه كل درس علّمه
 * المرشد `isPreview` **ووافق عليه الأدمن** (`previewApprovedAt`). المرشد
 * يطلب فتح محتوى مدفوع مجاناً، والقرار التجاري للأدمن؛ أما الدرس الأول
 * فمفتوح بلا طلب، وإلا بقيت الخدمة منشورة ولا تظهر في أي معسكر.
 *
 * صفحة المعسكر العامة (تُظهر الزر) وحارس الوصول (يفتح الدرس) يقرآن من هنا،
 * بالترتيب نفسه، فلا يظهر زرٌّ يردّ ٤٠٤ ولا يُفتح درسٌ بلا زر.
 */

/** ترتيب المنهج كما يراه الزائر. الفاصلان الأخيران يحسمان تساوي `order`. */
export const CURRICULUM_ORDER: Array<
  { order: 'asc' } | { createdAt: 'asc' } | { id: 'asc' }
> = [{ order: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }];

/** ما يلزم من الدرس للحكم — لا يُعاد أي منه في استجابة عامة. */
export const PREVIEW_CANDIDATE_SELECT = {
  id: true,
  type: true,
  videoUploadId: true,
  bunnyVideoId: true,
  videoUrl: true,
} as const;

export interface PreviewCandidate {
  id: string;
  type: string;
  videoUploadId: string | null;
  bunnyVideoId: string | null;
  videoUrl: string | null;
}

/**
 * صفحة المعاينة تشغّل الفيديو وتعرض النص. درس «ملف» أو PDF لا معاينة له
 * **إلا إن رُفع له مقطع** (CranL أو Bunny): منذ 1.90.2 يُعرض المقطع فوق ملف
 * الدرس، فمعسكر كل دروسه ملفات يصير له معاينة حين يُرفع مقطع يومه الأول.
 * الرابط الخارجي لا يكفي لدرس الملفات، لأن صفحة الدرس لا تعرضه فيه.
 */
function isWatchable(lesson: PreviewCandidate): boolean {
  if (lesson.type === 'TEXT') return true;
  const uploaded = Boolean(lesson.videoUploadId || lesson.bunnyVideoId);
  if (lesson.type !== 'VIDEO') return uploaded;
  return uploaded || Boolean(lesson.videoUrl);
}

/**
 * أول درس قابل للمشاهدة في منهجٍ مرتَّب بـ`CURRICULUM_ORDER` — أو `null` إن
 * لم يُرفع للمعسكر محتوى بعد.
 */
export function autoPreviewLessonId(
  modules: ReadonlyArray<{ lessons: ReadonlyArray<PreviewCandidate> }>,
): string | null {
  for (const module of modules) {
    const lesson = module.lessons.find(isWatchable);
    if (lesson) return lesson.id;
  }
  return null;
}

/** علامة المرشد لا تفتح الدرس وحدها: تلزمها موافقة الأدمن. */
export function isApprovedPreview(lesson: {
  isPreview: boolean;
  previewApprovedAt: Date | null;
}): boolean {
  return lesson.isPreview && lesson.previewApprovedAt !== null;
}

/**
 * ماذا يُكتب في `previewApprovedAt` عند حفظ درس؟ `undefined` = لا تغيير.
 *
 * - العلامة لم تُرسَل: لا تغيير.
 * - أُزيلت: تسقط الموافقة معها، فإعادة التعليم لاحقاً طلب جديد.
 * - الأدمن علّم (أو حفظ درساً معلَّقاً): حفظُه هو الموافقة.
 * - المرشد علّم درساً لم يكن معلَّماً: طلب معلَّق. وإن كان معلَّماً أصلاً فلا
 *   تغيير — تعديل العنوان لا يُسقط موافقة سابقة ولا يمنح موافقة.
 */
export function nextPreviewApproval(input: {
  requested: boolean | undefined;
  isAdmin: boolean;
  current?: { isPreview: boolean; previewApprovedAt: Date | null };
  now?: Date;
}): Date | null | undefined {
  if (input.requested === undefined) return undefined;
  if (!input.requested) return null;
  if (input.isAdmin) return input.current?.previewApprovedAt ?? input.now ?? new Date();
  return input.current?.isPreview ? undefined : null;
}
