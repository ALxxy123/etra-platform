import { expect, test } from '@playwright/test'
import { ambassadorResponse } from './ambassadorFixtures'
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from './fixtures'

const THREAD = 'ad7f4868-b07d-4451-bac0-b1f270ac90d0'
const COUPON = '5f8d1600-49bc-4f28-8bb5-dd11304cd458'
const DATE = '2026-11-16T12:00:00.000Z'
const AMBASSADOR = {
  userId: 'ambassador-1',
  fullName: 'سارة السفيرة',
  email: 'sara@example.test',
  avatarUrl: null,
  code: 'ETRAA1',
  membership: 'ACTIVE',
}
const EMPTY_CHAT = {
  messages: [],
  hasMore: false,
  lastSeq: 0,
  lastReadSeq: 0,
  canSend: true,
}

test('a live message arriving ahead of its predecessor triggers recovery without duplication', async ({
  page,
  context,
}) => {
  await signIn(context, 'AMBASSADOR')
  const message = (seq: number, body: string) => ({
    id: `message-${seq}`,
    seq,
    body,
    createdAt: DATE,
    mine: false,
    clientMessageId: null,
    official: false,
    state: 'VISIBLE',
    pinned: false,
    replyTo: null,
    sender: {
      kind: 'AMBASSADOR',
      name: AMBASSADOR.fullName,
      avatarUrl: null,
      ref: 'sara',
    },
  })
  const first = message(1, 'رسالة البداية')
  const missed = message(2, 'الرسالة التي وصلت متأخرة')
  const latest = message(3, 'رسالة البث الأخيرة')
  let publish: (() => void) | undefined
  let initialSync = false
  let available = false
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    ws.onMessage((packet) => {
      if (String(packet).startsWith('40'))
        ws.send('40{"sid":"ambassador-chat-fixture"}')
    })
    ws.send(
      '0{"sid":"ambassador-chat-engine","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    )
    publish = () =>
      ws.send(
        `42${JSON.stringify(['ambassador-chat:message', { scope: 'group', message: latest }])}`,
      )
  })
  await mockApi(context, (call) => {
    if (call.path !== '/ambassadors/chat/group/messages')
      return ambassadorResponse(call.path, call.method)
    const after = new URL(call.request.url()).searchParams.get('after')
    if (after === null) return { ...EMPTY_CHAT, messages: [first], lastSeq: 1 }
    if (!available) initialSync = true
    return {
      ...EMPTY_CHAT,
      messages: available && after === '1' ? [missed, latest] : [],
      lastSeq: available ? 3 : 1,
    }
  })

  await page.goto('/ambassador/community')
  await expect(page.getByText(first.body)).toBeVisible()
  await expect.poll(() => Boolean(publish) && initialSync).toBe(true)
  available = true
  publish?.()
  await expect(page.getByText(missed.body, { exact: true })).toBeVisible()
  await expect(page.getByText(latest.body, { exact: true })).toHaveCount(1)
})

test('returning to a large backlog opens at the saved reading position', async ({
  page,
  context,
}) => {
  await signIn(context, 'AMBASSADOR')
  const messages = Array.from({ length: 110 }, (_, index) => ({
    id: `history-${index + 1}`,
    seq: index + 1,
    body: `رسالة محفوظة ${index + 1}`,
    createdAt: DATE,
    mine: false,
    clientMessageId: null,
    official: false,
    pinned: false,
    state: 'VISIBLE',
    replyTo: null,
    sender: {
      kind: 'AMBASSADOR',
      name: AMBASSADOR.fullName,
      avatarUrl: null,
      ref: 'sara',
    },
  }))
  const calls = await mockApi(context, (call) => {
    if (call.path !== '/ambassadors/chat/group/messages')
      return ambassadorResponse(call.path, call.method)
    const params = new URL(call.request.url()).searchParams
    const after = params.get('after')
    const before = params.get('before')
    const result =
      after === null
        ? messages
            .slice(0, before === null ? messages.length : Number(before) - 1)
            .slice(-40)
        : messages.slice(Number(after), Number(after) + 40)
    return {
      ...EMPTY_CHAT,
      messages: result,
      hasMore: true,
      lastSeq: 110,
      lastReadSeq: 15,
    }
  })

  await page.goto('/ambassador/community')
  const firstUnread = page.getByText('رسالة محفوظة 16', { exact: true })
  await expect(firstUnread).toBeInViewport()
  expect(
    calls.some(
      ({ path, request }) =>
        path === '/ambassadors/chat/group/messages' &&
        new URL(request.url()).searchParams.get('after') === '15',
    ),
  ).toBe(true)
  expect(
    calls.some(({ path }) => path === '/ambassadors/chat/group/read'),
  ).toBe(false)
})

test('a failed message can be retried with the same request key', async ({
  page,
  context,
}) => {
  await signIn(context, 'AMBASSADOR')
  const path = '/ambassadors/chat/group/messages'
  const attempted: string[] = []
  await mockApi(context, (call) =>
    call.path === path
      ? EMPTY_CHAT
      : ambassadorResponse(call.path, call.method),
  )
  await context.route(`**/api${path}`, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()
    const { body, clientMessageId } = route.request().postDataJSON() as {
      body: string
      clientMessageId: string
    }
    attempted.push(clientMessageId)
    if (attempted.length === 1) return route.abort('failed')
    await route.fulfill({
      json: {
        success: true,
        data: {
          id: 'persisted-message',
          seq: 1,
          body,
          createdAt: DATE,
          clientMessageId,
          mine: true,
          official: false,
          pinned: false,
          state: 'VISIBLE',
          replyTo: null,
          sender: {
            kind: 'AMBASSADOR',
            name: AMBASSADOR.fullName,
            avatarUrl: null,
            ref: 'sara',
          },
        },
      },
    })
  })

  await page.goto('/ambassador/community')
  await page
    .getByRole('textbox', { name: /اكتب رسالة لمجتمع السفراء/ })
    .fill('رسالة بعد عودة الاتصال')
  await page.getByRole('button', { name: 'إرسال', exact: true }).click()
  await page.getByRole('button', { name: 'أعد الإرسال' }).click()
  await expect(page.getByRole('button', { name: 'أعد الإرسال' })).toHaveCount(0)
  await expect(
    page.getByText('رسالة بعد عودة الاتصال', { exact: true }),
  ).toHaveCount(1)
  expect(attempted[0]).toBeTruthy()
  expect(attempted).toEqual([attempted[0], attempted[0]])
})

test('admin posts an official announcement and opens a private thread from notifications', async ({
  page,
  context,
}) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const group = '/ambassadors/admin/chat/group'
  const inbox = '/ambassadors/admin/chat/inbox'
  let resolved = false
  const calls = await mockApi(context, ({ path, method, body }) => {
    if (path === '/notifications')
      return {
        items: [
          {
            id: 'notification-1',
            title: 'رسالة جديدة من سفير',
            message: 'سارة أرسلت رسالة إلى الإدارة.',
            type: 'SYSTEM',
            readAt: null,
            createdAt: DATE,
            data: {
              kind: 'ambassador-chat',
              scope: 'direct',
              threadId: THREAD,
            },
          },
        ],
      }
    if (path === '/ambassadors/admin/chat/counts')
      return { needsReply: 1, openReports: 0 }
    if (path === inbox)
      return {
        items: [
          {
            threadId: THREAD,
            ambassador: AMBASSADOR,
            unread: 1,
            needsReply: !resolved,
            resolvedAt: resolved ? DATE : null,
            lastMessageAt: DATE,
            lastMessage: {
              excerpt: 'أحتاج مساعدة',
              createdAt: DATE,
              fromAmbassador: true,
              senderName: AMBASSADOR.fullName,
            },
          },
        ],
        total: 1,
        page: 1,
        totalPages: 1,
        counts: { unreadThreads: 1, needsReply: Number(!resolved) },
      }
    if (path === `${inbox}/${THREAD}/resolve`) {
      resolved = true
      return { threadId: THREAD, resolved }
    }
    if (
      path === `${group}/messages` ||
      path === `${inbox}/${THREAD}/messages`
    ) {
      if (method === 'GET')
        return {
          ...EMPTY_CHAT,
          ambassador: AMBASSADOR,
          resolvedAt: resolved ? DATE : null,
        }
      if (method === 'POST') {
        const sent = body as {
          body: string
          clientMessageId: string
          asOfficial?: boolean
        }
        return {
          id: `${path}-message`,
          seq: 1,
          createdAt: DATE,
          body: sent.body,
          mine: true,
          clientMessageId: sent.clientMessageId,
          official: Boolean(sent.asOfficial),
          state: 'VISIBLE',
          pinned: false,
          replyTo: null,
          sender: {
            kind: sent.asOfficial ? 'OFFICIAL' : 'ADMIN',
            name: sent.asOfficial ? 'إترا | ETRA' : 'إدارة إترا',
            avatarUrl: null,
            ref: 'staff',
          },
        }
      }
    }
    return undefined
  })

  await page.goto('/admin/ambassadors')
  await page.getByRole('button', { name: 'إشراف المجتمع' }).click()
  await expect(page.getByText('لا بلاغات مفتوحة.')).toBeVisible()
  await page.getByRole('radio', { name: 'باسم إترا | ETRA' }).click()
  await page
    .getByRole('textbox', { name: /اكتب رسالة أو إعلاناً/ })
    .fill('إعلان من فريق إترا')
  await page.getByRole('button', { name: 'إرسال', exact: true }).click()
  await expect
    .poll(
      () =>
        calls.find(
          (call) => call.path === `${group}/messages` && call.method === 'POST',
        )?.body,
    )
    .toMatchObject({ body: 'إعلان من فريق إترا', asOfficial: true })
  await expectNoHorizontalOverflow(page)

  await page.goto('/admin/notifications')
  await page.getByRole('link', { name: /رسالة جديدة من سفير/ }).click()
  await expect(page).toHaveURL(new RegExp(`tab=inbox&thread=${THREAD}`))
  await page
    .getByRole('textbox', { name: /اكتب ردّك/ })
    .fill('تفضلي، كيف نساعدك؟')
  await page.getByRole('button', { name: 'إرسال', exact: true }).click()
  await expect
    .poll(
      () =>
        calls.find(
          (call) =>
            call.path === `${inbox}/${THREAD}/messages` &&
            call.method === 'POST',
        )?.body,
    )
    .toMatchObject({ body: 'تفضلي، كيف نساعدك؟' })
  await page.getByRole('button', { name: 'تمّت المعالجة' }).click()
  await expect(page.getByRole('button', { name: 'إعادة فتح' })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('admin can reach the composer and reply at the end of a long community chat', async ({
  page,
  context,
  isMobile,
}) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const group = '/ambassadors/admin/chat/group/messages'
  const messages = Array.from({ length: 32 }, (_, index) => ({
    id: `community-${index + 1}`,
    seq: index + 1,
    body: `نقاش السفراء ${index + 1}`,
    createdAt: DATE,
    mine: false,
    clientMessageId: null,
    official: false,
    state: 'VISIBLE',
    pinned: false,
    replyTo: null,
    sender: {
      kind: 'AMBASSADOR',
      name: AMBASSADOR.fullName,
      avatarUrl: null,
      ref: 'sara',
      userId: AMBASSADOR.userId,
    },
  }))
  const latest = messages[messages.length - 1]!
  let pinned = false
  const calls = await mockApi(context, ({ path, method, body, request }) => {
    if (path === `/ambassadors/admin/chat/messages/${latest.id}/pin`) {
      pinned = true
      return { pinned }
    }
    if (path !== group) return undefined
    if (method === 'POST') {
      const sent = body as { body: string; clientMessageId: string }
      return {
        ...latest,
        ...sent,
        id: 'admin-reply',
        seq: latest.seq + 1,
        mine: true,
        replyTo: { id: latest.id, senderName: latest.sender.name, excerpt: latest.body },
        sender: { kind: 'ADMIN', name: 'مشرف إترا', ref: 'staff', avatarUrl: null },
      }
    }
    const params = new URL(request.url()).searchParams
    return {
      ...EMPTY_CHAT,
      messages: params.has('search') ? [latest] : params.has('after') ? [] : messages,
      lastSeq: latest.seq,
      lastReadSeq: latest.seq,
      pinned: pinned ? [{ ...latest, pinned }] : [],
    }
  })

  await page.goto('/admin/ambassadors?tab=community')
  const panel = page.getByRole('region', { name: 'مجتمع سفراء إترا' })
  const history = panel.getByRole('log')
  const composer = panel.getByRole('textbox', { name: /اكتب رسالة أو إعلاناً/ })
  const send = panel.getByRole('button', { name: 'إرسال', exact: true })
  const options = history.getByRole('article', { name: /سارة السفيرة/ }).last().getByRole('button', { name: 'خيارات الرسالة' })

  await expect(history.getByText(latest.body, { exact: true })).toBeInViewport()
  await panel.scrollIntoViewIfNeeded()
  await expect(composer).toBeInViewport({ ratio: 0.95 })
  await expect(send).toBeInViewport({ ratio: 0.95 })
  expect(await panel.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(2)
  await expect(history.getByText(messages[0]!.body, { exact: true })).not.toBeInViewport()

  if (!isMobile) await options.hover()
  await options.click()
  const menu = panel.getByRole('menu', { name: 'خيارات الرسالة' })
  const reply = menu.getByRole('menuitem', { name: 'رد', exact: true })
  await expect(reply).toBeFocused()
  await expect(menu.getByRole('menuitem', { name: 'تقييد الكاتب مؤقتاً' })).toBeInViewport({ ratio: 0.95 })
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(options).toBeFocused()

  await options.click()
  await reply.click()
  await expect(composer).toBeFocused()
  await expect(panel.getByText('رد على سارة السفيرة')).toBeInViewport()
  await expect(send).toBeInViewport({ ratio: 0.95 })
  await composer.fill('شكرًا على مشاركتك')
  await send.click()
  await expect.poll(() => calls.find(({ path, method }) => path === group && method === 'POST')?.body)
    .toMatchObject({ body: 'شكرًا على مشاركتك', replyToId: latest.id })
  await expect(history.getByText('شكرًا على مشاركتك', { exact: true })).toBeInViewport()

  if (!isMobile) await options.hover()
  await options.click()
  await menu.getByRole('menuitem', { name: 'تثبيت الرسالة' }).click()
  await panel.getByText('رسالة مثبّتة', { exact: true }).click()
  await expect(panel.locator('details[open]')).toBeVisible()
  if (isMobile) await page.setViewportSize({ width: 320, height: 600 })
  await composer.fill('سطر من مسودة طويلة\n'.repeat(10))
  expect(await panel.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(2)
  await send.evaluate((element) => element.scrollIntoView({ block: 'end', behavior: 'instant' }))
  await expect(composer).toBeInViewport({ ratio: 0.95 })
  await expect(send).toBeInViewport({ ratio: 0.95 })
  await expectNoHorizontalOverflow(page)

  await page.getByRole('searchbox', { name: 'ابحث في رسائل المجموعة' }).fill(latest.body)
  await page.getByRole('button', { name: 'بحث', exact: true }).click()
  await expect(page.getByRole('region', { name: 'نتائج البحث' }).getByText(latest.body, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'عودة للمحادثة' }).click()
  await expect(composer).toBeVisible()
  expect(errors).toEqual([])
})

test('admin searches and edits a personal discount and can read its audit history', async ({
  page,
  context,
}) => {
  await signIn(context, 'ADMIN')
  const errors = collectPageErrors(page)
  const base = '/ambassadors/admin/personal-discounts'
  const policy = {
    enabled: true,
    percent: 25,
    maxUses: 0,
    combineWithStudentDiscount: false,
  }
  let coupon = {
    id: COUPON,
    code: 'ETRA-AMB-EXAMPLE1',
    percent: 25,
    isActive: true,
    status: 'ACTIVE',
    statusText: 'فعّال',
    scope: 'ALL',
    maxUses: null,
    expiresAt: null,
    courseIds: [],
    ambassador: AMBASSADOR,
    uses: 1,
    totalDiscount: 100,
    unauthorizedAttempts: 1,
  }
  const calls = await mockApi(context, ({ path, method, body, request }) => {
    if (path === base)
      return { items: [coupon], policy, missing: 1, page: 1, totalPages: 1 }
    if (path === `${base}/sync`) return { created: 1 }
    if (path === '/ambassadors/admin/audit') {
      const scope = new URL(request.url()).searchParams.get('scope')
      return {
        items: [
          {
            id: 'audit-1',
            action:
              scope === 'discount'
                ? 'discount.policy_updated'
                : 'membership.suspended',
            createdAt: DATE,
            metadata: { reason: 'مراجعة البرنامج' },
            actor: { fullName: 'مشرف إترا' },
            target:
              scope === 'membership' ? { fullName: AMBASSADOR.fullName } : null,
          },
        ],
        page: 1,
        totalPages: 1,
      }
    }
    if (path === `${base}/${COUPON}`) {
      if (method === 'PATCH') {
        coupon = {
          ...coupon,
          ...(body as Partial<typeof coupon>),
          status: 'DISABLED',
          statusText: 'معطّل من الإدارة',
        }
        return { changed: true }
      }
      return {
        redemptions: [],
        events: [
          {
            id: 'event-1',
            action: 'discount.unauthorized_attempt',
            createdAt: DATE,
            metadata: null,
            actor: { fullName: 'حساب آخر' },
            target: { fullName: AMBASSADOR.fullName },
          },
        ],
      }
    }
    return undefined
  })

  await page.goto('/admin/ambassadors?tab=discounts')
  await expect(page.getByText(coupon.code)).toBeVisible()
  await page
    .getByRole('searchbox', { name: 'البحث عن كود أو سفير' })
    .fill('سارة')
  await expect
    .poll(() =>
      calls.some(
        (call) =>
          call.path === base &&
          new URL(call.request.url()).searchParams.get('search') === 'سارة',
      ),
    )
    .toBe(true)
  await page.getByRole('button', { name: 'السجل', exact: true }).click()
  await expect(
    page.getByRole('dialog').getByText('محاولة استعمال غير مصرّح بها'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'إغلاق', exact: true }).click()
  await page.getByRole('button', { name: 'تعديل', exact: true }).click()
  await page.getByLabel('الكود مفعّل').uncheck()
  await page.getByLabel('سبب التعديل').fill('طلب إيقاف مؤقت')
  await page.getByRole('button', { name: 'حفظ', exact: true }).click()
  await expect(page.getByText('معطّل من الإدارة')).toBeVisible()
  await page.getByRole('button', { name: 'مزامنة الأكواد' }).click()
  await expect(page.getByText(/الأكواد الصادرة في هذه المزامنة/)).toBeVisible()
  await page.getByRole('button', { name: 'سجل البرنامج', exact: true }).click()
  await expect(page.getByText('إيقاف عضوية', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'الخصومات', exact: true }).click()
  await expect(
    page.getByText('تعديل سياسة الخصم', { exact: true }),
  ).toBeVisible()
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('a suspended student ambassador can open the private channel and read financial history', async ({
  page,
  context,
}) => {
  await signIn(context, 'STUDENT')
  const errors = collectPageErrors(page)
  await mockApi(context, (call) => {
    if (call.path === '/notifications')
      return {
        items: [
          {
            id: 'reply-1',
            title: 'رد جديد من إدارة إترا',
            message: 'وصلك رد',
            type: 'SYSTEM',
            createdAt: DATE,
            data: { kind: 'ambassador-chat', scope: 'direct' },
          },
        ],
      }
    if (call.path === '/ambassadors/me')
      return {
        isAmbassador: false,
        suspended: true,
        programOpen: true,
        application: null,
      }
    if (call.path === '/ambassadors/chat/direct/messages') return EMPTY_CHAT
    return ambassadorResponse(call.path, call.method)
  })
  await page.goto('/student/notifications')
  await page.getByRole('link', { name: /رد جديد من إدارة إترا/ }).click()
  await expect(page).toHaveURL(/student\/ambassador\?section=contact/)
  await expect(
    page.getByRole('textbox', { name: /اكتب رسالتك لإدارة إترا/ }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'مجتمع السفراء' })).toHaveCount(
    0,
  )
  await page.getByRole('button', { name: 'اعرض سجل العمولات والصرف' }).click()
  await expect(
    page.getByRole('heading', { name: 'العمولات الشهرية' }),
  ).toBeVisible()
  await expect(page.getByText('TRX-2026-0912')).toBeVisible()
  await expect(page.getByRole('button', { name: /اطلب صرف/ })).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  expect(errors).toEqual([])
})

test('an active ambassador sees recent alerts and can copy their own gift code', async ({
  page,
  context,
}) => {
  await signIn(context, 'AMBASSADOR')
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (value: string) =>
          sessionStorage.setItem('test-clipboard', value),
      },
    })
  })
  const code = 'ETRA-AMB-EXAMPLE1'
  const calls = await mockApi(context, (call) => {
    if (call.path === '/notifications')
      return {
        items: [
          {
            id: 'alert-1',
            title: 'إعلان جديد من إترا',
            createdAt: DATE,
            isRead: false,
          },
        ],
      }
    if (call.path === '/ambassadors/personal-discount')
      return {
        code,
        percent: 25,
        status: 'ACTIVE',
        statusText: 'فعّال',
        usable: true,
        uses: 0,
        maxUses: null,
        totalSaved: 0,
        expiresAt: null,
        terms: ['الكود صالح لصاحبه'],
      }
    return ambassadorResponse(call.path, call.method)
  })
  await page.goto('/admin/ambassadors?tab=audit')
  await expect(page).toHaveURL(/\/ambassador$/)
  expect(calls.some(({ path }) => path.startsWith('/ambassadors/admin'))).toBe(
    false,
  )
  await expect(
    page
      .getByRole('region', { name: 'آخر التنبيهات' })
      .getByText('إعلان جديد من إترا'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'نسخ كود الخصم' }).click()
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('test-clipboard')))
    .toBe(code)
  await page.getByRole('button', { name: 'شروط الاستخدام' }).click()
  await expect(page).toHaveURL(/\/ambassador\/discount$/)
  await expect(page.getByText('الكود صالح لصاحبه')).toBeVisible()
  await expectNoHorizontalOverflow(page)
})
