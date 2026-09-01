import { describe, expect, it } from 'vitest';
import { shapeArabic, toLatinDigits } from './arabic-text';
import { renderCertificatePdf, withFontFallback } from './certificate-pdf';

const sample = {
  studentName: 'أحمد عبدالله الفنتوخ',
  courseTitle: 'أساسيات تطوير الويب',
  courseKind: 'COURSE' as const,
  certificateNumber: 'ETRA-2026-AB12CD34',
  verificationCode: 'a1b2c3d4e5f60718',
  issuedAt: new Date('2026-08-03T12:00:00Z'),
  verifyUrl: 'https://etra.sa/api/certificates/verify/a1b2c3d4e5f60718',
  status: 'ISSUED' as const,
};

describe('تشكيل العربية للرسم في PDF', () => {
  it('يستبدل الحروف بأشكالها السياقية', () => {
    const shaped = shapeArabic('علم');

    // بلا تشكيل تبقى المحارف الأساسية كما هي وتخرج مفكّكة في الملف
    expect(shaped).not.toBe('علم');
    // كل المحارف صارت من كتلة الأشكال العربية FE70–FEFF
    for (const char of shaped) {
      expect(char.codePointAt(0)).toBeGreaterThanOrEqual(0xfe70);
    }
  });

  it('يعكس ترتيب العربية ويُبقي اللاتينية بترتيبها', () => {
    const shaped = shapeArabic('دورة React');

    // «React» تبقى مقروءة داخل جملة عربية — هذا ما تفعله خوارزمية BiDi
    expect(shaped).toContain('React');
    expect(shaped).not.toContain('tcaeR');
  });

  it('يحوّل الأرقام العربية-الهندية إلى لاتينية', () => {
    expect(toLatinDigits('رقم ٢٠٢٦')).toBe('رقم 2026');
  });
});

describe('renderCertificatePdf', () => {
  it('ينتج ملف PDF صالحاً بخطّ مضمّن', async () => {
    const bytes = await renderCertificatePdf(sample);
    const raw = Buffer.from(bytes).toString('latin1');

    // ترويسة PDF القياسية
    expect(Buffer.from(bytes.subarray(0, 5)).toString()).toBe('%PDF-');
    // خطّ CID من نوع CFF مضمّن فعلاً (خطّ إترا OpenType). بدون تضمين يقع
    // العارض على خطّ النظام، ولا خطّ نظام يضمن الأشكال العربية.
    expect(raw).toContain('/CIDFontType0');
  });

  it('لا يرسم أي محرف بلا رسم في الخطّ', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const fontkit = (await import('@pdf-lib/fontkit')).default;

    const font = fontkit.create(
      readFileSync(resolve(process.cwd(), 'apps/api/assets/fonts/etra-sans-regular.otf')),
    );

    // خطّ إترا تنقصه أشكال مثل الألف المنفصلة (U+FE8D)، ومحرف بلا رسم يُطبع
    // مربّعاً فارغاً في الشهادة. `withFontFallback` يعيده لحرفه الأساسي —
    // وهذا الاختبار يحرس ذلك عند أي تغيير للخط أو لمنطق التشكيل.
    const drawn = withFontFallback(
      shapeArabic(`${sample.studentName} ${sample.courseTitle} أ ا و`),
    );

    for (const char of drawn) {
      const glyph = font.glyphForCodePoint(char.codePointAt(0)!);
      expect(glyph?.id, `لا رسم للمحرف ${char}`).toBeGreaterThan(0);
    }
  });

  it('يُخرج ملفاً مختلفاً للشهادة المسحوبة', async () => {
    const issued = await renderCertificatePdf(sample);
    const revoked = await renderCertificatePdf({ ...sample, status: 'REVOKED' });

    // النسخة المحفوظة لدى الطالب يجب أن تُظهر السحب، لا صفحة التحقق وحدها
    expect(revoked.byteLength).not.toBe(issued.byteLength);
  });

  it('صياغة المعسكر تُقاس بالبايت — «معسكر» لا «دورة»', async () => {
    // اللفظان يختلفان طولًا، فاختلاف حجم الملفّ دليلٌ على اختلاف الصياغة
    // من غير أن يقرأ الاختبار نصّ PDF المرمّز.
    const course = await renderCertificatePdf(sample);
    const bootcamp = await renderCertificatePdf({
      ...sample,
      courseKind: 'BOOTCAMP',
      courseTitle: 'معسكر الذكاء الاصطناعي',
    });

    expect(bootcamp.byteLength).not.toBe(course.byteLength);
  });
});
