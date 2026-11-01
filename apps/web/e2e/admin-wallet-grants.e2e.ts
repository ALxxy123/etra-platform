import { mkdir } from 'node:fs/promises'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn, type ApiCall } from './fixtures'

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

async function adminApi(context: BrowserContext, options: { disabled?: boolean; campaigns?: ReturnType<typeof campaign>[]; handler?: (call: ApiCall) => unknown } = {}) {
  let campaigns = options.campaigns ?? []
  let visible = false
  return mockApi(context, call => {
    const { path, method, body } = call
    const custom = options.handler?.(call)
    if (custom !== undefined) return custom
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
    // The policies tab also renders per-course cashback rules (1.48.0); unmocked, the fallback array crashed it.
    if (path === '/student-wallet/admin/cashback-rules') return { rateBps: 500, capMinor: '5000', delayDays: 7, excludedCourseIds: [], overrides: [], courses: [] }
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
  await expect(page.locator('.etra-wallet-admin-overview__intro')).toHaveCount(0)
  await expect(page.getByText('رصيد واضح.', { exact: false })).toHaveCount(0)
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

test('review reveals a failed recipient beyond the preview sample and pages the immutable snapshot and campaign queue', async ({ page, context }, testInfo) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const grantId = '99999999-9999-4999-8999-999999999999'
  const oldGrantId = '88888888-8888-4888-8888-888888888888'
  const recipientId = (index: number) => `a1111111-1111-4111-8111-${String(index).padStart(12, '0')}`
  const completed = Array.from({ length: 20 }, (_, index) => ({
    id: recipientId(index + 1), userId: recipientId(index + 101), fullName: `مستفيد مكتمل ${index + 1}`,
    email: `completed-${index + 1}@example.test`, status: 'COMPLETED', lastError: null,
    journalId: recipientId(index + 201), completedAt: asOf,
  }))
  const failed = {
    id: recipientId(21), userId: recipientId(121), fullName: 'المستفيد الحادي والعشرون',
    email: 'failed-21@example.test', status: 'REVIEW', lastError: 'WALLET_FROZEN', journalId: null, completedAt: null,
  }
  const reviewed = campaign({ id: grantId, status: 'REVIEW', requestedById: 'another-admin', approvedById: 'admin-fixture',
    recipientCount: 21, totalMinor: '25914', completedCount: 20, failedCount: 1, reference: 'snapshot-review-21',
    sampleRecipients: completed.map(row => ({ id: row.userId, fullName: row.fullName, email: row.email })), lastError: 'WALLET_FROZEN' })
  const older = campaign({ id: oldGrantId, status: 'COMPLETED', requestedById: 'another-admin', completedCount: 2, reference: 'older-completed-grant' })
  const calls = await adminApi(context, { handler: ({ path, method, request }) => {
    if (method !== 'GET') return undefined
    const query = new URL(request.url()).searchParams
    if (path === '/student-wallet/admin/grants') return query.get('cursor')
      ? { items: [older], nextCursor: null }
      : { items: [reviewed], nextCursor: oldGrantId }
    if (path === `/student-wallet/admin/grants/${grantId}/recipients`) {
      if (query.get('status') === 'REVIEW') return { items: [failed], nextCursor: null }
      return query.get('cursor') ? { items: [failed], nextCursor: null } : { items: completed, nextCursor: completed[19]!.id }
    }
    return undefined
  } })
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: /الموافقات/ }).click()
  const current = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'snapshot-review-21' })
  await expect(page.getByText(failed.fullName, { exact: true })).toHaveCount(0)
  await current.getByRole('button', { name: 'عرض المستفيدين', exact: true }).click()
  const recipients = current.getByRole('region', { name: 'تفاصيل المستفيدين' })
  await expect(recipients.getByLabel('حالة المستفيد', { exact: true })).toHaveValue('REVIEW')
  await expect(recipients.getByText(failed.fullName, { exact: true })).toBeVisible()
  await expect(recipients.getByText(failed.email, { exact: true })).toBeVisible()
  const campaignBox = await current.boundingBox()
  expect(campaignBox).not.toBeNull()
  expect(campaignBox!.x).toBeGreaterThanOrEqual(0)
  expect(campaignBox!.x + campaignBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await expect(recipients.getByText('محفظة الطالب مجمّدة.', { exact: true })).toBeVisible()
  await expect(recipients.getByText('WALLET_FROZEN', { exact: true })).toHaveCount(0)
  expect(new URL(calls.find(call => call.path.endsWith('/recipients') && call.path.includes(grantId))!.request.url()).searchParams.get('status')).toBe('REVIEW')
  await expectNoHorizontalOverflow(page)
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: `output/playwright/admin-wallet-review-${testInfo.project.name}.png`, fullPage: true })

  await recipients.getByLabel('حالة المستفيد', { exact: true }).selectOption('')
  await expect(recipients.getByText(completed[0]!.fullName, { exact: true })).toBeVisible()
  await expect(recipients.getByRole('row')).toHaveCount(21)
  await expect(recipients.getByText(failed.fullName, { exact: true })).toHaveCount(0)
  await recipients.getByRole('button', { name: 'المستفيدون التاليون', exact: true }).click()
  await expect(recipients.getByText(failed.fullName, { exact: true })).toBeVisible()
  expect(calls.some(call => call.path.endsWith('/recipients') && new URL(call.request.url()).searchParams.get('cursor') === completed[19]!.id)).toBe(true)
  await recipients.getByRole('button', { name: 'المستفيدون السابقون', exact: true }).click()
  await expect(recipients.getByText(completed[0]!.fullName, { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'طلبات أقدم', exact: true }).click()
  await expect(page.getByText('older-completed-grant', { exact: true })).toBeVisible()
  await expect(page.getByText('snapshot-review-21', { exact: true })).toHaveCount(0)
  expect(calls.some(call => call.path === '/student-wallet/admin/grants' && new URL(call.request.url()).searchParams.get('cursor') === oldGrantId)).toBe(true)
  await page.getByRole('button', { name: 'الطلبات السابقة', exact: true }).click()
  await expect(page.getByText('snapshot-review-21', { exact: true })).toBeVisible()
  expect(calls.filter(call => call.method === 'POST')).toHaveLength(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('an expanded failed-recipient view reloads the completed outcome after an explicit resume', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const grantId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const recipientPath = `/student-wallet/admin/grants/${grantId}/recipients`
  let completed = false
  const record = () => campaign({ id: grantId, status: completed ? 'COMPLETED' : 'REVIEW',
    requestedById: 'another-admin', approvedById: 'admin-fixture', recipientCount: 1,
    completedCount: completed ? 1 : 0, failedCount: completed ? 0 : 1,
    reference: 'resume-refresh-regression', lastError: completed ? null : 'WALLET_FROZEN' })
  const calls = await adminApi(context, { handler: ({ path, method, request }) => {
    if (path === `/student-wallet/admin/grants/${grantId}/resume` && method === 'POST') { completed = true; return record() }
    if (path === '/student-wallet/admin/grants' && method === 'GET') return { items: [record()], nextCursor: null }
    if (path === recipientPath && method === 'GET') {
      const filter = new URL(request.url()).searchParams.get('status')
      if (completed && filter === 'REVIEW') return { items: [], nextCursor: null }
      return { items: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', userId: firstStudent.id,
        fullName: firstStudent.fullName, email: firstStudent.email, status: completed ? 'COMPLETED' : 'REVIEW',
        lastError: completed ? null : 'WALLET_FROZEN', journalId: completed ? 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' : null,
        completedAt: completed ? asOf : null }], nextCursor: null }
    }
    return undefined
  } })
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: /الموافقات/ }).click()
  const current = page.locator('.etra-wallet-campaign-list > li').filter({ hasText: 'resume-refresh-regression' })
  await current.getByRole('button', { name: 'عرض المستفيدين', exact: true }).click()
  const recipients = current.getByRole('region', { name: 'تفاصيل المستفيدين' })
  await expect(recipients.getByLabel('حالة المستفيد', { exact: true })).toHaveValue('REVIEW')
  await expect(recipients.getByText('محفظة الطالب مجمّدة.', { exact: true })).toBeVisible()
  expect(calls.filter(call => call.path === recipientPath)).toHaveLength(1)

  await current.getByRole('button', { name: 'استكمال المنح', exact: true }).click()
  await expect(current.getByText('مكتمل', { exact: true })).toBeVisible()
  await expect.poll(() => calls.filter(call => call.path === recipientPath).length).toBe(2)
  await expect(recipients.getByText('محفظة الطالب مجمّدة.', { exact: true })).toHaveCount(0)
  await expect(recipients.getByText(firstStudent.fullName, { exact: true })).toBeVisible()
  await expect(recipients.getByRole('cell', { name: 'أُضيف الرصيد', exact: true })).toBeVisible()
  expect(calls.filter(call => call.path.endsWith('/resume') && call.method === 'POST')).toHaveLength(1)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('wallet policy manager saves immediately and effective state survives reload', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  let enabled = false
  const changes: Array<Record<string, unknown>> = []
  await adminApi(context, { handler: ({ path, method, body }) => {
    if (path === '/student-wallet/admin/policies/preview') return { ...(body as object), requiresIndependentApproval: false }
    if (path === '/student-wallet/admin/policies' && method === 'GET') return { items: changes, nextCursor: null, currentValues: { 'studentWallet.creditsEnabled': enabled } }
    if (path === '/student-wallet/admin/policies' && method === 'POST') {
      expect(Object.keys(body as object).sort()).toEqual(['reason', 'values'])
      enabled = (body as { values: Record<string, boolean> }).values['studentWallet.creditsEnabled']!
      changes.unshift({ ...(body as object), id: String(changes.length), requestedById: 'admin-fixture', status: 'APPROVED', createdAt: asOf, expiresAt: '2099-12-31T00:00:00Z' })
      return changes[0]
    }
    return undefined
  } })
  for (const desired of [true, false]) {
    await page.goto('/admin/wallet')
    await page.getByRole('tab', { name: 'السياسات', exact: true }).click()
    const form = page.locator('form').filter({ has: page.getByRole('button', { name: 'معاينة التعديل', exact: true }) })
    await form.locator('select').first().selectOption('studentWallet.creditsEnabled')
    await form.locator('select[name="value"]').selectOption(String(desired))
    await form.getByLabel('سبب التغيير', { exact: true }).fill('سبب موثق لتغيير سياسة المنح')
    await form.getByRole('button', { name: 'معاينة التعديل', exact: true }).click()
    await page.getByRole('button', { name: 'حفظ وتطبيق التغيير', exact: true }).click()
    await expect(page.getByRole('status').filter({ hasText: 'تم حفظ السياسة' })).toBeVisible()
    await expect(page.locator('.etra-wallet-policy-state')).toContainText(desired ? 'مفعّل' : 'معطّل')
    await page.reload()
    await page.getByRole('tab', { name: 'السياسات', exact: true }).click()
    await form.locator('select').first().selectOption('studentWallet.creditsEnabled')
    await expect(page.locator('.etra-wallet-policy-state')).toContainText(desired ? 'مفعّل' : 'معطّل')
    await expect(page.getByText('بانتظار الموافقة', { exact: true })).toHaveCount(0)
    await expectNoHorizontalOverflow(page)
  }
  expect(changes).toHaveLength(2)
})

test('the cashback panel says plainly when no purchase can earn cashback', async ({ page, context }) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  let rules: Record<string, unknown> = { enabled: false, rateBps: 500, capMinor: '5000', delayDays: 7, excludedCourseIds: [], overrides: [], courses: [] }
  await adminApi(context, { handler: ({ path }) => path === '/student-wallet/admin/cashback-rules' ? rules : undefined })
  await page.goto('/admin/wallet')
  await page.getByRole('tab', { name: 'السياسات', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'الكاش باك متوقف الآن' })).toBeVisible()
  await mkdir('output/playwright', { recursive: true })
  await page.screenshot({ path: `output/playwright/wallet-cashback-stopped-${test.info().project.name}.png`, fullPage: true })
  // Switches on but the default zero cap: still nothing is paid, and the panel says why.
  rules = { ...rules, enabled: true, capMinor: '0' }
  await page.reload()
  await page.getByRole('tab', { name: 'السياسات', exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: 'السقف العام صفر' })).toBeVisible()
  await expect(page.getByText('الكاش باك متوقف الآن')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})
