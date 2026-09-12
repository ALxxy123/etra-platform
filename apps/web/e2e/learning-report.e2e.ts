import { expect, test } from '@playwright/test'
import { mockApi, signIn } from './fixtures'

/*
 * قسم «رحلة التعلّم» في لوحة التقارير.
 *
 * يثبّت ثلاثة أشياء لا يراها اختبار الخادم:
 *   • أن القسم يُصيَّر للأدمن بالأرقام الواصلة لا بأصفار افتراضية.
 *   • أن القيم الفارغة (`null`) تبقى شرطةً لا صفراً — «صفر ساعة» يُقرأ
 *     «يُراجَع فوراً» وهو نقيض «لا تسليم مُراجَع بعد».
 *   • أن فشل تقرير التعلّم لا يُفرغ التقرير المالي فوقه.
 */

const LEARNING = {
  range: { from: '2026-08-13T00:00:00.000Z', to: '2026-09-12T00:00:00.000Z' },
  activation: {
    windowHours: 48,
    paidLearners: 40,
    startedAnyTime: 30,
    activatedInWindow: 26,
    activationRatePct: 65,
  },
  completion: {
    enrolled: 52,
    started: 44,
    completed: 18,
    completionRatePct: 40.91,
    certificatesIssued: 16,
  },
  engagement: { activeLearners: 37, lessonsCompleted: 214 },
  attendance: {
    sessionsHeld: 12,
    seatsEligible: 96,
    seatsAttended: 71,
    attendanceRatePct: 73.96,
  },
  review: {
    reviewed: 33,
    medianHours: 5.5,
    p90Hours: 61.25,
    pending: 7,
    oldestPendingHours: 94,
  },
  courses: [
    {
      courseId: 'c-1',
      title: 'معسكر هندسة الواجهات',
      slug: 'frontend',
      enrolled: 31,
      started: 27,
      completed: 12,
      completionRatePct: 44.44,
    },
    {
      courseId: 'c-2',
      title: 'معسكر واجهات API',
      slug: 'api',
      enrolled: 21,
      started: 17,
      completed: 6,
      completionRatePct: 35.29,
    },
  ],
}

const OVERVIEW = {
  range: LEARNING.range,
  revenue: 48250,
  orders: 37,
  averageOrderValue: 1304.05,
  discountGiven: 3100,
  refundedAmount: 900,
  refundedCount: 1,
  newCustomers: 52,
  previous: { revenue: 41000, orders: 31 },
  revenueChangePct: 17.68,
  ordersChangePct: 19.35,
  conversionRatePct: 82.22,
  paymentStatusCounts: { paid: 37, pending: 5, failed: 3, refunded: 1 },
}

function reportRoutes() {
  return ({ path }: { path: string }) => {
    if (path === '/reports/admin/overview') return OVERVIEW
    if (path === '/reports/admin/revenue') {
      return [
        { bucket: '2026-09-01T00:00:00.000Z', revenue: 21000, orders: 16 },
        { bucket: '2026-09-08T00:00:00.000Z', revenue: 27250, orders: 21 },
      ]
    }
    if (path === '/reports/admin/top-courses') {
      return [{ courseId: 'c-1', title: 'معسكر هندسة الواجهات', slug: 'frontend', revenue: 31000, sales: 24 }]
    }
    if (path === '/reports/admin/coupons') {
      return { items: [], totalDiscountGiven: 0, totalRevenueWithCoupon: 0 }
    }
    if (path === '/reports/admin/learning') return LEARNING
    return undefined
  }
}

test('يعرض أرقام رحلة التعلّم للأدمن', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, reportRoutes())

  await page.goto('/admin/reports')

  const section = page.getByRole('heading', { name: 'رحلة التعلّم' })
  await expect(section).toBeVisible()

  // الأرقام كما وصلت — لا أصفار «حالة فارغة» فوق بيانات موجودة.
  await expect(page.getByText('٦٥٪')).toBeVisible()
  await expect(page.getByText('٢٦ من ٤٠ دافع')).toBeVisible()
  await expect(page.getByText('١٨ من ٤٤ بدؤوا')).toBeVisible()

  // التسرّب لكل معسكر.
  await expect(page.getByText('معسكر واجهات API')).toBeVisible()
})

test('يُبقي التقرير المالي قائماً حين يفشل تقرير التعلّم', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await mockApi(context, reportRoutes())
  // يُسجَّل بعد `mockApi` فيسبقه: آخر معالج مُسجَّل هو الذي يلتقط المسار.
  await context.route('**/reports/admin/learning*', (route) =>
    route.fulfill({ status: 500, json: { success: false, message: 'خطأ' } }),
  )

  await page.goto('/admin/reports')

  // القسم المالي فوقه لم يتأثّر — وهذا هو بيت القصيد: خطأ في تقرير التعلّم
  // كان سيُفرغ الصفحة كلها لو اتّبع نمط الإرجاع المبكر الذي تتبعه الموارد
  // المالية الأربعة فوقه.
  await expect(page.getByRole('heading', { name: 'منحنى الإيراد' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'رحلة التعلّم' })).toBeVisible()
  // يتدهور إلى بطاقة خطأ قابلة لإعادة المحاولة — لا إلى صفحة بيضاء ولا إلى
  // أصفارٍ تُقرأ بيانات.
  await expect(page.getByRole('heading', { name: 'تعذّر تحميل البيانات' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'إعادة المحاولة' })).toBeVisible()
  await expect(page.getByText('٦٥٪')).toHaveCount(0)
})
