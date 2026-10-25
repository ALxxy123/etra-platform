import { mkdir } from 'node:fs/promises'
import { expect, test, type BrowserContext } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'
import { studentResponse } from './studentFixtures'

// These journeys exercise the exported UI and API contract with isolated fixtures;
// financial authorization and concurrency are verified by API/database tests.
const userId = '11111111-1111-4111-8111-111111111111'
const capabilities = {
  visible: true, creditsEnabled: true, spendEnabled: false,
  cashbackEnabled: false, refundToWalletEnabled: false,
  canReadAdmin: false, canCreateAdjustment: false, canApproveAdjustment: false,
}
const summary = {
  availableMinor: '125050', reservedMinor: '20000', pendingMinor: '5000',
  rewardRecoveryMinor: '0', totalEarnedMinor: '170050', totalSpentMinor: '20000',
  currency: 'SAR', status: 'ACTIVE', asOf: '2026-10-25T10:00:00Z', version: 3,
  featureCapabilities: capabilities,
}
const transaction = {
  id: '22222222-2222-4222-8222-222222222222', publicId: 'ETRA-WALLET-001',
  type: 'CREDIT', amountMinor: '5050', signedAmountMinor: '5050',
  reason: 'مكافأة إكمال المعسكر', sourceId: null, status: 'POSTED',
  createdAt: '2026-10-24T12:00:00Z', balanceAfterMinor: '125050',
}
const purchase = {
  ...transaction, id: '33333333-3333-4333-8333-333333333333', publicId: 'ETRA-WALLET-002',
  type: 'PURCHASE', amountMinor: '2000', signedAmountMinor: '-2000', reason: 'شراء معسكر: تحليل البيانات',
}

async function studentApi(context: BrowserContext, enabled = true) {
  return mockApi(context, ({ path, request }) => {
    if (path === '/student-wallet/capabilities') return { ...capabilities, visible: enabled }
    if (path === '/student-wallet/me') return summary
    if (path === '/student-wallet/me/transactions') {
      const query = new URL(request.url()).searchParams
      if (query.get('q') === 'غير موجود') return { items: [], nextCursor: null }
      if (query.get('cursor')) return {
        items: [{ ...transaction, id: 'older-row', publicId: 'ETRA-WALLET-000', reason: 'مكافأة سابقة' }], nextCursor: null,
      }
      return { items: [transaction, purchase], nextCursor: 'older-cursor' }
    }
    return studentResponse(path)
  })
}

test('student Premium wallet displays real contract data in RTL and hides all amounts', async ({ page, context }, testInfo) => {
  await signIn(context, 'STUDENT')
  const errors = collectPageErrors(page)
  await studentApi(context)
  await page.goto('/student/wallet')
  await expect(page.getByRole('heading', { level: 1, name: 'محفظتي' })).toBeVisible()
  const card = page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })
  await expect(card).toBeVisible()
  await expect(card.locator('bdi')).toHaveText('1,250.50')
  await expect(page.locator('.etra-student-wallet')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('button', { name: /مكافأة إكمال المعسكر/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'استخدم رصيدك في المعسكرات' })).toHaveCount(0)
  // Credits: green up arrow and +; debits: red down arrow and −, plus hidden text for screen readers.
  const credit = page.getByRole('button', { name: /مكافأة إكمال المعسكر/ })
  const debit = page.getByRole('button', { name: /شراء معسكر: تحليل البيانات/ })
  await expect(credit.locator('.etra-wallet-transaction__icon.is-credit svg.lucide-arrow-up')).toHaveCount(1)
  await expect(credit.locator('.etra-wallet-transaction__amount')).toContainText('+')
  await expect(credit).toContainText('إضافة')
  await expect(debit.locator('.etra-wallet-transaction__icon.is-debit svg.lucide-arrow-down')).toHaveCount(1)
  await expect(debit.locator('.etra-wallet-transaction__amount')).toContainText('−')
  await expect(debit).toContainText('خصم')
  await expectNoHorizontalOverflow(page)
  await page.evaluate(() => document.fonts.ready)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: `output/playwright/wallet-student-${testInfo.project.name}.png`, fullPage: true })

  await page.getByRole('button', { name: 'إخفاء الأرصدة' }).click()
  await expect(page.getByRole('button', { name: 'إظهار الأرصدة' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.etra-student-wallet .etra-wallet-money bdi')).toHaveCount(0)
  await expect(card.getByLabel('المبلغ مخفي')).toBeVisible()
  await page.getByRole('button', { name: /مكافأة إكمال المعسكر/ }).click()
  const dialog = page.getByRole('dialog', { name: 'تفاصيل العملية' })
  await expect(dialog.getByText('ETRA-WALLET-001', { exact: true })).toBeVisible()
  await expect(dialog.locator('.etra-wallet-money bdi')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'إظهار الأرصدة' }).click()
  await expect(card.locator('bdi')).toHaveText('1,250.50')
  expect(errors).toEqual([])
})

test('wallet filters send Riyadh date boundaries and pagination resets for a new search', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await studentApi(context)
  await page.goto('/student/wallet')
  await page.getByRole('button', { name: 'التالي', exact: true }).click()
  await expect(page.getByRole('button', { name: /مكافأة سابقة/ })).toBeVisible()
  await page.getByLabel('البحث', { exact: true }).fill('غير موجود')
  await page.getByRole('combobox', { name: 'النوع' }).selectOption('CREDIT')
  await page.getByLabel('من تاريخ').fill('2026-10-01')
  await page.getByLabel('إلى تاريخ').fill('2026-10-25')
  await page.getByRole('button', { name: 'تطبيق', exact: true }).click()
  await expect(page.getByText('لا عمليات تطابق البحث', { exact: true })).toBeVisible()
  const filtered = calls.filter(call => call.path === '/student-wallet/me/transactions').at(-1)!
  const query = new URL(filtered.request.url()).searchParams
  expect(query.get('q')).toBe('غير موجود')
  expect(query.get('type')).toBe('CREDIT')
  expect(query.get('from')).toBe('2026-09-30T21:00:00.000Z')
  expect(query.get('to')).toBe('2026-10-25T20:59:59.999Z')
  expect(query.has('cursor')).toBe(false)
  await expect(page.getByRole('button', { name: 'السابق', exact: true })).toHaveCount(0)
})

test('wallet summary error is retryable without displaying invented balances', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await studentApi(context)
  let failed = true
  await context.route('**/api/student-wallet/me', route => failed
    ? route.fulfill({ status: 503, json: { success: false, message: 'Wallet unavailable' } })
    : route.fulfill({ json: { success: true, data: summary } }))
  await page.goto('/student/wallet')
  await expect(page.getByRole('alert').filter({ hasText: 'تعذّر تحميل' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })).toHaveCount(0)
  failed = false
  await page.getByRole('button', { name: 'إعادة المحاولة' }).click()
  await expect(page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })).toBeVisible()
})

test('disabled wallet capability hides navigation and blocks direct data loading', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await studentApi(context, false)
  await page.goto('/student/wallet')
  await expect(page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'الصفحة غير موجودة', exact: true })).toBeVisible()
  await expect(page.locator('a[href="/student/wallet"]')).toHaveCount(0)
  expect(calls.some(call => call.path === '/student-wallet/me')).toBe(false)
  expect(calls.some(call => call.path === '/student-wallet/me/transactions')).toBe(false)
})

test('capability failure stays closed until a successful retry', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await studentApi(context)
  let failed = true
  await context.route('**/api/student-wallet/capabilities', route => failed
    ? route.fulfill({ status: 503, json: { success: false, message: 'Capabilities unavailable' } })
    : route.fulfill({ json: { success: true, data: capabilities } }))
  await page.goto('/student/wallet')
  const retry = page.getByRole('button', { name: 'إعادة المحاولة', exact: true })
  await expect(retry).toBeVisible()
  expect(calls.some(call => call.path === '/student-wallet/me')).toBe(false)
  await expect(page.locator('a[href="/student/wallet"]')).toHaveCount(0)
  failed = false
  await retry.click()
  await expect(page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })).toBeVisible()
})

test('admin without wallet read capability cannot load financial endpoints', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await studentApi(context)
  await page.goto('/admin/wallet')
  await expect(page.getByRole('heading', { name: 'الصفحة غير موجودة', exact: true })).toBeVisible()
  await expect(page.locator('a[href="/admin/wallet"]')).toHaveCount(0)
  expect(calls.some(call => call.path.startsWith('/student-wallet/admin/'))).toBe(false)
})

async function adminApi(context: BrowserContext, canCreate = true) {
  return mockApi(context, ({ path, method }) => {
    if (path === '/student-wallet/capabilities') return {
      ...capabilities, canReadAdmin: true, canCreateAdjustment: canCreate, canApproveAdjustment: true,
    }
    if (path === '/student-wallet/admin/wallets') return {
      items: [{ ...summary, user: { id: userId, name: 'طالبة المحفظة', email: 'wallet@example.test' } }], nextCursor: null,
    }
    if (path === `/student-wallet/admin/wallets/${userId}`) return summary
    if (path.endsWith('/transactions')) return { items: [transaction], nextCursor: null }
    if (path === '/student-wallet/admin/reports') return { asOf: summary.asOf, currency: 'SAR', walletCount: 1, balances: [] }
    if (path === '/student-wallet/admin/adjustments' && method === 'POST') return { id: 'new-adjustment', status: 'PENDING' }
    if (path === '/student-wallet/admin/adjustments') return {
      items: [{ id: 'own-adjustment', userId, amountMinor: '1234', direction: 'CREDIT', category: 'PROMOTIONAL',
        reason: 'طلب أنشأه الموظف الحالي', reference: 'test-ref', status: 'PENDING', requestedById: 'admin-fixture',
        createdAt: summary.asOf, expiresAt: '2099-10-25T10:00:00Z' }], nextCursor: null,
    }
    return undefined
  })
}

test('admin adjustment submits exact minor units with idempotency and cannot approve own request', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context)
  await page.goto('/admin/wallet')
  await page.getByRole('button', { name: /طالبة المحفظة/ }).click()
  const dialog = page.getByRole('dialog', { name: 'تفاصيل محفظة الطالب' })
  await expect(dialog.getByText('لا يمكنك اعتماد طلب أنشأته بنفسك.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'اعتماد', exact: true })).toHaveCount(0)
  await dialog.getByLabel('نوع الإضافة').selectOption('COMPENSATION')
  await dialog.getByLabel('المبلغ (ر.س)').fill('12.34')
  await expect(dialog.getByText('يظهر للطالب: «تعويض من إدارة إترا»', { exact: false })).toBeVisible()
  await dialog.getByLabel('المرجع', { exact: true }).fill('fixture-reference')
  await dialog.getByLabel('سبب التسوية').fill('تعويض موثق لأغراض الاختبار فقط')
  await dialog.getByRole('button', { name: 'إرسال للموافقة' }).click()
  await expect(dialog.getByRole('status')).toContainText('أُرسل طلب التسوية للمراجعة')
  const mutation = calls.find(call => call.method === 'POST' && call.path === '/student-wallet/admin/adjustments')!
  expect(mutation.body).toEqual({ userId, amountMinor: '1234', direction: 'CREDIT', category: 'COMPENSATION', kind: 'COMPENSATION', reason: 'تعويض موثق لأغراض الاختبار فقط', reference: 'fixture-reference' })
  expect(mutation.request.headers()['idempotency-key']).toMatch(/^[\da-f-]{36}$/)
  await expectNoHorizontalOverflow(page)
})

test('admin without adjustment capability can read but cannot create', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await adminApi(context, false)
  await page.goto('/admin/wallet')
  await page.getByRole('button', { name: /طالبة المحفظة/ }).click()
  const dialog = page.getByRole('dialog', { name: 'تفاصيل محفظة الطالب' })
  await expect(dialog.getByText('لا يمكنك اعتماد طلب أنشأته بنفسك.')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'إرسال للموافقة' })).toHaveCount(0)
  await expect(dialog.getByLabel('المبلغ (ر.س)')).toHaveCount(0)
})
