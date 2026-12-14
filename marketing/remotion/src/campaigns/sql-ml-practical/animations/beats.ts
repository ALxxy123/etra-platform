/**
 * Choreography beats (global frames @ 60 fps) for the main 45 s film.
 * Every beat is placed on a phrase of the generated voiceover: the phrase boundaries were
 * measured on the processed WAVs (ffmpeg silencedetect) and added to each line's startFrame
 * in config/timeline.json. Change a VO line → update its startFrame there and these beats.
 *
 *  vo01 @21   «في مشاريع البيانات الحقيقية،» 21–135 · «مو دايم يجيك ملف جاهز…» 149–249 · «أحيانًا تبدأ من جداول متفرقة.» 264–412
 *  vo02 @421  «تبدأ مع SQL،» 421–504 · «تفهم العلاقات، وتربط الجداول» ~523–655 · «وتستخرج البيانات اللي تحتاجها.» ~661–787
 *  vo03 @804  «بعدها» · «تنظّف البيانات،» 853–923 · «تحلّلها،» ~934–978 · «وتجهّز الخصائص اللي يحتاجها نموذجك.» ~984–1139
 *  vo04 @1167 «ثم تبني نموذج تعلّم آلي،» 1167–1297 · «تقيّم أداءه،» 1306–1368 · «وتفهم وش تعني نتائجه.» 1379–1495
 *  vo05 @1512 «وكل هالخطوات تطبّقها في مشروع واحد،» 1512–1673 · «يحاكي طريقة العمل على البيانات.» 1680–1831
 *  vo06 @1849 «المعسكر للمستوى المتوسط:» 1849–1956 · «خمسة أيام،» 1982–2039 · «عشر ساعات مباشرة،» 2051–2136 · «ومشروع تطبّقه خطوة بخطوة.» 2154–2287
 *  vo07 @2305 «من عشرين إلى أربعة وعشرين ديسمبر،» 2305–2450 · «ابدأ مشروعك الجاي مع إترا.» 2458–2580 · «سجّل الحين.» 2595–2643
 */
export const B = {
  // Scene 01 — the real world of data
  cardIn: 4,
  readyChip: 150,
  readyDoubt: 214,
  split: 262,
  // Phase 01 — Query & Connect
  p1: 414,
  arrange: 418,
  editorIn: 432,
  typeStart: 452,
  typeStep: 13,
  relation: 528,
  joinFocus: 592,
  groupFocus: 632,
  run: 664,
  collapse: 676,
  resultIn: 690,
  resultRowStep: 16,
  // Phase 02 — Build the dataset
  p2: 795,
  toDataset: 798,
  nullFlag: 852,
  nullFix: 892,
  chartIn: 932,
  featAvg: 986,
  featDays: 1024,
  featTarget: 1066,
  // Phase 03 — Build & evaluate the model
  p3: 1164,
  splitBar: 1170,
  trainIn: 1206,
  trainDur: 92,
  evalIn: 1306,
  coefIn: 1380,
  // Phase 04 — One complete project
  p4: 1503,
  toPipeline: 1506,
  connectors: 1552,
  predIn: 1680,
  stageOut: 1838,
  // Scene 03 — schedule
  s3: 1845,
  s3Chips: 1858,
  s3Days: 1980,
  s3Hours: 2050,
  s3Calendar: 2140,
  s3Out: 2262,
  // Scene 04 — end card (complete by ~2384 = 39.7 s → ≥5 s hold to 2700)
  s4: 2280,
  s4Step: 10,
  ctaPulse: 2595,
  signature: 2652,
} as const;
