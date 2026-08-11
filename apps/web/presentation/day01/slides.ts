import { formatSlideNumber } from '../core/navigation'

export type SlideManifestEntry = {
  number: number
  key: string
  title: string
  chromeLabel: string
}

const titles = [
  'اليوم الأول',
  'هدف اليوم',
  'وش بنبني أصلًا؟',
  'الفكرة لا تساوي المنتج',
  'المشروع التطبيقي',
  'ما المشكلة التي نحلها؟',
  'دورك الآن',
  'من هو المستخدم؟',
  'ليش المستخدم يختارك؟',
  'MVP',
  'ما هو الـMVP؟',
  'نختصر النطاق، لا القيمة',
  'ما الذي يدخل النسخة الأولى؟',
  'قاعدة ETRA للـMVP',
  'الذكاء الاصطناعي مستشار',
  'كيف نعطي AI مهمة واضحة؟',
  'PRD',
  'بنية وثيقة المنتج',
  'User Flow',
  'خريطة الصفحات',
  'بيانات المنتج الأساسية',
  'متى نقول إن الـFeature خلصت؟',
  'نحوّل الخطة إلى مهام',
  'تقدر تشرح منتجك في 30 ثانية؟',
  'وش خرجنا فيه اليوم؟',
  'هل خطتك جاهزة للبناء؟',
  'قبل اليوم الثاني',
  'اليوم عرّفنا المنتج',
] as const

export const slideManifest: SlideManifestEntry[] = titles.map((title, index) => {
  const number = index + 1

  return {
    number,
    key: `day01-slide-${formatSlideNumber(number)}`,
    title,
    chromeLabel: formatSlideNumber(number),
  }
})
