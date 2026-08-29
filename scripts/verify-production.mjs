import { pathToFileURL } from 'node:url'

const REQUIRED_SECURITY_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
]

export function inspectHeaders(headers) {
  return REQUIRED_SECURITY_HEADERS.filter((name) => !headers.get(name))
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
  const data = envelopeData(await readJson(response, label), label)
  if (!Number.isFinite(data.total) || data.total < 0) {
    throw new Error(`${label}: invalid total`)
  }
  if (!Array.isArray(data.items)) throw new Error(`${label}: items must be an array`)
  return data.total
}

export async function verifyProduction(baseUrl, request = fetch) {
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

  const [courses, posts] = await Promise.all([
    publicTotal(url, '/api/courses?limit=1', 'courses', request),
    publicTotal(url, '/api/blog/posts?limit=1', 'blog posts', request),
  ])

  return {
    url,
    status: health.status,
    database: health.db,
    uptime: health.uptime,
    courses,
    posts,
  }
}

async function main() {
  const url = process.env.PRODUCTION_URL || 'https://etra.sa'
  try {
    const result = await verifyProduction(url)
    console.log(`PASS ${result.url}`)
    console.log(`health=${result.status} database=${result.database} uptime=${result.uptime}`)
    console.log(`courses=${result.courses} posts=${result.posts}`)
  } catch (error) {
    console.error(`FAIL ${url}`)
    console.error(error instanceof Error ? error.message : 'unknown verification error')
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main()
}
