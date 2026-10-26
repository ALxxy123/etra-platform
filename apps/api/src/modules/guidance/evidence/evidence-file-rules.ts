import { GUIDANCE_EVIDENCE_FILE_MAX_BYTES, type GuidanceEvidenceFileType } from '@etra/validators';

/**
 * ملف الدليل المرفوع (§18) — دوال نقيّة.
 *
 * الملف يُحفظ خاصاً في القاعدة ويُسلَّم للمراجع بالنوع المستنتج من محتواه: نوعٌ يدّعيه
 * المتصفح (`text/html` باسم صورة) لا يصل إلى متصفح المرشد أبداً. والاسم يُنظَّف ويُعطى
 * امتداد نوعه الحقيقي — لا `report.pdf.exe`.
 */

/** ملف رُفع ولم يدخل تسليماً خلال هذه المدة يُحذف. */
export const DRAFT_FILE_TTL_MS = 24 * 3_600_000;

const startsWith = (buffer: Buffer, bytes: number[], offset = 0) =>
  buffer.length >= offset + bytes.length && bytes.every((byte, index) => buffer[offset + index] === byte);
const ascii = (text: string) => [...Buffer.from(text, 'ascii')];

/** نوع الملف من بايتاته الأولى — `null` لما ليس من الأنواع المقبولة. */
export function sniffEvidenceType(buffer: Buffer): GuidanceEvidenceFileType | null {
  if (startsWith(buffer, ascii('%PDF-'))) return 'application/pdf';
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buffer, ascii('RIFF')) && startsWith(buffer, ascii('WEBP'), 8)) return 'image/webp';
  return null;
}

const EXTENSION: Record<GuidanceEvidenceFileType, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** multer يقرأ اسم الملف latin1: الاسم العربي يصل مشوّهاً فيُعاد إلى UTF-8 إن صحّ. */
function decodeName(name: string): string {
  // \u0641\u064a\u0647 \u0645\u062d\u0631\u0641 \u0641\u0648\u0642 latin1: \u0627\u0644\u0627\u0633\u0645 \u0648\u0635\u0644 UTF-8 \u0633\u0644\u064a\u0645\u0627\u064b.
  if (/[\u0100-\uffff]/.test(name)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return decoded.includes('\ufffd') ? name : decoded;
}

/**
 * اسم يُعرض ويُنزَّل به الملف: بلا مسار ولا محارف تحكّم ولا ما يكسر ترويسة التنزيل، وبامتداد
 * نوعه المستنتج.
 */
export function safeEvidenceName(original: string, contentType: GuidanceEvidenceFileType): string {
  const base = decodeName(original)
    .split(/[\\/]/)
    .pop()!
    .normalize('NFC')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>:|?*;%]/g, '')
    .replace(/\.[A-Za-z0-9]{1,8}$/, '')
    .replace(/[.\s]+/g, ' ')
    .trim()
    .slice(0, 100);
  return `${base || 'evidence'}.${EXTENSION[contentType]}`;
}

export type EvidenceFileIssue = 'EMPTY' | 'TOO_LARGE' | 'BAD_TYPE';

export function checkEvidenceFile(buffer: Buffer | undefined): { contentType: GuidanceEvidenceFileType } | { issue: EvidenceFileIssue } {
  if (!buffer || buffer.length === 0) return { issue: 'EMPTY' };
  if (buffer.length > GUIDANCE_EVIDENCE_FILE_MAX_BYTES) return { issue: 'TOO_LARGE' };
  const contentType = sniffEvidenceType(buffer);
  return contentType ? { contentType } : { issue: 'BAD_TYPE' };
}

export interface EvidenceFileAccess {
  /** صاحب الاشتراك. */
  studentUserId: string;
  /** مرشد الاشتراك المعيَّن الآن. */
  mentorUserId: string | null;
  /** دخل تسليماً — قبله الملف مسودة عند صاحبه وحده. */
  attached: boolean;
}

/**
 * من ينزّل الملف: صاحبه دائماً؛ والمرشد المعيَّن والأدمن بعد دخوله تسليماً فقط — ملفٌ
 * لم يُسلَّم ليس دليلاً بعد ولا شأن للفريق به.
 */
export function canDownloadEvidence(viewer: { id: string; role: 'STUDENT' | 'MENTOR' | 'ADMIN' }, file: EvidenceFileAccess): boolean {
  if (viewer.role === 'STUDENT') return file.studentUserId === viewer.id;
  if (!file.attached) return false;
  return viewer.role === 'ADMIN' || file.mentorUserId === viewer.id;
}

/** ترويسة التنزيل: اسم ASCII احتياطي واسم UTF-8 مرمّز (RFC 5987). */
export function contentDisposition(fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
