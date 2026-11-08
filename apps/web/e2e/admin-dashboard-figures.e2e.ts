import { expect, test } from '@playwright/test'
import { mockApi, signIn } from './fixtures'

/*
 * أرقام لوحة الأدمن الرئيسية (1.62.1).
 *
 *   • المبالغ تُعرض بالأرقام العربية المنسّقة حتى لو وصلت نصّاً (`Decimal`
 *     من Prisma) — كما كان الخادم قبل 1.62.1 يرسلها.
 *   • كل بطاقة تُسمّي نطاقها: عدد العمليات بنطاق إيراد السنة المجاور له،
 *     و«المعلّقة» منذ البداية مقسومة إلى «قيد الدفع» و«لم تكتمل».
 *   • مجموع أدوار الرسم يشمل المالية.
 */

const SHOTS = process.env.ETRA_SHOTS_DIR

function dashboardRoutes(summaryAmountsAsStrings: boolean) {
  const amount = (value: number) => (summaryAmountsAsStrings ? value.toFixed(2) : value)
  return ({ path }: { path: string }) => {
    if (path === '/payments/admin/summary') {
      return {
        todayRevenue: amount(68.79),
        monthRevenue: amount(368.78),
        yearRevenue: amount(2996.28),
        totalRevenue: amount(2996.28),
        paidCount: 39,
        todayPaidCount: 1,
        monthPaidCount: 5,
        yearPaidCount: 39,
        pendingCount: 63,
        pendingInProgressCount: 2,
        pendingAbandonedCount: 61,
        failedCount: 4,
      }
    }
    if (path === '/users/admin/summary') {
      return {
        totalUsers: 1035,
        activeUsers: 1035,
        pendingUsers: 0,
        suspendedUsers: 0,
        byRole: { students: 1020, mentors: 10, ambassadors: 2, admins: 2, finance: 1 },
      }
    }
    if (path === '/reports/admin/revenue') {
      return [
        { bucket: '2026-11-06T00:00:00.000Z', revenue: 0, orders: 0 },
        { bucket: '2026-11-07T00:00:00.000Z', revenue: 300, orders: 2 },
        { bucket: '2026-11-08T00:00:00.000Z', revenue: 68.79, orders: 1 },
      ]
    }
    if (path === '/reports/admin/top-courses') return []
    return undefined
  }
}

for (const asStrings of [true, false]) {
  test(`أرقام اللوحة منسّقة ومسمّاة النطاق (المبالغ ${asStrings ? 'نصوص' : 'أرقام'})`, async ({ page, context }, testInfo) => {
    await signIn(context, 'ADMIN')
    await mockApi(context, dashboardRoutes(asStrings))

    await page.goto('/admin')

    await expect(page.getByText('إيرادات هذه السنة')).toBeVisible()
    // فاصل الآلاف والأرقام العربية — لا «2996.28».
    await expect(page.getByText('٢٬٩٩٦٫٢٨').first()).toBeVisible()
    await expect(page.getByText('2996.28')).toHaveCount(0)

    await expect(page.getByText('عمليات مدفوعة هذه السنة')).toBeVisible()
    await expect(page.getByText('٦٣ معلّقة منذ البداية')).toBeVisible()
    await expect(page.getByText('٦١ دفعة لم تكتمل')).toBeVisible()

    if (SHOTS && asStrings) {
      // الرسوم تتحرّك عند الظهور؛ لقطةٌ فورية تُظهر الدائرة فارغة.
      await page.waitForTimeout(2000)
      await page.screenshot({ path: `${SHOTS}/admin-home-${testInfo.project.name}.png`, fullPage: true })
    }
  })
}
