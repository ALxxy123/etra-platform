import { Logger } from '@nestjs/common';

const OEMBED_URL = 'https://www.youtube.com/oembed';
const TIMEOUT_MS = 5_000;
const logger = new Logger('YouTubeEmbedCheck');

/**
 * هل يُشغَّل فيديو YouTube هذا داخل صفحة غير YouTube؟ يعيد رسالة للمرشد أو
 * `null` حين يعمل.
 *
 * مشغّل الدرس يضمّن الفيديو، والتضمين يفشل حين يكون الفيديو خاصاً أو منع
 * صاحبه التضمين — فيرى الطالب «تعذّر تشغيل الفيديو» ولا حيلة له
 * (`Y1EHRVPcg4U`، 2026-11-01). نقطة oEmbed الرسمية تجيب بالحكم نفسه:
 * 200 يعمل، 401/403 خاص أو ممنوع التضمين، 404/400 غير موجود.
 *
 * **يفتح عند الشك:** انقطاع YouTube أو تقييده لخادمنا لا يمنع المرشد من الحفظ،
 * فالفحص حارسٌ لخطأٍ شائع لا بوابةٌ تتعطّل المنصة بتعطّلها.
 */
export async function youtubeEmbedProblem(videoId: string): Promise<string | null> {
  const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  let status: number;
  try {
    const response = await fetch(
      `${OEMBED_URL}?format=json&url=${encodeURIComponent(watchUrl)}`,
      { signal: AbortSignal.timeout(TIMEOUT_MS) },
    );
    status = response.status;
  } catch (error) {
    logger.warn(`تعذّر فحص YouTube ${videoId}: ${(error as Error).message}`);
    return null;
  }

  if (status === 401 || status === 403) {
    return 'فيديو YouTube هذا لا يعمل خارج YouTube: إمّا أنه «خاص» أو أن صاحبه منع التضمين. من YouTube Studio اجعله «عاماً» أو «غير مدرج» وفعّل «السماح بالتضمين»، ثم احفظ — أو ارفع المقطع عبر المنصة.';
  }
  if (status === 404 || status === 400) {
    return 'لم نجد فيديو YouTube بهذا الرابط — ربما حُذف أو الرابط ناقص. انسخ الرابط من زرّ «مشاركة» في YouTube.';
  }
  if (status !== 200) logger.warn(`فحص YouTube ${videoId} أعاد ${status} — يُقبل الرابط`);
  return null;
}
