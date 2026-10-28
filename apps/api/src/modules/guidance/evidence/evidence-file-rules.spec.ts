import { describe, expect, it } from 'vitest';
import { GUIDANCE_EVIDENCE_FILE_MAX_BYTES, guidanceEvidenceItemSchema } from '@etra/validators';
import { canDownloadEvidence, checkEvidenceFile, contentDisposition, safeEvidenceName, sniffEvidenceType } from './evidence-file-rules';

const PDF = Buffer.from('%PDF-1.7\n%âãÏÓ\n1 0 obj\n');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 ')]);

describe('نوع ملف الدليل من محتواه', () => {
  it('PDF والصور الثلاث تُقبل؛ وما سواها لا — مهما ادّعى اسمه', () => {
    expect(sniffEvidenceType(PDF)).toBe('application/pdf');
    expect(sniffEvidenceType(PNG)).toBe('image/png');
    expect(sniffEvidenceType(JPEG)).toBe('image/jpeg');
    expect(sniffEvidenceType(WEBP)).toBe('image/webp');
    expect(sniffEvidenceType(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(sniffEvidenceType(Buffer.from('PK\u0003\u0004zip'))).toBeNull();
    expect(sniffEvidenceType(Buffer.from('MZ\u0090\u0000exe'))).toBeNull();
    expect(sniffEvidenceType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    // RIFF ليس WEBP وحده (AVI، WAV).
    expect(sniffEvidenceType(Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('AVI LIST')]))).toBeNull();
  });

  it('الفارغ والأكبر من الحدّ وغير المقبول بأسبابها', () => {
    expect(checkEvidenceFile(undefined)).toEqual({ issue: 'EMPTY' });
    expect(checkEvidenceFile(Buffer.alloc(0))).toEqual({ issue: 'EMPTY' });
    expect(checkEvidenceFile(Buffer.concat([PDF, Buffer.alloc(GUIDANCE_EVIDENCE_FILE_MAX_BYTES)]))).toEqual({ issue: 'TOO_LARGE' });
    expect(checkEvidenceFile(Buffer.from('plain text'))).toEqual({ issue: 'BAD_TYPE' });
    expect(checkEvidenceFile(PDF)).toEqual({ contentType: 'application/pdf' });
  });
});

describe('اسم الملف', () => {
  it('بامتداد نوعه الحقيقي لا امتداد ادّعاه الاسم', () => {
    expect(safeEvidenceName('report.pdf.exe', 'application/pdf')).toBe('report pdf.pdf');
    expect(safeEvidenceName('diagram.html', 'image/png')).toBe('diagram.png');
    expect(safeEvidenceName('تقرير المعمارية.pdf', 'application/pdf')).toBe('تقرير المعمارية.pdf');
  });

  it('بلا مسار ولا محارف تكسر الترويسة، وبطول محدود، وباسم بديل للفارغ', () => {
    expect(safeEvidenceName('..\\..\\etc\\passwd', 'application/pdf')).toBe('passwd.pdf');
    expect(safeEvidenceName('/tmp/a"b;c\r\n.png', 'image/png')).toBe('abc.png');
    expect(safeEvidenceName('.pdf', 'application/pdf')).toBe('evidence.pdf');
    expect(safeEvidenceName('', 'image/jpeg')).toBe('evidence.jpg');
    expect(safeEvidenceName(`${'x'.repeat(300)}.pdf`, 'application/pdf')).toHaveLength(104);
  });

  it('اسم عربي قرأه multer بترميز latin1 يعود عربياً', () => {
    const mangled = Buffer.from('تصميم القاعدة.pdf', 'utf8').toString('latin1');
    expect(safeEvidenceName(mangled, 'application/pdf')).toBe('تصميم القاعدة.pdf');
    // اسم latin1 حقيقي لا يُفسَد.
    expect(safeEvidenceName('résumé.pdf', 'application/pdf')).toBe('résumé.pdf');
  });

  it('ترويسة التنزيل: اسم ASCII احتياطي واسم UTF-8 مرمّز', () => {
    expect(contentDisposition('تصميم.pdf')).toBe(`attachment; filename="_____.pdf"; filename*=UTF-8''${encodeURIComponent('تصميم.pdf')}`);
    expect(contentDisposition('plan v2.pdf')).toBe(`attachment; filename="plan v2.pdf"; filename*=UTF-8''plan%20v2.pdf`);
  });
});

describe('من ينزّل الملف', () => {
  const file = { studentUserId: 's1', mentorUserId: 'm1' };
  it('صاحبه دائماً، وطالب آخر أبداً', () => {
    expect(canDownloadEvidence({ id: 's1', role: 'STUDENT' }, { ...file, attached: false })).toBe(true);
    expect(canDownloadEvidence({ id: 's1', role: 'STUDENT' }, { ...file, attached: true })).toBe(true);
    expect(canDownloadEvidence({ id: 's2', role: 'STUDENT' }, { ...file, attached: true })).toBe(false);
  });

  it('المرشد المعيَّن والأدمن بعد دخوله تسليماً فقط', () => {
    expect(canDownloadEvidence({ id: 'm1', role: 'MENTOR' }, { ...file, attached: false })).toBe(false);
    expect(canDownloadEvidence({ id: 'm1', role: 'MENTOR' }, { ...file, attached: true })).toBe(true);
    expect(canDownloadEvidence({ id: 'm2', role: 'MENTOR' }, { ...file, attached: true })).toBe(false);
    expect(canDownloadEvidence({ id: 'm1', role: 'MENTOR' }, { studentUserId: 's1', mentorUserId: null, attached: true })).toBe(false);
    expect(canDownloadEvidence({ id: 'a1', role: 'ADMIN' }, { ...file, attached: true })).toBe(true);
    expect(canDownloadEvidence({ id: 'a1', role: 'ADMIN' }, { ...file, attached: false })).toBe(false);
  });
});

describe('دليل التسليم: رابط أو ملف أو نتيجة لاب مراجَعة', () => {
  const FILE = '11111111-1111-4111-8111-111111111111';
  const issues = (item: unknown) => {
    const parsed = guidanceEvidenceItemSchema.safeParse(item);
    return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
  };

  it('واحد منهما لا كلاهما ولا لا شيء', () => {
    expect(issues({ type: 'ARCHITECTURE_DOC', fileId: FILE })).toEqual([]);
    expect(issues({ type: 'ARCHITECTURE_DOC', url: 'https://docs.example.com/a' })).toEqual([]);
    expect(issues({ type: 'ARCHITECTURE_DOC' })).toEqual(['اختر دليلاً واحداً: رابط أو ملف أو نتيجة لاب مراجَعة']);
    expect(issues({ type: 'ARCHITECTURE_DOC', fileId: FILE, url: 'https://docs.example.com/a' })).toEqual(['اختر دليلاً واحداً: رابط أو ملف أو نتيجة لاب مراجَعة']);
    expect(issues({ type: 'FILE', fileId: 'not-a-uuid' }).length).toBeGreaterThan(0);
  });

  it('نتيجة اللاب بديل مستقل لنوعها فقط ولا تُجمع مع رابط أو ملف', () => {
    expect(issues({ type: 'LAB_RESULT', guidanceLabAttemptId: FILE })).toEqual([]);
    expect(issues({ type: 'LAB_RESULT', guidanceLabAttemptId: FILE, fileId: FILE })).toEqual(['اختر دليلاً واحداً: رابط أو ملف أو نتيجة لاب مراجَعة']);
    expect(issues({ type: 'LAB_RESULT', guidanceLabAttemptId: FILE, url: 'https://docs.example.com/a' })).toEqual(['اختر دليلاً واحداً: رابط أو ملف أو نتيجة لاب مراجَعة']);
    expect(issues({ type: 'FILE', guidanceLabAttemptId: FILE })).toEqual(['نتيجة اللاب الداخلية لنوع «نتيجة لاب» فقط']);
  });

  it('الكود يثبته commit والعرض الحي رابط — لا ملف', () => {
    expect(issues({ type: 'DEMO_LINK', fileId: FILE })).toEqual(['هذا النوع يُثبَت برابط لا بملف']);
    expect(issues({ type: 'GIT_COMMIT', fileId: FILE })).toEqual(expect.arrayContaining(['هذا النوع يُثبَت برابط لا بملف']));
    expect(issues({ type: 'GIT_COMMIT', url: 'https://github.com/a/b', commitSha: 'a1b2c3d4' })).toEqual([]);
  });
});
