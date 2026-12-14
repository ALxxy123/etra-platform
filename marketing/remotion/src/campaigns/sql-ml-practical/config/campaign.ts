/**
 * ETRA — FROM QUERY TO PREDICTION
 * Central campaign configuration: facts, copy, brand tokens, timing and audio.
 *
 * Facts verified on 2026-12-14 against the live public API used by
 *   https://etra.sa/bootcamps/sql-from-database-to-machine-learning
 *   (GET https://etra.sa/api/courses/bootcamps/sql-from-database-to-machine-learning)
 *   startsAt 2026-12-20T17:00Z (20:00 Riyadh) · endsAt 2026-12-24T19:00Z · price 95 · compareAtPrice 150
 *   level INTERMEDIATE · deliveryMode LIVE · durationMinutes 600 · enrollmentOpen true
 * Change any fact HERE only — every scene and every format reads from this file.
 */
import timeline from './timeline.json';
import pipeline from '../../../../data/pipeline.json';

export const COMPOSITION_ID = 'ETRA-SQL-ML-PracticalJourney';

export const facts = {
  brand: 'إترا',
  brandLatin: 'ETRA',
  officialTitle: 'معسكر إترا | SQL التطبيقي: من قواعد البيانات إلى نماذج التعلم الآلي',
  url: 'etra.sa',
  pageUrl: 'https://etra.sa/bootcamps/sql-from-database-to-machine-learning',
  startDate: '2026-12-20',
  endDate: '2026-12-24',
  days: 5,
  totalHours: 10,
  hoursPerDay: 2,
  delivery: 'مباشر عن بُعد',
  level: 'المستوى المتوسط',
  priceSar: 95,
  compareAtSar: 150,
  // Only show «احجز مقعدك الآن» while enrollment is open (API: enrollmentOpen=true on 2026-12-14).
  enrollmentOpen: true,
} as const;

/** Official daily plan, from the bootcamp description (خطة المعسكر). */
export const dailyPlan = [
  { day: 1, date: 20, weekday: 'الأحد', label: 'قواعد البيانات والعلاقات', tag: 'Database' },
  { day: 2, date: 21, weekday: 'الاثنين', label: 'JOIN والتجميع', tag: 'SQL' },
  { day: 3, date: 22, weekday: 'الثلاثاء', label: 'بناء الـ Dataset وتنظيفها', tag: 'Dataset' },
  { day: 4, date: 23, weekday: 'الأربعاء', label: 'Feature Engineering', tag: 'Features' },
  { day: 5, date: 24, weekday: 'الخميس', label: 'بناء النموذج وتقييمه', tag: 'Model' },
] as const;

export const copy = {
  s1: { line1: 'في بيئة العمل...', line2a: 'البيانات مو دايم', line2b: 'تجيك جاهزة.' },
  phases: [
    { n: '01', title: 'SQL وربط الجداول', sub: 'JOIN • Aggregation • Relationships' },
    { n: '02', title: 'بناء الـ Dataset', sub: 'Data Cleaning • Feature Engineering' },
    { n: '03', title: 'بناء نموذج تعلّم آلي', sub: 'Model Training • Evaluation' },
    { n: '04', title: 'مشروع تطبيقي متكامل', sub: 'من قاعدة البيانات إلى النموذج النهائي.' },
  ],
  s3: {
    audience: 'للمهتمين بالبيانات وتعلّم الآلة',
    level: 'المستوى المتوسط',
    days: 'أيام',
    hours: 'ساعات تدريبية مباشرة',
    perDay: 'ساعتان يوميًا',
    project: 'مشروع متدرج على مدار المعسكر',
  },
  s4: {
    kicker: 'معسكر إترا',
    title: 'من قاعدة البيانات إلى نموذج تعلم آلي',
    subtitle: 'SQL بشكل عملي',
    dates: '20 – 24 ديسمبر',
    price: '95',
    currency: 'ريال',
    was: 'بدلًا من 150 ريال',
    cta: 'احجز مقعدك الآن',
    url: 'etra.sa',
  },
  disclaimer: 'بيانات اصطناعية · نتائج توضيحية',
  tagline: { a: 'من جداول متفرقة...', b: 'إلى نموذج يتنبأ.' },
} as const;

/** Brand tokens — copied from apps/web/styles/tokens.css and docs/DESIGN.md (no new colors). */
export const brand = {
  primary: '#5234B7',
  primaryHover: '#4228A0',
  secondary: '#9E59CD',
  gradient: 'linear-gradient(135deg, #5234B7 0%, #9E59CD 100%)',
  ink: '#17141F',
  dark: '#0C0914',
  paper: '#FFFFFF',
  surface: '#F8F7FB',
  soft: '#F1EEF8',
  tagPurple: '#EDE9FE',
  sectionAlt: '#F8F5FF',
  textSecondary: '#374151',
  muted: '#6B7280',
  border: '#E5E7EB',
  borderStrong: '#D1D5DB',
  success: '#16A34A',
  tagGreen: '#DCFCE7',
  warning: '#D97706',
  tagAmber: '#FEF3C7',
  radiusButton: 10,
  radiusCard: 16,
  radiusCardLg: 20,
} as const;

export const fonts = {
  arabic: 'Thmanyah Sans',
  mono: 'JetBrains Mono',
} as const;

export { timeline, pipeline };
export type Pipeline = typeof pipeline;
