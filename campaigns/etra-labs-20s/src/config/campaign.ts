/**
 * Campaign copy + offer data. Every number here was verified against the live platform on 2026-12-05
 * (see docs/01-verification.md). Change a value here and re-render — no component holds copy.
 */
export const campaign = {
  brand: 'ETRA | إترا',
  url: 'etra.sa',
  bootcamp: {
    titleLine1: 'معسكر إترا',
    titleLine2: 'لأساسيات شبكات المؤسسات',
    slug: 'enterprise-networking-fundamentals-bootcamp',
    days: 5,
    hours: 15,
  },
  price: {
    amount: '285.95', // GET /api/courses/bootcamps/:slug → course.price
    compareAt: '390', // course.compareAtPrice
  },
  offers: {
    // GET /api/student-verification/program → discountPct (verified university email)
    student: { label: 'خصم 20% للطلاب الجامعيين', note: 'بعد توثيق البريد الجامعي' },
    // GET /api/student-wallet/cashback/catalog → rateBps 500 for this bootcamp, credited to the wallet
    cashback: { label: 'كاش باك 5% في محفظتك', note: 'من المبلغ المدفوع' },
  },
  hook: { q1: 'حافظ {الشبكات؟}', q2: 'لكن تقدر {تطبّقها؟}' },
  hookTerms: ['TCP/IP', 'VLAN', 'OSPF', 'Subnetting', 'IPv4', 'Trunk', 'STP', 'ARP', 'ACL', 'Static Route', '802.1Q', 'DHCP'],
  lab: {
    title: 'مختبرات إترا {التفاعلية}',
    chip: 'Cisco IOL',
    line: 'مباشرة من {متصفحك.}',
    url: 'etra.sa/student/network-labs',
  },
  build: {
    days: '5 أيام',
    hours: '15 ساعة تدريبية',
    project: 'مشروع شبكة {مؤسسات} متكامل',
    eyebrow: 'Enterprise Three-Tier Architecture',
    layers: [
      { id: 'core', en: 'Core Layer', ar: 'النواة' },
      { id: 'dist', en: 'Distribution Layer', ar: 'التوزيع' },
      { id: 'access', en: 'Access Layer', ar: 'الوصول' },
    ],
  },
  cta: { button: 'سجّل الآن', urlLabel: 'etra.sa' },
} as const
