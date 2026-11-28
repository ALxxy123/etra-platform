/**
 * سياسة وسائط المحادثة (صور وفيديو بين الطالب والمرشد) — مصدر واحد للحدود.
 *
 * الواجهة تقرأ هذه القيم لترفض مبكّراً برسالة مفهومة قبل أي رفع، والخادم
 * يطبّقها نفسها في التذكرة وفي الاعتماد. أي تعديل هنا يسري على الطرفين معاً.
 *
 * قائمة سماح لا منع: SVG وHTML ممنوعان لأنهما يحملان سكربتاً، وما لا يعرضه
 * المتصفّح مباشرةً (HEIC، MKV) لا معنى لقبوله في محادثة.
 */
export const CHAT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
/** `video/quicktime` = ‎.mov من كاميرا الآيفون؛ سفاري وكروم يشغّلان H.264 داخله. */
export const CHAT_VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;

export type ChatImageType = (typeof CHAT_IMAGE_TYPES)[number];
export type ChatVideoType = (typeof CHAT_VIDEO_TYPES)[number];
export type ChatMediaKind = 'IMAGE' | 'VIDEO';

/** الصورة تُضغط في المتصفّح قبل الرفع، فهذا سقف لا حجم متوقّع. */
export const CHAT_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
/** ١٥٠ ميغا ≈ عشر دقائق بجودة جوال 1080p — أطول من ذلك مكانه درسٌ لا رسالة. */
export const CHAT_VIDEO_MAX_BYTES = 150 * 1024 * 1024;
/** أقصى عدد وسائط في رسالة واحدة. */
export const CHAT_MAX_ATTACHMENTS = 10;
/** تذاكر رفع لكل مستخدم في الساعة — سقف إساءة لا حدّ استعمال عادي. */
export const CHAT_UPLOADS_PER_HOUR = 80;

export function chatMediaKindOf(contentType: string): ChatMediaKind | null {
  const type = normalizeChatContentType(contentType);
  if ((CHAT_IMAGE_TYPES as readonly string[]).includes(type)) return 'IMAGE';
  if ((CHAT_VIDEO_TYPES as readonly string[]).includes(type)) return 'VIDEO';
  return null;
}

export function chatMediaMaxBytes(kind: ChatMediaKind): number {
  return kind === 'IMAGE' ? CHAT_IMAGE_MAX_BYTES : CHAT_VIDEO_MAX_BYTES;
}

/** `image/jpg` و`video/x-m4v` أسماء بديلة شائعة لنوعين مسموحين أصلاً. */
const ALIASES: Record<string, string> = {
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'video/x-m4v': 'video/mp4',
  'video/m4v': 'video/mp4',
};

export function normalizeChatContentType(contentType: string): string {
  const base = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return ALIASES[base] ?? base;
}
