import { expect, test } from '@playwright/test'
import { mockApi, signIn, waitForCall } from './fixtures'

const PAYMENT_ID = 'aa8752c8-12e0-4b28-9f62-82667ff1cc04'

test('valid callback UUID synchronizes only its payment', async ({ page, context }) => {
  await signIn(context, 'STUDENT')
  const calls = await mockApi(context, ({ path }) => path === `/payments/mine/${PAYMENT_ID}/sync` ? { id: PAYMENT_ID, status: 'PAID' } : undefined)
  await page.goto(`/payment/callback?gateway=tabby&paymentId=${PAYMENT_ID}`)
  await expect(page.getByRole('heading', { name: 'تم تأكيد الدفع' })).toBeVisible()
  await waitForCall(calls, 'POST', `/payments/mine/${PAYMENT_ID}/sync`)
})

for (const paymentId of [`../../partners/${PAYMENT_ID}/archive?ignore=`, `..\\..\\partners\\${PAYMENT_ID}\\archive?ignore=`, `${PAYMENT_ID}/sync`, `${PAYMENT_ID}?ignore=`, 'invalid']) {
  test(`rejects callback path injection ${paymentId}`, async ({ page, context }) => {
    await signIn(context, 'STUDENT')
    const calls = await mockApi(context, () => undefined)
    await page.clock.install()
    await page.goto(`/payment/callback?gateway=tabby&outcome=cancel&paymentId=${encodeURIComponent(paymentId)}`)
    await expect(page.getByRole('heading', { name: 'تعذّر تأكيد حالة الدفع الآن' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'إعادة التحقق' })).toHaveCount(0)
    await page.clock.fastForward(100_000)
    expect(calls.filter(({ path }) => path.startsWith('/payments/mine') || path.startsWith('/partners'))).toEqual([])
  })
}
