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
  await expect(page.getByText('استخدام الرصيد للشراء غير متاح حاليًا.', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/رصيد مخصص للاستخدام داخل إترا/)).toHaveCount(0)
  await expect(page.getByText(/^آخر تحديث:/)).toHaveCount(0)
  const card = page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })
  await expect(card).toBeVisible()
  const logo = card.getByRole('img', { name: 'ETRA' })
  await expect(logo).toHaveAttribute('src', '/logo-email.png')
  await expect.poll(() => logo.evaluate(image => {
    const element = image as HTMLImageElement
    return element.complete && element.naturalWidth > element.naturalHeight * 2
  })).toBe(true)
  const logoBox = await logo.boundingBox()
  expect(logoBox!.width).toBeGreaterThan(logoBox!.height * 2)
  await expect(card.locator('bdi')).toHaveText('1,250.50')
  // Bank-card dressing: chip, cardholder and ETRA mark; never a card number.
  await expect(card.locator('.etra-wallet-chip')).toBeVisible()
  await expect(card.locator('.etra-wallet-mark')).toBeVisible()
  await expect(card.locator('.etra-wallet-premium__bottom b')).not.toBeEmpty()
  await expect(card).not.toContainText(/\d{4}\s?\d{4}/)
  const cardBox = (await card.boundingBox())!
  expect(Math.abs(cardBox.width / cardBox.height - 1.586)).toBeLessThan(0.05)
  await page.evaluate(() => document.fonts.ready)
  await mkdir('output/playwright', { recursive: true })
  await card.screenshot({ path: `output/playwright/wallet-card-${testInfo.project.name}.png` })
  await expect(page.locator('.etra-student-wallet')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('button', { name: /مكافأة إكمال المعسكر/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'استخدم رصيدك في المعسكرات' })).toHaveCount(0)
  // Credits: green up arrow and +; debits: red down arrow and −, plus hidden text for screen readers.
  const credit = page.getByRole('button', { name: /مكافأة إكمال المعسكر/ })
  const debit = page.getByRole('button', { name: /شراء معسكر: تحليل البيانات/ })
  const expectedDateTime = await page.evaluate(value => new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh', calendar: 'gregory',
  }).format(new Date(value)), transaction.createdAt)
  await expect(credit.locator('.etra-wallet-transaction__text small')).toContainText(expectedDateTime)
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
  await expect(dialog.getByText(expectedDateTime, { exact: true })).toBeVisible()
  await expect(dialog.locator('.etra-wallet-money bdi')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'إظهار الأرصدة' }).click()
  await expect(card.locator('bdi')).toHaveText('1,250.50')
  expect(errors).toEqual([])
})

test('pending cashback shows its own availability and schedule separately from a posted journal', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => {
    if (path === '/student-wallet/capabilities') return capabilities
    if (path === '/student-wallet/me') return summary
    if (path === '/student-wallet/me/transactions') return { items: [{
      ...transaction, type: 'CASHBACK', reason: 'كاش باك قيد الاستحقاق',
      postingStatus: 'POSTED', rewardStatus: 'PENDING', availableAt: '2026-11-01T12:00:00Z',
    }], nextCursor: null }
    return studentResponse(path)
  })
  await page.goto('/student/wallet')
  const pending = page.getByRole('button', { name: /كاش باك قيد الاستحقاق/ })
  await expect(pending).toContainText('مكافأة معلقة')
  await pending.click()
  const details = page.getByRole('dialog', { name: 'تفاصيل العملية' })
  await expect(details).toContainText('مكافأة معلقة')
  await expect(details).toContainText('موعد الاستحقاق المقرر (الرياض)')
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

const holdFixture = (reviews: unknown[] = []) => ({
  holdId: '44444444-4444-4444-8444-444444444444', amountMinor: '30000', createdAt: '2026-10-24T08:00:00Z',
  student: { id: userId, fullName: 'طالبة المحفظة', email: 'wallet@example.test' },
  order: { id: 'order-1', status: 'RESERVED', totalMinor: '40000', walletMinor: '30000', externalMinor: '10000', title: 'معسكر تحليل البيانات' },
  payment: { id: 'payment-1', status: 'FAILED', provider: 'STREAMPAY', flags: [] },
  heldBecause: 'AWAITING_EXTERNAL_PAYMENT', certainty: 'MEDIUM',
  finality: { state: 'RELEASE_CANDIDATE', reason: 'closed, zero collected', checkedAt: '2026-10-25T09:00:00Z' }, reviews,
})

async function opsApi(context: BrowserContext, reviews: unknown[] = []) {
  return mockApi(context, ({ path, method }) => {
    if (path === '/student-wallet/capabilities') return {
      ...capabilities, canReadAdmin: true, canReadReports: true, canReadDetails: true, canRequestReview: true, canApproveReview: true, canRefund: true,
    }
    if (path === '/student-wallet/admin/reports/liabilities') return {
      asOf: summary.asOf, totals: { totalMinor: '41000', availableMinor: '10000', reservedMinor: '30000', pendingMinor: '1000' },
      byCategory: [{ category: 'PROMOTIONAL', availableMinor: '10000', reservedMinor: '30000', pendingMinor: '1000' }],
      walletCount: 3, walletsWithBalance: 2, rewardRecoveryMinor: '350', unresolvedHolds: { count: 1, amountMinor: '30000' },
    }
    if (path === '/student-wallet/admin/reports/reconciliation') return {
      asOf: summary.asOf, ledgerIntact: true,
      checks: [{ key: 'PROJECTION_DRIFT', title: 'رصيد حساب لا يساوي مجموع ترحيلاته', count: 0, severity: 'INTEGRITY', sample: [] },
        { key: 'LATE_PAYMENT_CASE', title: 'دفع خارجي متأخر بانتظار قرار', count: 1, severity: 'OPEN_CASE', sample: ['payment-9'] }],
    }
    if (path === '/student-wallet/admin/holds') return { items: [holdFixture(reviews)] }
    if (path === '/student-wallet/admin/late-payments') return { items: [] }
    if (method === 'POST') return { status: 'PENDING' }
    if (path === '/student-wallet/admin/wallets') return { items: [], nextCursor: null }
    if (path === '/student-wallet/admin/reports') return { asOf: summary.asOf, currency: 'SAR', walletCount: 3, balances: [] }
    return undefined
  })
}

test('admin sees ledger-derived reports and requests a hold release with a written reason', async ({ page, context }, testInfo) => {
  await signIn(context, 'ADMIN')
  const calls = await opsApi(context)
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: 'التقارير', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'تقارير المحفظة' })).toBeVisible()
  await expect(page.getByText('الدفتر متطابق: لا فروق في الأرصدة أو القيود.')).toBeVisible()
  await expect(page.getByText('دفع خارجي متأخر بانتظار قرار: 1')).toBeVisible()
  await page.getByRole('tab', { name: 'مراجعات الدفع', exact: true }).click()
  await expect(page.getByText('مرشّح للتحرير بموافقتين')).toBeVisible()
  await expect(page.getByText('اليقين: متوسط', { exact: false })).toBeVisible()
  await page.getByLabel('السبب والدليل').fill('الرابط مغلق منذ 30 ساعة ولا تحصيل')
  await page.getByRole('button', { name: 'طلب تحرير الحجز' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'أُرسل الطلب لموافقة موظف ثانٍ.' })).toBeVisible()
  const request = calls.find(call => call.method === 'POST' && call.path.endsWith('/release-requests'))!
  expect(request.body).toEqual({ reason: 'الرابط مغلق منذ 30 ساعة ولا تحصيل' })
  await expectNoHorizontalOverflow(page)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `output/playwright/wallet-admin-ops-${testInfo.project.name}.png`, fullPage: true })
})

test('a second admin approves with a note; the requester cannot approve their own request', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const pending = { id: 'review-1', kind: 'HOLD_RELEASE', status: 'PENDING', requestedById: 'someone-else', decidedById: null,
    reason: 'طلب من موظف آخر', decisionNote: null, createdAt: summary.asOf, expiresAt: '2099-01-01T00:00:00Z' }
  const calls = await opsApi(context, [pending])
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: 'مراجعات الدفع', exact: true }).click()
  const approve = page.getByRole('button', { name: 'اعتماد التحرير' })
  await expect(approve).toBeDisabled()
  await page.getByLabel('ملاحظة القرار').fill('تحققت من الدليل بنفسي')
  await approve.click()
  const decision = calls.find(call => call.method === 'POST' && call.path === '/student-wallet/admin/reviews/review-1/approve')!
  expect(decision.body).toEqual({ note: 'تحققت من الدليل بنفسي' })
})

test('the requester sees their own pending request as not approvable', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await opsApi(context, [{ id: 'review-2', kind: 'HOLD_RELEASE', status: 'PENDING', requestedById: 'admin-fixture', decidedById: null,
    reason: 'طلبي أنا', decisionNote: null, createdAt: summary.asOf, expiresAt: '2099-01-01T00:00:00Z' }])
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: 'مراجعات الدفع', exact: true }).click()
  await expect(page.getByText('لا يمكنك اعتماد طلب أنشأته بنفسك.', { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'اعتماد التحرير' })).toHaveCount(0)
})

test('a frozen wallet says so on the card itself and offers no spending', async ({ page, context }, testInfo) => {
  await signIn(context, 'STUDENT')
  await mockApi(context, ({ path }) => {
    if (path === '/student-wallet/capabilities') return { ...capabilities, visible: true, spendEnabled: true }
    if (path === '/student-wallet/me') return { ...summary, status: 'FROZEN', featureCapabilities: { ...summary.featureCapabilities, spendEnabled: true } }
    if (path === '/student-wallet/me/transactions') return { items: [], nextCursor: null }
    return studentResponse(path)
  })
  await page.goto('/student/wallet')
  const card = page.getByRole('group', { name: 'بطاقة محفظة إترا Premium' })
  await expect(card.getByText('مجمّدة', { exact: true })).toBeVisible()
  await expect(card).toHaveClass(/is-inactive/)
  await expect(page.getByText('محفظتك مجمّدة مؤقتًا', { exact: false })).toBeVisible()
  await expect(page.getByRole('link', { name: 'استخدم رصيدك في المعسكرات' })).toHaveCount(0)
  await page.evaluate(() => document.fonts.ready)
  await card.screenshot({ path: `output/playwright/wallet-card-frozen-${testInfo.project.name}.png` })
})
