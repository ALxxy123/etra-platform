/**
 * Arabic subtitle cues (global frames @ 60 fps). Phrase boundaries come from the processed VO
 * (silence detection) + each line's startFrame in timeline.json; refined with ElevenLabs Scribe
 * word timestamps where a phrase has no pause (see docs/QA_REPORT.md).
 * Used for: burned-in subtitle render + scripts/write_srt.py (SRT deliverable).
 * Spelling follows the on-screen brand: "SQL" (spoken «إس كيو إل»), «إترا».
 */
export type Cue = { from: number; to: number; text: string };

export const mainCues: Cue[] = [
  { from: 21, to: 140, text: 'في مشاريع البيانات الحقيقية،' },
  { from: 149, to: 256, text: 'مو دايم يجيك ملف جاهز…' },
  { from: 264, to: 414, text: 'أحيانًا تبدأ من جداول متفرقة.' },
  { from: 421, to: 512, text: 'تبدأ مع SQL،' },
  { from: 523, to: 664, text: 'تفهم العلاقات، وتربط الجداول' },
  { from: 666, to: 795, text: 'وتستخرج البيانات اللي تحتاجها.' },
  { from: 804, to: 928, text: 'بعدها تنظّف البيانات،' },
  { from: 934, to: 1052, text: 'تحلّلها، وتجهّز الخصائص' },
  { from: 1054, to: 1160, text: 'اللي يحتاجها نموذجك.' },
  { from: 1167, to: 1302, text: 'ثم تبني نموذج تعلّم آلي،' },
  { from: 1306, to: 1500, text: 'تقيّم أداءه، وتفهم وش تعني نتائجه.' },
  { from: 1512, to: 1677, text: 'وكل هالخطوات تطبّقها في مشروع واحد،' },
  { from: 1680, to: 1840, text: 'يحاكي طريقة العمل على البيانات.' },
  { from: 1849, to: 1966, text: 'المعسكر للمستوى المتوسط:' },
  { from: 1982, to: 2144, text: 'خمسة أيام، عشر ساعات مباشرة،' },
  { from: 2154, to: 2296, text: 'ومشروع تطبّقه خطوة بخطوة.' },
  { from: 2305, to: 2454, text: 'من عشرين إلى أربعة وعشرين ديسمبر،' },
  { from: 2458, to: 2588, text: 'ابدأ مشروعك الجاي مع إترا.' },
  { from: 2595, to: 2660, text: 'سجّل الحين.' },
];

/** 15 s cutdown (vo_cut15.wav placed at frame CUT_VO_START). */
export const CUT_VO_START = 12;
const c = (s: number) => Math.round(CUT_VO_START + s * 60);
export const cutCues: Cue[] = [
  { from: c(0.05), to: c(1.95), text: 'من جداول متفرقة…' },
  { from: c(2.1), to: c(3.95), text: 'إلى نموذج يتنبأ.' },
  { from: c(4.1), to: c(6.5), text: 'معسكر SQL التطبيقي مع إترا،' },
  { from: c(6.6), to: c(9.1), text: 'من عشرين إلى أربعة وعشرين ديسمبر.' },
  { from: c(9.22), to: c(10.3), text: 'سجّل الحين.' },
];
