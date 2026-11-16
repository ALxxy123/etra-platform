import { expect, test } from '@playwright/test'
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from './fixtures'

const THREAD = '186e9d06-94ed-476d-b3a2-9f87b421c90e'
const DATE = '2026-11-16T12:00:00.000Z'
const PROFILE = {
  id: 'sara',
  fullName: 'سارة السفيرة',
  email: 'sara@example.test',
  avatarUrl: null,
  code: 'ETRAA1',
  active: true,
  sales: 8,
  revenue: 1550,
  voided: 1,
  messages: 12,
  activeDays: 5,
  previousSales: 5,
  previousMessages: 7,
  lastActivityAt: DATE,
  inboxThreadId: THREAD,
  needsReply: true,
}
const QUIET = {
  ...PROFILE,
  id: 'khalid',
  fullName: 'خالد السفير',
  email: 'khalid@example.test',
  code: 'ETRAA2',
  sales: 0,
  revenue: 0,
  voided: 0,
  messages: 0,
  activeDays: 0,
  needsReply: false,
  previousSales: 0,
  previousMessages: 0,
  lastActivityAt: null,
  inboxThreadId: null,
}

test('admin compares periods and filters ambassador engagement, then opens the right inbox conversation', async ({
  page,
  context,
}) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const path = '/ambassadors/admin/performance'
  const calls = await mockApi(context, ({ path: url, request }) => {
    if (url === path) {
      const query = new URL(request.url()).searchParams
      const search = query.get('search') ?? ''
      const activity = query.get('activity')
      const currentPage = Number(query.get('page'))
      const hasFilter = search || activity !== 'all'
      const items = [PROFILE, QUIET].filter(
        (item) =>
          (item.fullName.includes(search) || item.code.includes(search)) &&
          (activity !== 'needs-reply' || item.needsReply) &&
          (activity !== 'quiet' || !item.sales),
      )
      return {
        period: {
          days: Number(query.get('days')),
          start: '2026-11-10T21:00:00.000Z',
          through: DATE,
          previousStart: '2026-11-03T21:00:00.000Z',
          previousThrough: '2026-11-09T12:00:00.000Z',
        },
        summary: {
          sales: 8,
          revenue: 1550,
          voided: 1,
          messages: 12,
          engaged: 1,
          members: 21,
          needsReply: 1,
          previousSales: 5,
          previousRevenue: 1000,
          previousMessages: 7,
          previousEngaged: 1,
        },
        trend: [
          { day: '2026-11-15', sales: 5, messages: 8 },
          { day: '2026-11-16', sales: 3, messages: 4 },
        ],
        items: hasFilter ? items : currentPage === 2 ? [QUIET] : [PROFILE],
        total: hasFilter ? items.length : 21,
        totalPages: hasFilter ? 1 : 2,
        page: hasFilter ? 1 : currentPage,
      }
    }
    if (url === '/ambassadors/admin/chat/counts')
      return { needsReply: 1, openReports: 0 }
    if (url === '/ambassadors/admin/chat/inbox')
      return {
        items: [],
        total: 0,
        page: 1,
        totalPages: 1,
        counts: { unreadThreads: 1, needsReply: 1 },
      }
    if (url === `/ambassadors/admin/chat/inbox/${THREAD}/messages`)
      return {
        messages: [],
        lastSeq: 0,
        lastReadSeq: 0,
        hasMore: false,
        canSend: true,
        ambassador: {
          userId: 'sara',
          fullName: PROFILE.fullName,
          email: PROFILE.email,
          avatarUrl: null,
          code: PROFILE.code,
          membership: 'ACTIVE',
        },
      }
    return undefined
  })

  await page.goto('/admin/ambassadors?tab=performance')
  await expect(
    page.getByRole('heading', { name: 'الأداء والتفاعل' }),
  ).toBeVisible()
  await expect(
    page.getByLabel('مؤشرات البرنامج').getByText('المبالغ المحصّلة'),
  ).toBeVisible()
  expect(
    calls.some((call) => call.path === '/ambassadors/admin/overview'),
  ).toBe(false)
  const beforeRefresh = calls.filter((call) => call.path === path).length
  await page.getByRole('button', { name: 'تحديث التقرير' }).click()
  await expect
    .poll(() => calls.filter((call) => call.path === path).length)
    .toBeGreaterThan(beforeRefresh)
  await page.getByRole('button', { name: '٧ أيام', exact: true }).click()
  await expect
    .poll(() =>
      calls.some(
        (call) =>
          call.path === path &&
          new URL(call.request.url()).searchParams.get('days') === '7',
      ),
    )
    .toBe(true)
  await page.getByRole('button', { name: 'المشاركة', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'المشاركة', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('الترتيب', { exact: true }).selectOption('messages')
  await page.getByRole('button', { name: 'التالي', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'تفاصيل خالد السفير' }),
  ).toBeVisible()
  await page.getByRole('searchbox', { name: 'ابحث عن سفير' }).fill('لا نتائج')
  await expect(
    page.getByText('لا يوجد سفراء يطابقون البحث والفلاتر.'),
  ).toBeVisible()
  await page.getByRole('searchbox', { name: 'ابحث عن سفير' }).fill('سارة')
  await page.getByRole('button', { name: 'عرض من ينتظرون ردًا' }).click()
  await expect(page.getByLabel('النشاط', { exact: true })).toHaveValue(
    'needs-reply',
  )
  await expect(
    page.getByRole('button', { name: 'تفاصيل سارة السفيرة' }),
  ).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'تفاصيل سارة السفيرة' }).click()
  const detail = page.getByRole('dialog', { name: 'أداء سارة السفيرة' })
  await expect(detail.getByText('أيام المشاركة في المجتمع')).toBeVisible()
  await expect(detail.getByText('عمليات ملغاة أو مستردة')).toBeVisible()
  await detail.getByRole('link', { name: 'افتح المحادثة' }).click()
  await expect(page).toHaveURL(new RegExp(`tab=inbox&thread=${THREAD}`))
  await expect(page.getByRole('textbox', { name: /اكتب ردّك/ })).toBeVisible()
  expect(errors).toEqual([])
})
