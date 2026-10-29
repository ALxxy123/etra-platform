import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { LAB_TEMPLATES, definitionSchema, publicDefinition, type LabFile, type PublicDefinition } from '@etra/guidance-labs'
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from './fixtures'
import type { Attempt } from '../prototype/pages/labs/labTypes'

// Only API records are synthetic. Worker scripts, WASM, Python stdlib and the
// teaching shell execute the actual exported platform assets and runtime code.
function definition(kind: 'code' | 'sql' | 'linux', files: LabFile[], runtime?: 'javascript' | 'python'): PublicDefinition {
  const template = LAB_TEMPLATES.find(row => row.definition.kind === kind)!.definition
  return publicDefinition(definitionSchema.parse({
    ...template, title: `اختبار تنفيذ فعلي ${runtime ?? kind}`, kind, starterFiles: files,
    ...(runtime ? { runtime } : {}),
  }))
}

async function openAttempt(page: Page, context: BrowserContext, d: PublicDefinition, files: LabFile[]) {
  await signIn(context, 'STUDENT')
  const attempt: Attempt = {
    id: 'runtime-attempt', labId: 'runtime-lab', trackId: 'runtime-track', enrollmentId: 'runtime-enrollment',
    labVersion: 1, definition: d, payload: { files, links: [], notes: '' }, revision: 0, status: 'draft',
    score: null, passed: null, canRequestReview: true, artifactHash: null, review: null, createdAt: new Date().toISOString(),
  }
  await mockApi(context, ({ path }) => {
    if (path === '/guidance-availability') return { available: true }
    if (path === '/guidance-labs/attempts/runtime-attempt') return attempt
    if (path === '/guidance-labs/catalog') return {
      tracks: [{ id: attempt.trackId, title: 'مسار تنفيذ محلي', family: d.family }],
      total: 1, page: 1, pageSize: 12, totalPages: 1, drafts: [],
      labs: [{ id: attempt.labId, trackId: attempt.trackId, version: 1, definition: d }],
    }
    if (path === '/guidance-labs/attempts') return { items: [], total: 0, page: 1, pageSize: 15, totalPages: 0 }
    return undefined
  })
  await page.goto('/student/guidance/labs?attemptId=runtime-attempt')
  await expect(page.getByRole('heading', { name: d.title, exact: true })).toBeVisible()
}

for (const language of ['javascript', 'python'] as const) {
  test(`student ${language} executes actual local code and prints its computed result`, async ({ page, context }, testInfo) => {
    test.setTimeout(90_000)
    const errors = collectPageErrors(page)
    const assetFailures: string[] = []
    const loadedAssets: string[] = []
    page.on('response', response => {
      const pathname = new URL(response.url()).pathname
      if (pathname.startsWith('/labs/runtime/')) {
        loadedAssets.push(pathname)
        if (response.status() >= 400) assetFailures.push(`${response.status()} ${pathname}`)
      }
    })
    const files = language === 'javascript'
      ? [{ name: 'main.js', content: 'console.log("RUNTIME-JS", [6, 7].reduce((total, value) => total * value, 1));' }]
      : [{ name: 'main.py', content: 'import math\nprint("RUNTIME-PYTHON", math.factorial(5) - 78)' }]
    await openAttempt(page, context, definition('code', files, language), files)
    const runtime = page.getByRole('region', { name: 'تشغيل الكود داخل إترا', exact: true })
    await runtime.getByRole('button', { name: '▶ تشغيل داخل إترا', exact: true }).click()
    await expect(runtime.locator('.gl-output')).toHaveText(language === 'javascript' ? 'RUNTIME-JS 42' : 'RUNTIME-PYTHON 42', { timeout: 75_000 })
    await expect(runtime.getByRole('button', { name: '▶ تشغيل داخل إترا', exact: true })).toBeEnabled()
    expect(loadedAssets).toContain('/labs/runtime/code-worker.js')
    if (language === 'python') expect(loadedAssets.some(path => path.includes('pyodide-0.29.3'))).toBe(true)
    expect(assetFailures).toEqual([])
    expect(errors).toEqual([])
    await expectNoHorizontalOverflow(page)
    await runtime.screenshot({ path: `output/guidance-release/runtime-${language}-${testInfo.project.name}.png` })
  })
}

test('student SQLite executes a real SELECT in the local worker and renders the result table', async ({ page, context }, testInfo) => {
  test.setTimeout(60_000)
  const errors = collectPageErrors(page)
  const files = [
    { name: 'schema.sql', content: 'CREATE TABLE runtime_numbers (value INTEGER); INSERT INTO runtime_numbers VALUES (19), (23);' },
    { name: 'answer.sql', content: 'SELECT SUM(value) AS runtime_total FROM runtime_numbers;' },
  ]
  await openAttempt(page, context, definition('sql', files), files)
  const worker = page.waitForResponse(response => new URL(response.url()).pathname === '/labs/sql-worker.js')
  await page.getByRole('button', { name: 'تشغيل SQL محليًا', exact: true }).click()
  expect((await worker).status()).toBe(200)
  const result = page.locator('.gl-experience table')
  await expect(result.getByRole('columnheader', { name: 'runtime_total', exact: true })).toBeVisible({ timeout: 20_000 })
  await expect(result.getByRole('cell', { name: '42', exact: true })).toBeVisible()
  expect(errors).toEqual([])
  await expectNoHorizontalOverflow(page)
  await page.locator('.gl-experience').screenshot({ path: `output/guidance-release/runtime-sqlite-${testInfo.project.name}.png` })
})

test('student Linux teaching shell changes its virtual filesystem and shows its scope', async ({ page, context }, testInfo) => {
  const errors = collectPageErrors(page)
  const files = [{ name: 'readme.txt', content: 'Synthetic local teaching shell fixture.' }]
  await openAttempt(page, context, definition('linux', files), files)
  await expect(page.getByText(/طرفية تعليمية ذات حالة، ليست Bash أو توزيعة Linux كاملة/)).toBeVisible()
  const command = page.getByLabel('أمر لينكس', { exact: true })
  await command.fill('echo RUNTIME-LINUX-42 > runtime.txt')
  await command.press('Enter')
  await command.fill('cat runtime.txt')
  await command.press('Enter')
  await expect(page.locator('.gl-terminal-log')).toContainText(/\nRUNTIME-LINUX-42\n/)
  expect(errors).toEqual([])
  await expectNoHorizontalOverflow(page)
  await page.locator('.gl-experience').screenshot({ path: `output/guidance-release/runtime-linux-training-${testInfo.project.name}.png` })
})
