/**
 * تعريفات أنواع للمكتبتين اللتين تُشكّلان العربية في شهادة PDF.
 * كلتاهما بلا `.d.ts` رسمي، ونصرّح هنا بالسطح الذي نستعمله فقط.
 */

declare module 'arabic-persian-reshaper' {
  /** يستبدل الحروف بأشكالها السياقية من كتلة Arabic Presentation Forms. */
  export const ArabicShaper: {
    convertArabic(text: string): string;
  };
}

declare module 'bidi-js' {
  interface EmbeddingLevels {
    levels: Uint8Array;
    paragraphs: Array<{ start: number; end: number; level: number }>;
  }

  interface Bidi {
    getEmbeddingLevels(text: string, direction?: 'ltr' | 'rtl'): EmbeddingLevels;
    /** مقاطع [بداية، نهاية] يجب عكسها للحصول على الترتيب البصري. */
    getReorderSegments(
      text: string,
      embeddingLevels: EmbeddingLevels,
      start?: number,
      end?: number,
    ): Array<[number, number]>;
  }

  export default function bidiFactory(): Bidi;
}
