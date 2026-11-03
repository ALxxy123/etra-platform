/**
 * قوائم HLS كما يخرجها العامل، وإعادة كتابتها لكل جلسة مشاهدة.
 *
 * ### لماذا تُعاد كتابة القوائم
 *
 * الحاوية خاصة: لا شيء فيها يُقرأ بلا توقيع. حماية `master.m3u8` وحدها لا
 * تكفي — من يعرف اسم المقطع يجلب أجزاءه مباشرة. لذلك تُخدَم القوائم (نصوص
 * صغيرة) من الـAPI بعد فحص الرمز، وكل سطر جزءٍ فيها يُستبدل برابط موقّع على
 * واجهة S3 بمهلة الجلسة. البايتات الثقيلة تذهب من الحاوية إلى المتصفّح
 * مباشرة ولا تمرّ بخادمنا.
 */

/** اسم الجودة كما يكتبه العامل في `var_stream_map` (`1080p`، `720p`، …). */
export const RENDITION_NAME = /^[0-9]{3,4}p$/;

const SEGMENT_URI = /^[A-Za-z0-9_-]{1,64}\.(m4s|mp4|ts)$/;
const MAP_URI = /#EXT-X-MAP:URI="([^"]+)"/;

/**
 * القائمة الرئيسية تمرّ كما هي بعد التحقّق من أن كل جودة فيها معروفة.
 *
 * روابطها نسبية (`720p/index.m3u8`) فتُحلّ على مسار الجلسة نفسها — لا حاجة
 * لإعادة كتابة، ولا مجال لأن تشير قائمة معدَّلة في الحاوية إلى خارجها.
 */
export function checkMasterPlaylist(text: string, allowed: ReadonlySet<string>): string {
  if (!text.startsWith('#EXTM3U')) throw new Error('القائمة الرئيسية ليست HLS');
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^([^/]+)\/index\.m3u8$/.exec(trimmed);
    if (!match || !allowed.has(match[1]!)) {
      throw new Error(`مرجع غير متوقّع في القائمة الرئيسية: ${trimmed.slice(0, 40)}`);
    }
  }
  return text;
}

/** أسماء الملفات التي تشير إليها قائمة جودة (الأجزاء وملف التهيئة). */
export function variantFiles(text: string): string[] {
  const files: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const map = MAP_URI.exec(trimmed);
    if (map) files.push(map[1]!);
    else if (trimmed && !trimmed.startsWith('#')) files.push(trimmed);
  }
  return files;
}

/**
 * قائمة جودة بروابط موقّعة. `signer` يحوّل اسم ملف إلى رابط مؤقت.
 *
 * ما لا يطابق نمط أسماء العامل يُرفض بدل أن يُوقَّع: قائمةٌ عُبث بها في
 * الحاوية لا يجوز أن تصير أداة توقيع لمفاتيح خارج مجلّد المقطع.
 */
export async function signVariantPlaylist(
  text: string,
  signer: (file: string) => Promise<string>,
): Promise<string> {
  if (!text.startsWith('#EXTM3U')) throw new Error('قائمة الجودة ليست HLS');
  if (!text.includes('#EXT-X-ENDLIST')) throw new Error('قائمة الجودة غير مكتملة');
  const lines = text.split(/\r?\n/);
  const out = await Promise.all(
    lines.map(async (line) => {
      const trimmed = line.trim();
      const map = MAP_URI.exec(trimmed);
      if (map) {
        const file = map[1]!;
        if (!SEGMENT_URI.test(file)) throw new Error('ملف تهيئة غير متوقّع');
        return trimmed.replace(MAP_URI, `#EXT-X-MAP:URI="${await signer(file)}"`);
      }
      if (!trimmed || trimmed.startsWith('#')) return line;
      if (!SEGMENT_URI.test(trimmed)) throw new Error('جزء غير متوقّع في القائمة');
      return signer(trimmed);
    }),
  );
  return out.join('\n');
}
