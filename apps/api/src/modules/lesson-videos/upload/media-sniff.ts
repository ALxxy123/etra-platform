/**
 * صيغ المقاطع المقبولة للرفع، وفحصها من **بايتاتها** لا من اسمها.
 *
 * `File.type` يأتي من سجلّ نظام التشغيل لا من الملف، والامتداد يكتبه أيّ أحد.
 * لذلك اللاحقة فحصٌ مبكّر يوفّر رحلة رفعٍ محكومة بالفشل، والحكم لما في
 * الملف: توقيع الحاوية في أوّل بايتاته، ثم ffprobe في العامل.
 */
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'webm', 'mkv'] as const;
export type VideoExtension = (typeof VIDEO_EXTENSIONS)[number];

export type VideoContainer = 'isobmff' | 'matroska';

/** الحاويات التي يشغّلها المتصفّح مباشرة في وضع `direct` (بلا ترميز). */
export const DIRECT_PLAYABLE: ReadonlySet<VideoContainer> = new Set(['isobmff', 'matroska']);

export function videoExtension(fileName: string): VideoExtension | null {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extension)
    ? (extension as VideoExtension)
    : null;
}

/**
 * الحاوية من أول البايتات، أو `null` لما ليس مقطعاً.
 *
 * - ISO BMFF (MP4/MOV/M4V): الصندوق الأول طوله ٤ بايتات ثم نوعه — `ftyp`
 *   غالباً، وفي ملفات QuickTime القديمة قد يسبقه `wide` أو `free` أو `mdat`.
 * - Matroska/WebM: توقيع EBML `1A 45 DF A3`.
 */
export function sniffContainer(head: Buffer): VideoContainer | null {
  if (head.length >= 4 && head.readUInt32BE(0) === 0x1a45dfa3) return 'matroska';
  if (head.length < 12) return null;
  const boxes = new Set(['ftyp', 'moov', 'mdat', 'wide', 'free', 'skip', 'pnot']);
  let offset = 0;
  // نمشي صندوقين على الأكثر: يكفي لتجاوز `wide`/`free` قبل `ftyp`.
  for (let i = 0; i < 2 && offset + 8 <= head.length; i += 1) {
    const size = head.readUInt32BE(offset);
    const type = head.toString('latin1', offset + 4, offset + 8);
    if (!boxes.has(type)) return null;
    if (type === 'ftyp' || type === 'moov' || type === 'mdat') return 'isobmff';
    if (size < 8) return null;
    offset += size;
  }
  return null;
}
