#!/usr/bin/env node
/**
 * تسجيل webhook تابي — خدمة ذاتية عبر واجهتهم (لا يُطلب من فريقهم).
 *
 *   node scripts/tabby-webhook.mjs list
 *   node scripts/tabby-webhook.mjs register https://etra.sa/api/payments/webhooks/tabby
 *   node scripts/tabby-webhook.mjs remove <webhook-id>
 *
 * المتغيّرات: TABBY_SECRET_KEY، TABBY_WEBHOOK_SECRET، TABBY_MERCHANT_CODE
 * (افتراضي ETRA)، TABBY_API_BASE (افتراضي https://api.tabby.sa).
 *
 * ⚠️ الـwebhook يُسجَّل **لكل مفتاح**: ما سُجّل بمفتاح `sk_test_` لا يستقبل
 * دفعات الإنتاج. عند استلام مفاتيح الإنتاج يُعاد التسجيل بها.
 *
 * لا يطبع أي سرّ: قيمة الترويسة تُستبدل بطولها في المخرجات.
 */

const HEADER_TITLE = 'X-Etra-Tabby-Signature'

const secretKey = process.env.TABBY_SECRET_KEY?.trim()
const merchantCode = process.env.TABBY_MERCHANT_CODE?.trim() || 'ETRA'
const base = (process.env.TABBY_API_BASE?.trim() || 'https://api.tabby.sa').replace(/\/+$/, '')

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

function redact(value) {
  return JSON.stringify(
    value,
    (key, v) => (key === 'value' && typeof v === 'string' ? `<${v.length} حرفاً>` : v),
    2,
  )
}

async function call(method, path, body) {
  const res = await fetch(`${base}/api/v1/webhooks${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'X-Merchant-Code': merchantCode,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  })
  const text = await res.text()
  let parsed
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = text
  }
  if (!res.ok) fail(`${method} ${path || '/'} → ${res.status} ${redact(parsed)}`)
  return parsed
}

if (!secretKey) fail('TABBY_SECRET_KEY غير مضبوط')
const mode = secretKey.startsWith('sk_test_') ? 'تجريبي' : 'حيّ'
const [command, arg] = process.argv.slice(2)
console.log(`تابي (${mode}) · ${merchantCode} · ${base}`)

switch (command) {
  case 'list': {
    console.log(redact(await call('GET', '')))
    break
  }
  case 'register': {
    const secret = process.env.TABBY_WEBHOOK_SECRET?.trim()
    if (!secret) fail('TABBY_WEBHOOK_SECRET غير مضبوط — يجب أن يطابق قيمة الخادم حرفياً')
    if (!arg || !/^https:\/\//.test(arg)) fail('أعطِ رابط https للـwebhook')
    const created = await call('POST', '', {
      url: arg,
      header: { title: HEADER_TITLE, value: secret },
    })
    console.log('✔ سُجّل:')
    console.log(redact(created))
    break
  }
  case 'remove': {
    if (!arg) fail('أعطِ معرّف الـwebhook (من list)')
    await call('DELETE', `/${encodeURIComponent(arg)}`)
    console.log(`✔ حُذف ${arg}`)
    break
  }
  default:
    fail('الاستعمال: list | register <url> | remove <id>')
}
