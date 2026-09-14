import { pathToFileURL } from 'node:url'

const REQUIRED_SECURITY_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
]

/** مصادر تُبطل الغرض من CSP وتُبلغ عنها OWASP ZAP كـ«Wildcard Directive». */
const WILDCARD_SOURCES = new Set(['*', 'https:', 'http:', 'wss:', 'ws:', 'data:*'])

export function inspectHeaders(headers) {
  return REQUIRED_SECURITY_HEADERS.filter((name) => !headers.get(name))
}

export function parseCsp(value) {
  return Object.fromEntries(
    String(value ?? '')
      .split(';')
      .map((directive) => directive.trim())
      .filter(Boolean)
      .map((directive) => {
        const [name, ...sources] = directive.split(/\s+/)
        return [name.toLowerCase(), sources]
      }),
  )
}

/**
 * يُثبّت المكاسب الأمنية بعد إصلاح تنبيهات ZAP: بلا سكربتات داخلية، بلا eval،
 * وبلا مصدر فضفاض في أي توجيه. أي تراجع مستقبلي يسقط النشر بدل أن يمرّ صامتاً.
 */
export function inspectCsp(value) {
  if (!value) return ['missing Content-Security-Policy']
  const directives = parseCsp(value)
  const problems = []
  const script = directives['script-src'] ?? directives['default-src'] ?? []

  if (script.includes("'unsafe-inline'")) {
    problems.push("script-src allows 'unsafe-inline'")
  }
  if (script.includes("'unsafe-eval'")) {
    problems.push("script-src allows 'unsafe-eval'")
  }
  for (const [name, sources] of Object.entries(directives)) {
    for (const source of sources) {
      if (WILDCARD_SOURCES.has(source)) {
        problems.push(`${name} allows the wildcard source "${source}"`)
      }
    }
  }
  for (const [name, expected] of [
    ['object-src', "'none'"],
    ['base-uri', "'self'"],
    ['frame-ancestors', "'none'"],
    ['form-action', "'self'"],
  ]) {
    if (!directives[name]?.includes(expected)) {
      problems.push(`${name} is not ${expected}`)
    }
  }
  return problems
}

/** استجابة الـAPI لا يجوز أن تستقرّ في كاش مشترك. */
export function inspectCacheControl(headers) {
  const value = headers.get('cache-control')
  if (!value) return ['missing Cache-Control']
  return value.includes('no-store') ? [] : [`Cache-Control is "${value}", expected no-store`]
}

/** أصل غير مصرَّح به يجب ألّا يتلقّى أي ترويسة سماح. */
export function inspectCors(headers) {
  const problems = []
  const origin = headers.get('access-control-allow-origin')
  if (origin) {
    problems.push(`unauthorized origin received Access-Control-Allow-Origin: ${origin}`)
  }
  if (headers.get('access-control-allow-credentials')) {
    problems.push('unauthorized origin received Access-Control-Allow-Credentials')
  }
  return problems
}

const COMMIT = /^[0-9a-f]{7,40}$/i

/** هاشان لكوميت واحد — كامل أو مختصر (٧ أحرف فأكثر)، بلا حساسية لحالة الأحرف. */
export function sameCommit(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  if (!COMMIT.test(a) || !COMMIT.test(b)) return false
  const [x, y] = [a.toLowerCase(), b.toLowerCase()]
  return x.startsWith(y) || y.startsWith(x)
}

/**
 * «أيّ كود يعمل الآن؟» — `status: done` من CranL وانخفاض `uptime` لا يثبتان
 * ذلك: رُصد مرتين أن الحاوية تُعاد بصورة البناء السابق. الكوميت الذي يختمه
 * البناء في `/api/health` هو الإثبات الوحيد.
 */
export function inspectBuild(health, expectCommit) {
  if (!expectCommit) return []
  if (!health?.commit) return ['health reports no commit — cannot prove which build is live']
  if (sameCommit(health.commit, expectCommit)) return []
  return [
    `serving commit ${String(health.commit).slice(0, 7)}, expected ${String(expectCommit).slice(0, 7)} — the deploy did not reach production`,
  ]
}

async function readJson(response, label) {
  if (!response.ok) throw new Error(`${label}: HTTP ${response.status}`)
  try {
    return await response.json()
  } catch {
    throw new Error(`${label}: invalid JSON response`)
  }
}

function envelopeData(body, label) {
  if (!body || body.success !== true || !body.data) {
    throw new Error(`${label}: invalid success envelope`)
  }
  return body.data
}

async function publicTotal(baseUrl, path, label, request) {
  const response = await request(`${baseUrl}${path}`, {
    headers: { accept: 'application/json' },
    redirect: 'follow',
  })
  const missingHeaders = inspectHeaders(response.headers)
  if (missingHeaders.length) {
    throw new Error(`${label}: missing security headers: ${missingHeaders.join(', ')}`)
  }
  const cspProblems = inspectCsp(response.headers.get('content-security-policy'))
  if (cspProblems.length) {
    throw new Error(`${label}: weak CSP: ${cspProblems.join('; ')}`)
  }
  const cacheProblems = inspectCacheControl(response.headers)
  if (cacheProblems.length) {
    throw new Error(`${label}: ${cacheProblems.join('; ')}`)
  }
  const data = envelopeData(await readJson(response, label), label)
  if (!Number.isFinite(data.total) || data.total < 0) {
    throw new Error(`${label}: invalid total`)
  }
  if (!Array.isArray(data.items)) throw new Error(`${label}: items must be an array`)
  return data.total
}

export async function verifyProduction(baseUrl, request = fetch, options = {}) {
  const url = baseUrl.replace(/\/+$/, '')
  const healthResponse = await request(`${url}/api/health`, {
    headers: { accept: 'application/json' },
    redirect: 'follow',
  })
  const health = envelopeData(await readJson(healthResponse, 'health'), 'health')
  if (health.status !== 'ok') throw new Error(`health status is ${String(health.status)}`)
  if (health.db !== 'up') throw new Error(`database is ${String(health.db)}`)
  if (!Number.isFinite(health.uptime) || health.uptime < 0) {
    throw new Error('health uptime is invalid')
  }
  const buildProblems = inspectBuild(health, options.expectCommit)
  if (buildProblems.length) throw new Error(buildProblems.join('; '))

  const [courses, posts] = await Promise.all([
    publicTotal(url, '/api/courses?limit=1', 'courses', request),
    publicTotal(url, '/api/blog/posts?limit=1', 'blog posts', request),
  ])

  // فحص CORS بأصل غير مصرَّح به — يجب ألّا يعود بأي ترويسة سماح.
  const crossOrigin = await request(`${url}/api/health`, {
    headers: { accept: 'application/json', origin: 'https://evil-example.com' },
    redirect: 'follow',
  })
  const corsProblems = inspectCors(crossOrigin.headers)
  if (corsProblems.length) {
    throw new Error(`cross-origin probe: ${corsProblems.join('; ')}`)
  }

  return {
    url,
    status: health.status,
    database: health.db,
    uptime: health.uptime,
    version: health.version ?? null,
    commit: health.commit ?? null,
    builtAt: health.builtAt ?? null,
    courses,
    posts,
    corsRestricted: true,
  }
}

async function main() {
  const url = process.env.PRODUCTION_URL || 'https://etra.sa'
  // EXPECT_COMMIT=<sha> يُفشل الفحص ما لم يكن هذا الكوميت هو ما يعمل فعلاً.
  const expectCommit = process.env.EXPECT_COMMIT?.trim() || undefined
  try {
    const result = await verifyProduction(url, fetch, { expectCommit })
    console.log(`PASS ${result.url}`)
    console.log(`health=${result.status} database=${result.database} uptime=${result.uptime}`)
    console.log(`build=v${result.version ?? '?'} commit=${result.commit ?? '?'} builtAt=${result.builtAt ?? '?'}`)
    console.log(`courses=${result.courses} posts=${result.posts}`)
    console.log('csp=strict cache=no-store cors=restricted')
  } catch (error) {
    console.error(`FAIL ${url}`)
    console.error(error instanceof Error ? error.message : 'unknown verification error')
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
