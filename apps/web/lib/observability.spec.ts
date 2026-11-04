import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'

const sentry = vi.hoisted(() => ({
  init: vi.fn(),
  setUser: vi.fn(),
  setTag: vi.fn(),
  captureException: vi.fn(),
  browserTracingIntegration: vi.fn(() => ({ name: 'tracing' })),
}))
// يُنفَّذ المصنع عند أول `import()` فقط — فعدّاده يثبت أن المكتبة لم تُجلب.
const loads = vi.hoisted(() => ({ sentry: 0 }))
vi.mock('@sentry/react', () => {
  loads.sentry += 1
  return sentry
})

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); vi.clearAllMocks(); loads.sentry = 0 })

describe('error monitoring without a DSN', () => {
  it('never loads @sentry/react and does nothing', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '')
    vi.stubGlobal('window', {})
    const monitoring = await import('./observability')
    monitoring.initErrorMonitoring()
    monitoring.identifyForMonitoring({ id: 'u-1', role: 'ADMIN' })
    monitoring.identifyForMonitoring(null)
    monitoring.captureRenderError(new Error('boom'), { componentStack: '\n at X' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(monitoring.errorMonitoringEnabled).toBe(false)
    expect(loads.sentry).toBe(0)
    expect(sentry.init).not.toHaveBeenCalled()
    expect(sentry.captureException).not.toHaveBeenCalled()
  })
})

describe('error monitoring with a DSN', () => {
  it('initialises privately, then identifies and reports render errors in order', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@o0.ingest.example/1')
    vi.stubGlobal('window', {})
    const order: string[] = []
    sentry.init.mockImplementation(() => { order.push('init') })
    sentry.setUser.mockImplementation(() => { order.push('setUser') })
    sentry.captureException.mockImplementation(() => { order.push('capture') })
    const monitoring = await import('./observability')
    monitoring.initErrorMonitoring()
    monitoring.identifyForMonitoring({ id: 'u-1', role: 'ADMIN' })
    const failure = new Error('boom')
    monitoring.captureRenderError(failure, { componentStack: '\n at Page' })
    await vi.waitFor(() => expect(order).toHaveLength(3))
    expect(order).toEqual(['init', 'setUser', 'capture'])
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({
      dataCollection: expect.objectContaining({ userInfo: false, cookies: false, httpBodies: [] }),
      dsn: 'https://public@o0.ingest.example/1',
    }))
    expect(sentry.init).toHaveBeenCalledWith(expect.objectContaining({
      dataCollection: expect.objectContaining({ urlQueryParams: { deny: expect.arrayContaining(['token', 'jwt', 'api_key', 'apikey']) } }),
    }))
    // المعرّف فقط — لا بريد ولا اسم.
    expect(sentry.setUser).toHaveBeenCalledWith({ id: 'u-1' })
    expect(sentry.setTag).toHaveBeenCalledWith('role', 'ADMIN')
    expect(sentry.captureException).toHaveBeenCalledWith(failure, { contexts: { react: { componentStack: '\n at Page' } } })
  })

  it('never lets a failed library load escape', async () => {
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@o0.ingest.example/1')
    vi.stubGlobal('window', {})
    sentry.init.mockImplementation(() => { throw new Error('blocked by an extension') })
    const monitoring = await import('./observability')
    expect(() => monitoring.initErrorMonitoring()).not.toThrow()
    expect(() => monitoring.captureRenderError(new Error('x'), { componentStack: '' })).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
})

/*
 * حارس الحزمة الأولى. المكتبتان تُحمَّلان بـ`import()` ولا تُستوردان استيراداً
 * ثابتاً من أي ملف: استيراد ثابت واحد (حتى لو لحاجز أخطاء) يُدخلهما في الحزمة
 * الأولى لكل زائر فيعود ~١١٤KB مضغوطة من JavaScript ميّت — والمراقبة
 * والتحليلات معطّلتان في الإنتاج أصلاً (لا مفاتيح في البناء).
 */
describe('first-load bundle guard', () => {
  const webRoot = fileURLToPath(new URL('..', import.meta.url))
  const SKIP = new Set(['node_modules', '.next', 'out', 'e2e'])

  function sourceFiles(dir: string): string[] {
    const found: string[] = []
    for (const entry of readdirSync(dir)) {
      if (SKIP.has(entry)) continue
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) found.push(...sourceFiles(full))
      else if (/\.(ts|tsx)$/.test(entry) && !/\.(spec|test)\.tsx?$/.test(entry)) found.push(full)
    }
    return found
  }

  it.each(['@sentry/react', 'posthog-js'])('imports %s only with import type or import()', (pkg) => {
    const offenders: string[] = []
    // `import x from 'pkg'` / `import * as x from 'pkg'` / `import 'pkg'` / `export … from 'pkg'`
    const staticImport = new RegExp(`(?:^|\\n)\\s*(?:import|export)(?!\\s+type\\b)[^;\\n]*?from\\s*['"]${pkg}['"]|(?:^|\\n)\\s*import\\s*['"]${pkg}['"]`)
    for (const file of sourceFiles(webRoot)) {
      if (staticImport.test(readFileSync(file, 'utf8'))) offenders.push(relative(webRoot, file).split(sep).join('/'))
    }
    expect(offenders).toEqual([])
  })
})
