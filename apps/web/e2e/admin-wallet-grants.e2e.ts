import { mkdir } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'

const firstStudent = { id: '11111111-1111-4111-8111-111111111111', fullName: 'طالبة المحفظة', email: 'wallet@example.test' }
const newStudent = { id: '22222222-2222-4222-8222-222222222222', fullName: 'طالب بلا محفظة', email: 'new-wallet@example.test' }
const asOf = '2026-10-25T10:00:00Z'
const permissions = {
  visible: true, creditsEnabled: true, spendEnabled: false, cashbackEnabled: false, refundToWalletEnabled: false,
  canReadAdmin: true, canCreateAdjustment: true, canApproveAdjustment: true, canManagePolicies: true,
  canReadReports: true, canReadAudit: true, canReadDetails: true, canRequestReview: true, canApproveReview: true,
}
const balances = {
  availableMinor: '125050', reservedMinor: '20000', pendingMinor: '5000', rewardRecoveryMinor: '0',
  totalEarnedMinor: '170050', totalSpentMinor: '20000', currency: 'SAR', status: 'ACTIVE', asOf, version: 3,
  featureCapabilities: permissions,
}
function campaign(overrides: Record<string, unknown> = {}) {
  return {
    id: '33333333-3333-4333-8333-333333333333', status: 'DRAFT', audience: 'SELECTED',
    amountMinor: '1234', totalMinor: '2468', recipientCount: 2, completedCount: 0, failedCount: 0,
    requestedById: 'admin-fixture', approvedById: null, kind: 'GIFT',
    reason: 'هدية موثقة لأغراض الاختبار فقط', reference: 'fixture-grant', createdAt: asOf,
    expiresAt: '2099-10-25T10:00:00Z', lastError: null, sampleRecipients: [firstStudent, newStudent],
    limits: { dailyLimitMinor: '50000', remainingMinor: '50000' }, ...overrides,
  }
}

async function adminApi(context: BrowserContext, options: { disabled?: boolean; campaigns?: ReturnType<typeof campaign>[] } = {}) {
  let campaigns = options.campaigns ?? []
  let visible = false
  return mockApi(context, ({ path, method, body }) => {
    if (path === '/student-wallet/capabilities') return { ...permissions, creditsEnabled: !options.disabled }
    if (path === '/student-wallet/admin/visibility' && method === 'POST') { visible = (body as { visible: boolean }).visible; return { visible, rolloutCount: 0, changed: true, lastChange: { at: asOf, by: 'مشرف الاختبار', reason: (body as { reason: string }).reason, visible } } }
    if (path === '/student-wallet/admin/visibility') return { visible, rolloutCount: 0, lastChange: null }
    if (path === '/student-wallet/admin/emergency-stop') return { stopped: ['studentWallet.creditsEnabled', 'studentWallet.spendEnabled'] }
    if (path === '/users' || path === '/student-wallet/admin/recipients') return { items: [firstStudent, newStudent], total: 2, nextCursor: null }
    if (path === '/student-wallet/admin/wallets') return {
      items: [{ ...balances, user: { id: firstStudent.id, name: firstStudent.fullName, email: firstStudent.email } }], nextCursor: null,
    }
    if (path === `/student-wallet/admin/wallets/${firstStudent.id}`) return balances
    if (path === `/student-wallet/admin/wallets/${newStudent.id}`) return { ...balances, availableMinor: '0', totalEarnedMinor: '0', totalSpentMinor: '0' }
    if (path.endsWith('/transactions')) return { items: [], nextCursor: null }
    if (path === '/student-wallet/admin/reports') return {
      asOf, currency: 'SAR', walletCount: 1, balances: [
        { category: 'PROMOTIONAL', bucket: 'AVAILABLE', amountMinor: '125050' },
        { category: 'PROMOTIONAL', bucket: 'RESERVED', amountMinor: '20000' },
        { category: 'COMPENSATION', bucket: 'PENDING', amountMinor: '5000' },
      ],
    }
    if (path === '/student-wallet/admin/reports/liabilities') return {
      asOf, totals: { totalMinor: '150050', availableMinor: '125050', reservedMinor: '20000', pendingMinor: '5000' },
      byCategory: [{ category: 'PROMOTIONAL', availableMinor: '125050', reservedMinor: '20000', pendingMinor: '0' }],
      walletCount: 1, walletsWithBalance: 1, rewardRecoveryMinor: '0', unresolvedHolds: { count: 0, amountMinor: '0' },
    }
    if (path === '/student-wallet/admin/reports/reconciliation') return { asOf, ledgerIntact: true, checks: [] }
    if (path === '/student-wallet/admin/adjustments' || path === '/student-wallet/admin/policies') return { items: [], nextCursor: null }
    if (path === '/student-wallet/admin/holds' || path === '/student-wallet/admin/late-payments') return { items: [] }
    if (path === '/student-wallet/admin/grants/preview') {
      const draft = body as Record<string, unknown>
      return campaign({ ...draft, totalMinor: (BigInt(String(draft.amountMinor)) * 2n).toString() })
    }
    if (path === '/student-wallet/admin/grants' && method === 'POST') {
      const pending = campaign({ status: 'PENDING' }); campaigns = [pending, ...campaigns]; return pending
    }
    if (path === '/student-wallet/admin/grants') return { items: campaigns, nextCursor: null }
    if (path.endsWith('/approve')) return campaign({ status: 'COMPLETED', requestedById: 'another-admin', approvedById: 'admin-fixture', completedCount: 2 })
    if (path.endsWith('/resume')) return campaign({ status: 'COMPLETED', requestedById: 'another-admin', approvedById: 'admin-fixture', completedCount: 2 })
    if (path.endsWith('/cancel')) return campaign({ status: 'CLOSED', requestedById: 'another-admin', approvedById: 'admin-fixture', completedCount: 1, cancelledCount: 1, cancelReason: (body as { reason: string }).reason })
    return undefined
  })
}

async function openComposer(page: Page) {
  await page.getByRole('button', { name: 'إضافة رصيد', exact: true }).click()
}

async function fillGrant(page: Page) {
  await page.getByLabel('المبلغ لكل طالب (ر.س)', { exact: true }).fill('12.34')
  await page.getByLabel('سبب إضافة الرصيد', { exact: true }).fill('هدية موثقة لأغراض الاختبار فقط')
  await page.getByLabel('مرجع المنح', { exact: true }).fill('fixture-grant')
}

test('admin operational overview is RTL, responsive and explains disabled credit entry', async ({ page, context }, testInfo) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const calls = await adminApi(context, { disabled: true })
  await page.goto('/admin/wallet')
  await expect(page.getByRole('heading', { level: 1, name: 'محافظ الطلاب' })).toBeVisible()
  await expect(page.locator('.etra-admin-wallet')).toHaveAttribute('dir', 'rtl')
  await expect(page.getByRole('button', { name: 'إضافة رصيد', exact: true })).toBeVisible()
  await expect(page.getByText(/منح الأرصدة.*معط|إضافة الأرصدة.*معط|منح الأرصدة.*مغلق/).first()).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.evaluate(() => document.fonts.ready)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: `output/playwright/admin-wallet-redesign-${testInfo.project.name}.png`, fullPage: true })
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(0)
  expect(errors).toEqual([])
})

test('selected students include a student with no wallet and previews use exact minor units', async ({ page, context }, testInfo) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context)
  await page.goto('/admin/wallet')
  await openComposer(page)
  await page.getByRole('radio', { name: /طلاب محددون/ }).check()
  await page.getByLabel('اسم الطالب أو بريده', { exact: true }).fill('طالب')
  await page.getByRole('button', { name: /بحث/, exact: false }).last().click()
  await page.getByRole('button', { name: new RegExp(firstStudent.fullName) }).click()
  await page.getByRole('button', { name: new RegExp(newStudent.fullName) }).click()
  await fillGrant(page)
  await page.getByRole('button', { name: 'معاينة المنح', exact: true }).click()
  await expect(page.getByRole('button', { name: 'إرسال المنح للموافقة', exact: true })).toBeVisible()
  const preview = calls.find(call => call.path === '/student-wallet/admin/grants/preview')!
  expect(preview.body).toMatchObject({ audience: 'SELECTED', userIds: [firstStudent.id, newStudent.id], amountMinor: '1234', kind: 'GIFT', reference: 'fixture-grant' })
  await expect(page.getByText('24.68', { exact: true }).first()).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.evaluate(() => document.fonts.ready)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: `output/playwright/grantcomposer-${testInfo.project.name}.png`, fullPage: true })
  await page.getByLabel('المبلغ لكل طالب (ر.س)', { exact: true }).fill('20.00')
  await expect(page.getByRole('button', { name: 'إرسال المنح للموافقة', exact: true })).toHaveCount(0)
  expect(calls.some(call => call.path === '/student-wallet/admin/grants' && call.method === 'POST')).toBe(false)
})

test('all-student grant requires server preview and explicit idempotent submission', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context)
  await page.goto('/admin/wallet')
  await openComposer(page)
  await page.getByRole('radio', { name: /جميع الطلاب/ }).check()
  await fillGrant(page)
  await page.getByRole('button', { name: 'معاينة المنح', exact: true }).click()
  expect(calls.some(call => call.path === '/student-wallet/admin/grants' && call.method === 'POST')).toBe(false)
  const preview = calls.find(call => call.path === '/student-wallet/admin/grants/preview')!
  expect(preview.body).toMatchObject({ audience: 'ALL', amountMinor: '1234' })
  await page.getByRole('button', { name: 'إرسال المنح للموافقة', exact: true }).click()
  const submit = calls.find(call => call.path === '/student-wallet/admin/grants' && call.method === 'POST')!
  expect(submit.body).toEqual({ previewId: '33333333-3333-4333-8333-333333333333' })
  expect(submit.request.headers()['idempotency-key']).toMatch(/^[\da-f-]{36}$/)
  await expect(page.getByRole('status').filter({ hasText: /موافق/ }).first()).toBeVisible()
  expect(calls.filter(call => call.path === '/student-wallet/admin/grants' && call.method === 'POST')).toHaveLength(1)
})

test('a failed campaign submission retries with the same idempotency key and preview', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  await adminApi(context)
  const attempts: Array<{ key: string | undefined; body: unknown }> = []
  await context.route('**/api/student-wallet/admin/grants', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    attempts.push({ key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON() })
    if (attempts.length === 1) return route.fulfill({ status: 503, json: { success: false, error: 'تعذّر إرسال المنحة مؤقتًا، أعد المحاولة.' } })
    return route.fulfill({ json: { success: true, data: campaign({ status: 'PENDING' }) } })
  })
  await page.goto('/admin/wallet')
  await openComposer(page)
  await page.getByRole('radio', { name: /جميع الطلاب/ }).check()
  await fillGrant(page)
  await page.getByRole('button', { name: 'معاينة المنح', exact: true }).click()
  await page.getByRole('button', { name: 'إرسال المنح للموافقة', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'تعذّر إرسال المنحة مؤقتًا' })).toBeVisible()
  await page.getByRole('button', { name: 'إرسال المنح للموافقة', exact: true }).click()
  await expect.poll(() => attempts.length).toBe(2)
  expect(attempts[0]!.key).toMatch(/^[\da-f-]{36}$/)
  expect(attempts[1]).toEqual(attempts[0])
})

test('a preview above the remaining shared daily limit cannot be submitted', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context)
  await context.route('**/api/student-wallet/admin/grants/preview', route => route.fulfill({ json: {
    success: true, data: campaign({ audience: 'ALL', amountMinor: '30000', totalMinor: '60000' }),
  } }))
  await page.goto('/admin/wallet')
  await openComposer(page)
  await page.getByRole('radio', { name: /جميع الطلاب/ }).check()
  await fillGrant(page)
  await page.getByLabel('المبلغ لكل طالب (ر.س)', { exact: true }).fill('300.00')
  await page.getByRole('button', { name: 'معاينة المنح', exact: true }).click()
  await expect(page.getByRole('alert').filter({ hasText: 'إجمالي المنح يتجاوز المتبقي من الحد اليومي' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'إرسال المنح للموافقة', exact: true })).toBeDisabled()
  expect(calls.some(call => call.path === '/student-wallet/admin/grants' && call.method === 'POST')).toBe(false)
})

test('campaign approval queue prevents self approval and resumes only explicit reviewed work', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context, { campaigns: [
    campaign({ status: 'PENDING', reference: 'own-pending-grant' }),
    campaign({ id: '44444444-4444-4444-8444-444444444444', status: 'PENDING', requestedById: 'another-admin', reference: 'independent-pending-grant' }),
    campaign({ id: '55555555-5555-4555-8555-555555555555', status: 'REVIEW', requestedById: 'another-admin', approvedById: 'admin-fixture', completedCount: 1, failedCount: 1, reference: 'reviewed-partial-grant', lastError: 'توقفت دفعة سابقة؛ راجع الأهلية قبل الاستكمال.' }),
    campaign({ id: '66666666-6666-4666-8666-666666666666', status: 'PENDING', requestedById: 'another-admin', reference: 'expired-pending-grant', expiresAt: '2020-01-01T00:00:00Z' }),
  ] })
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: /الموافقات/ }).click()
  const own = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'own-pending-grant' })
  await expect(own.getByText('لا يمكنك اعتماد طلب أنشأته بنفسك.')).toBeVisible()
  await expect(own.getByRole('button', { name: 'اعتماد المنح', exact: true })).toHaveCount(0)
  const expired = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'expired-pending-grant' })
  await expect(expired.getByRole('button', { name: 'اعتماد المنح', exact: true })).toBeDisabled()
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(0)
  const pending = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'independent-pending-grant' })
  await pending.getByRole('button', { name: 'اعتماد المنح', exact: true }).click()
  await expect.poll(() => calls.filter(call => call.path === '/student-wallet/admin/grants/44444444-4444-4444-8444-444444444444/approve').length).toBe(1)
  const review = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'reviewed-partial-grant' })
  await expect(review.getByText('نُفّذ 1 من 2')).toBeVisible()
  await expect(review.getByText('توقفت دفعة سابقة؛ راجع الأهلية قبل الاستكمال.')).toBeVisible()
  await review.getByRole('button', { name: 'استكمال المنح', exact: true }).click()
  await expect.poll(() => calls.filter(call => call.path === '/student-wallet/admin/grants/55555555-5555-4555-8555-555555555555/resume').length).toBe(1)
  await expectNoHorizontalOverflow(page)
})

test('an independent approver closes a stuck remainder with a documented reason; codes read as Arabic', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context, { campaigns: [
    campaign({ id: '77777777-7777-4777-8777-777777777777', status: 'REVIEW', requestedById: 'another-admin', approvedById: 'admin-fixture', completedCount: 1, failedCount: 1, reference: 'stuck-grant', lastError: 'GRANT_INELIGIBLE_RECIPIENT' }),
    campaign({ id: '88888888-8888-4888-8888-888888888888', status: 'PENDING', reference: 'my-pending-grant' }),
  ] })
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: /الموافقات/ }).click()
  const stuck = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'stuck-grant' })
  await expect(stuck.getByText('أحد الطلاب غير مؤهل حاليًا', { exact: false })).toBeVisible()
  await expect(stuck.getByText('GRANT_INELIGIBLE_RECIPIENT')).toHaveCount(0)
  await expect(page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'my-pending-grant' }).getByRole('button', { name: 'سحب الطلب', exact: true })).toBeVisible()
  await stuck.getByRole('button', { name: 'إغلاق المتبقي', exact: true }).click()
  const confirm = stuck.getByRole('button', { name: 'تأكيد إغلاق المتبقي', exact: true })
  await expect(confirm).toBeDisabled()
  await stuck.getByLabel('سبب إغلاق المتبقي').fill('الطالب لم يعد مؤهلًا للمنحة')
  await confirm.click()
  await expect.poll(() => calls.filter(call => call.path === '/student-wallet/admin/grants/77777777-7777-4777-8777-777777777777/cancel').length).toBe(1)
  expect(calls.find(call => call.path.endsWith('/cancel'))!.body).toEqual({ reason: 'الطالب لم يعد مؤهلًا للمنحة' })
  await expect(page.getByRole('status').filter({ hasText: 'أُغلق المتبقي من الطلب' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
})

test('the launch switch shows the wallet to students only after a documented confirmation', async ({ page, context }, testInfo) => {
  await signIn(context, 'ADMIN')
  const calls = await adminApi(context)
  await page.goto('/admin/wallet')
  const launch = page.locator('.etra-wallet-launch')
  await expect(launch.getByText('مخفية عن الطلاب', { exact: true })).toBeVisible()
  await launch.getByRole('button', { name: 'إظهار المحفظة للطلاب', exact: true }).click()
  const confirm = launch.getByRole('button', { name: 'تأكيد الإظهار', exact: true })
  await expect(confirm).toBeDisabled()
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(0)
  await launch.getByLabel('سبب الإظهار').fill('إطلاق المحفظة رسميًا')
  await confirm.click()
  await expect.poll(() => calls.filter(call => call.path === '/student-wallet/admin/visibility' && call.method === 'POST').length).toBe(1)
  expect(calls.find(call => call.path === '/student-wallet/admin/visibility' && call.method === 'POST')!.body).toEqual({ visible: true, reason: 'إطلاق المحفظة رسميًا' })
  await expect(launch.getByText('ظاهرة لجميع الطلاب', { exact: true })).toBeVisible()
  await expect(launch.getByRole('button', { name: 'إخفاء المحفظة عن الطلاب', exact: true })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `output/playwright/admin-wallet-launch-${testInfo.project.name}.png` })

  await page.getByRole('tab', { name: 'السياسات', exact: true }).click()
  await page.getByRole('button', { name: 'إيقاف كل الحركات المالية', exact: true }).click()
  await page.getByLabel('سبب الإيقاف الطارئ').fill('نشاط مشبوه قيد التحقق')
  await page.getByRole('button', { name: 'تأكيد الإيقاف الطارئ', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'أُوقفت 2 من الحركات المالية فورًا' })).toBeVisible()
  expect(calls.find(call => call.path === '/student-wallet/admin/emergency-stop')!.body).toEqual({ reason: 'نشاط مشبوه قيد التحقق' })
})
