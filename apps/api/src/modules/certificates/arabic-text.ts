import bidiFactory from 'bidi-js';
import { ArabicShaper } from 'arabic-persian-reshaper';

const bidi = bidiFactory();

/**
 * يحوّل نصاً عربياً منطقياً إلى سلسلة **جاهزة للرسم حرفاً بحرف** في PDF.
 *
 * لماذا هذا موجود أصلاً: مكتبات PDF في Node ترسم المحارف كما تجدها، بلا محرك
 * تشكيل (shaping) ولا خوارزمية اتجاه. فالعربية تخرج منها مفكّكة الحروف
 * ومعكوسة الترتيب. الخطوتان هنا تعوّضان ذلك:
 *
 * ١. **التشكيل** — يستبدل كل حرف بشكله السياقي (أوّلي/وسطي/نهائي/منفصل) من
 *    كتلة Arabic Presentation Forms. خطّ إترا يحوي هذه الأشكال (تُحقّق منه).
 * ٢. **الاتجاه** — خوارزمية BiDi ترتّب المقاطع بصرياً، فتبقى الأرقام
 *    والكلمات اللاتينية بترتيبها الصحيح داخل جملة عربية.
 */
export function shapeArabic(text: string): string {
  if (!text) return '';

  const shaped = ArabicShaper.convertArabic(text) as string;

  // BiDi يعطي مقاطع يجب عكسها (الأجزاء ذات الاتجاه من اليمين لليسار).
  const embedding = bidi.getEmbeddingLevels(shaped, 'rtl');
  const flips = bidi.getReorderSegments(
    shaped,
    embedding,
    0,
    shaped.length - 1,
  );

  const chars = [...shaped];
  for (const [start, end] of flips) {
    const slice = chars.slice(start, end + 1).reverse();
    for (let i = 0; i < slice.length; i += 1) {
      chars[start + i] = slice[i] as string;
    }
  }
  return chars.join('');
}

/**
 * الأرقام العربية-الهندية (٠١٢…) لا وجود لها في كل الخطوط، والشهادة وثيقة
 * رسمية يقرؤها صاحب عمل أو جهة تحقّق — فالأرقام اللاتينية أضمن.
 */
export function toLatinDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    const base = code >= 0x06f0 ? 0x06f0 : 0x0660;
    return String(code - base);
  });
}
