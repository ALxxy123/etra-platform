import { expect, test } from '@playwright/test'
import { bootcampFixture, mockApi } from './fixtures'

const VIEWPORTS = [
  { width: 1440, height: 900, name: 'desktop' },
  { width: 1366, height: 768, name: 'laptop' },
  { width: 390, height: 844, name: 'mobile' },
] as const

function cardsFixture() {
  return Array.from({ length: 8 }, (_, index) =>
    bootcampFixture({
      course: {
        ...bootcampFixture().course,
        id: `11111111-1111-4111-8111-11111111111${index}`,
        slug: `layout-card-${index}`,
        title: index === 1 ? 'عنوان طويل لاختبار ثبات ارتفاع بطاقة المنتج وتوزيع النص' : `معسكر اختبار ${index + 1}`,
        shortDescription: index === 1 ? 'وصف طويل لاختبار قص النص وعدم تغيير أبعاد البطاقة أثناء التفاعل.' : 'وصف مختصر لاختبار بطاقة المنتج.',
        thumbnailUrl: '/logo-ETRA.png',
        price: 180 + index * 20,
        compareAtPrice: index % 2 === 0 ? 400 : null,
      },
      seatsLeft: index === 2 ? 3 : 12,
    }),
  )
}

function snapshot(locator: import('@playwright/test').Locator) {
  return locator.evaluate((element) => {
    const layoutElement = element as HTMLElement
    const rect = element.getBoundingClientRect()
    return {
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      offsetWidth: layoutElement.offsetWidth,
      offsetHeight: layoutElement.offsetHeight,
      offsetLeft: layoutElement.offsetLeft,
      offsetTop: layoutElement.offsetTop,
    }
  })
}

test('product rail hover keeps card and neighbor layout stable', async ({ page, context }) => {
  await mockApi(context, ({ path }) => (path === '/courses/bootcamps' ? cardsFixture() : undefined))

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport)
    await page.goto('/bootcamps')

    const rail = page.locator('.camp-grid--rail')
    const cards = rail.locator('[data-catalogue-card]')
    await expect(cards).toHaveCount(8)

    const cardA = cards.nth(0)
    const cardB = cards.nth(1)
    const cardC = cards.nth(2)
    const before = {
      a: await snapshot(cardA),
      b: await snapshot(cardB),
      c: await snapshot(cardC),
      rail: await rail.evaluate((element) => ({
        rect: (() => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y } })(),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      offsetHeight: (element as HTMLElement).offsetHeight,
      })),
    }

    await cardB.hover()
    await page.waitForTimeout(300)

    const toggle = cardB.getByRole('button', { name: 'عرض البطاقة' })
    await toggle.click()
    await expect(cardB.getByRole('button', { name: 'تصغير البطاقة' })).toHaveAttribute('aria-expanded', 'true')
    await cardB.getByRole('button', { name: 'تصغير البطاقة' }).click()
    await expect(cardB.getByRole('button', { name: 'عرض البطاقة' })).toHaveAttribute('aria-expanded', 'false')

    const after = {
      a: await snapshot(cardA),
      b: await snapshot(cardB),
      c: await snapshot(cardC),
      rail: await rail.evaluate((element) => ({
        rect: (() => { const rect = element.getBoundingClientRect(); return { x: rect.x, y: rect.y } })(),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        offsetHeight: (element as HTMLElement).offsetHeight,
      })),
    }

    expect(after.b.offsetWidth, `${viewport.name}: Card B layout width`).toBe(before.b.offsetWidth)
    expect(after.b.offsetHeight, `${viewport.name}: Card B layout height`).toBe(before.b.offsetHeight)
    expect(Math.abs(after.a.offsetLeft - before.a.offsetLeft), `${viewport.name}: Card A moved`).toBeLessThanOrEqual(1)
    expect(Math.abs(after.a.offsetTop - before.a.offsetTop), `${viewport.name}: Card A moved vertically`).toBeLessThanOrEqual(1)
    expect(Math.abs(after.c.offsetLeft - before.c.offsetLeft), `${viewport.name}: Card C moved`).toBeLessThanOrEqual(1)
    expect(Math.abs(after.c.offsetTop - before.c.offsetTop), `${viewport.name}: Card C moved vertically`).toBeLessThanOrEqual(1)
    expect(after.a.offsetWidth).toBe(before.a.offsetWidth)
    expect(after.c.offsetWidth).toBe(before.c.offsetWidth)
    expect({ scrollWidth: after.rail.scrollWidth, clientWidth: after.rail.clientWidth, offsetHeight: after.rail.offsetHeight })
      .toEqual({ scrollWidth: before.rail.scrollWidth, clientWidth: before.rail.clientWidth, offsetHeight: before.rail.offsetHeight })

    for (const index of [0, 1, 2, 3, 4, 3, 2, 1]) {
      await cards.nth(index).hover()
    }
    expect(await rail.evaluate((element) => ({ scrollWidth: element.scrollWidth, offsetHeight: (element as HTMLElement).offsetHeight }))).toEqual({
      scrollWidth: before.rail.scrollWidth,
      offsetHeight: before.rail.offsetHeight,
    })

    await cardB.locator('a').first().focus()
    const focused = await snapshot(cardB)
    expect(focused.offsetWidth).toBe(before.b.offsetWidth)
    expect(focused.offsetHeight).toBe(before.b.offsetHeight)

    if (viewport.name === 'mobile') {
      await expect(page.locator('body')).toHaveCSS('overflow-x', 'visible')
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    }
  }
})
