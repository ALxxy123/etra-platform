/**
 * ما الذي يستطيع مشغّل الدرس تشغيله من رابط فيديو؟ — دالة خالصة مشتركة بين
 * الخادم (يرفض الحفظ) ونموذج المرشد (ينبّه قبل الحفظ) وصفحة الطالب (تعرض
 * رسالة صادقة بدل مستطيل أسود).
 *
 * ### لماذا وُجدت
 *
 * كان حقل `videoUrl` يقبل أي رابط، والطالب يرى ما تقرّره صفحته وحدها:
 * رابط YouTube ← مشغّل إترا، وكل ما سواه ← عنصر `<video>`. فلصق مرشدون روابط
 * مشاركة Google Drive (`drive.google.com/file/d/…/view`) — وهي صفحة HTML لا
 * ملف فيديو — فحُفظت بلا اعتراض، ورأى الطلاب مشغّلاً أسود عالقاً على 0:00
 * (ستّة دروس في معسكر واحد، 2026-11-01). المرشد لا يعرف، والطالب يظنّ العيب
 * في جهازه.
 *
 * فالحكم هنا واحد للطرفين: ما لا يشغّله المشغّل لا يُحفظ أصلاً.
 */

// Runtime URL exists in supported browsers and Node; this shared package intentionally has no DOM lib.
type ParsedUrl = {
  protocol: string;
  hostname: string;
  pathname: string;
  searchParams: { get(name: string): string | null };
};
declare const URL: { new (value: string): ParsedUrl };

/** نطاقات YouTube الدقيقة — `youtube.com.evil.example` ليس منها. */
const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtu.be']);

/** المعرّف يُركَّب في `src` إطار، فترشيحه حاجز حقن لا تجميل. */
const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,64}$/;

/**
 * صيغ يشغّلها `<video>` في كل المتصفّحات الحديثة دون مكتبة.
 * `m3u8` (HLS) خارجها عمداً: كروم على الحاسب لا يشغّله أصلياً.
 */
const DIRECT_VIDEO_PATH = /\.(mp4|m4v|webm|ogv|ogg|mov)$/i;

export type LessonVideoSource =
  | { kind: 'youtube'; videoId: string }
  | { kind: 'file' }
  | { kind: 'unsupported'; reason: 'google-drive' | 'not-a-video' };

/**
 * يستخرج معرّف الفيديو من رابط صفحة YouTube، أو `null` لغير ذلك.
 */
export function youtubeVideoId(value?: string | null): string | null {
  const url = parseUrl(value);
  if (!url) return null;
  const host = hostOf(url);
  if (!YOUTUBE_HOSTS.has(host)) return null;

  let videoId: string | null = null;
  if (host === 'youtu.be') {
    videoId = url.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (url.pathname === '/watch') {
    videoId = url.searchParams.get('v');
  } else {
    const [kind, id] = url.pathname.split('/').filter(Boolean);
    if (kind === 'embed' || kind === 'shorts' || kind === 'live') {
      videoId = id ?? null;
    }
  }
  return videoId && YOUTUBE_ID.test(videoId) ? videoId : null;
}

/** نوع الرابط من جهة المشغّل، أو `null` لدرسٍ بلا رابط. */
export function lessonVideoSource(value?: string | null): LessonVideoSource | null {
  if (!value?.trim()) return null;
  const videoId = youtubeVideoId(value);
  if (videoId) return { kind: 'youtube', videoId };

  const url = parseUrl(value);
  if (url?.protocol === 'https:' && DIRECT_VIDEO_PATH.test(url.pathname)) {
    return { kind: 'file' };
  }
  if (url && /(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$/.test(hostOf(url))) {
    return { kind: 'unsupported', reason: 'google-drive' };
  }
  return { kind: 'unsupported', reason: 'not-a-video' };
}

/** رسالة المرشد حين يُرفض الرابط — نفسها في النموذج وفي ردّ الخادم. */
export function lessonVideoUrlProblem(value?: string | null): string | null {
  const source = lessonVideoSource(value);
  if (source?.kind !== 'unsupported') return null;
  return source.reason === 'google-drive'
    ? 'روابط Google Drive لا تعمل في مشغّل الدروس — الطالب يرى شاشة سوداء. ارفع المقطع عبر المنصة (الزر أسفل هذا الحقل)، أو ضعه على YouTube (عام أو غير مدرج) والصق رابطه.'
    : 'هذا الرابط ليس فيديو يمكن تشغيله. المقبول: رابط YouTube، أو رابط مباشر لملف ‎.mp4 أو ‎.webm يبدأ بـhttps — أو ارفع المقطع عبر المنصة.';
}

function parseUrl(value?: string | null): ParsedUrl | null {
  if (!value) return null;
  try {
    return new URL(value.trim());
  } catch {
    return null;
  }
}

function hostOf(url: ParsedUrl): string {
  return url.hostname.toLowerCase().replace(/^www\./, '');
}
