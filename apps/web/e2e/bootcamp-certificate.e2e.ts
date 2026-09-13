import { expect, test, type Page } from '@playwright/test'
import {
  bootcampFixture,
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
} from './fixtures'

/*
 * خانة «الشهادة» في تفاصيل المعسكر العامة: تظهر حين يقرّها الأدمن وحده.
 *
 * `CERT_SHOTS=<dir>` يحفظ لقطات على ٣٩٠ و٧٦٨ و١٤٤٠ للمراجعة البصرية.
 */

async function shots(page: Page, name: string) {
  const dir = process.env.CERT_SHOTS
  if (!dir) return
  const facts = page.locator('.bootcamp-detail__facts')
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.waitForTimeout(150)
    await expectNoHorizontalOverflow(page)
    await facts.screenshot({ path: `${dir}/${name}-${width}.png` })
  }
}

function withCertificate(hasCertificate: boolean | undefined) {
  const fixture = bootcampFixture()
  return { ...fixture, course: { ...fixture.course, hasCertificate } }
}

test('المعسكر بشهادة إتمام يعرضها بجانب بقية التفاصيل', async ({ context, page }) => {
  const errors = collectPageErrors(page)
  await mockApi(context, (call) =>
    call.path === '/courses/bootcamps/web-bootcamp' ? withCertificate(true) : undefined,
  )
  await page.goto('/bootcamps/web-bootcamp')

  const facts = page.locator('.bootcamp-detail__facts')
  await expect(facts.getByText('الشهادة', { exact: true })).toBeVisible()
  await expect(facts.getByText('يوجد شهادة إتمام معسكر')).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await shots(page, 'certificate-on')
  expect(errors).toEqual([])
})

for (const [label, value] of [
  ['أوقفها الأدمن', false],
  ['استجابة قديمة بلا الحقل', undefined],
] as const) {
  test(`لا خانة شهادة حين ${label}`, async ({ context, page }) => {
    await mockApi(context, (call) =>
      call.path === '/courses/bootcamps/web-bootcamp' ? withCertificate(value) : undefined,
    )
    await page.goto('/bootcamps/web-bootcamp')

    const facts = page.locator('.bootcamp-detail__facts')
    await expect(facts.getByText('المقاعد', { exact: true })).toBeVisible()
    await expect(facts.getByText('يوجد شهادة إتمام معسكر')).toHaveCount(0)
  })
}
