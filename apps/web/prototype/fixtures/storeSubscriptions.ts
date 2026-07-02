/** باقات متجر الاشتراكات المعتمدة في الباكند. */

export type BillingPeriod = 'monthly' | 'yearly'

export type SubscriptionTierId = 'etra'

export type SubscriptionFeatures = {
  videoLibrary: boolean
  codeEditor: boolean
  liveSessions: boolean
  mentoringSessions: number
  discord: boolean
}

export type SubscriptionTier = {
  id: SubscriptionTierId
  name: string
  description: string
  badge?: string
  monthlySar: number
  yearlySar: number
  /** مجالات/مسارات مشمولة (عرض في البطاقة) */
  domainsIncluded: string[]
  features: SubscriptionFeatures
}

export const SUBSCRIPTION_TIERS: SubscriptionTier[] = [
  {
    id: 'etra',
    name: 'عضوية إترا',
    description: 'اشتراك واحد مرتبط مباشرة ببوابة الدفع في الباكند.',
    badge: 'متاح الآن',
    monthlySar: 49,
    yearlySar: 499,
    domainsIncluded: ['الوصول للمحتوى المنشور', 'إدارة الاشتراك من حسابك'],
    features: {
      videoLibrary: true,
      codeEditor: true,
      liveSessions: true,
      mentoringSessions: 0,
      discord: true,
    },
  },
]

export type ComparisonRow = {
  label: string
  value: string
}

export const SUBSCRIPTION_COMPARISON: ComparisonRow[] = [
  { label: 'الوصول للفيديوهات المسجّلة', value: 'حسب المحتوى المنشور في المنصة' },
  { label: 'محرر الأكواد داخل المنصة', value: 'مشمول عند توفر الدروس العملية' },
  { label: 'الجلسات المباشرة', value: 'تظهر عند إضافتها من لوحة المرشد' },
  { label: 'جلسات الإرشاد الفردية', value: 'تدار من لوحة الجلسات عند تفعيلها' },
  { label: 'مجتمع ديسكورد إترا', value: 'مشمول عند تفعيل المجتمع' },
]
