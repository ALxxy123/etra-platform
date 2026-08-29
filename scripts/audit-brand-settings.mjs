#!/usr/bin/env node
/**
 * تدقيق إعدادات الهوية المخزَّنة في قاعدة البيانات.
 *
 * **لماذا هذا السكربت موجود:** `SETTINGS_CATALOG` في الكود لا يحمل إلا القيم
 * الافتراضية. جدول `Setting` يحمل الفروق عنها، وهو من يفوز عند القراءة. أي أن
 * تعديل اسم المتجر أو اسم البائع في الشيفرة **لا يصل الإنتاج** إن كان له صفّ
 * في الجدول — يبقى الاسم القديم في واجهة المتجر وفي كل فاتورة، ولا يكشفه
 * `typecheck` ولا الاختبارات ولا حارس النصوص.
 *
 * التشغيل (قراءة فقط):
 *   DATABASE_URL="postgres://…" node scripts/audit-brand-settings.mjs
 *
 * للإصلاح بعد مراجعة التقرير:
 *   DATABASE_URL="postgres://…" node scripts/audit-brand-settings.mjs --fix
 *
 * ملاحظة: اسم قاعدة الإنتاج قد يحوي مسافة بادئة تحتاج ترميز %20 في الرابط.
 */
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const { BRAND, CONTACT } = require(join(root, 'packages/constants/dist/index.js'))

const FIX = process.argv.includes('--fix')
const URL = process.env.DATABASE_URL

if (!URL) {
  console.error('✗ DATABASE_URL غير مضبوط.')
  console.error('  DATABASE_URL="postgres://…" node scripts/audit-brand-settings.mjs')
  process.exit(1)
}

/** المفاتيح التي تحمل هوية إترا، وما ينبغي أن تكون عليه. */
const EXPECTED = {
  'store.name': BRAND.legalName,
  'invoice.sellerName': BRAND.legalName,
}

/** قيم متقاعدة: وجودها في أي مفتاح يعني نصّاً قديماً يظهر للعملاء. */
const RETIRED = [
  'etrahub@gmail.com',
  'إترا للتمكين التقني',
  'منصة تمكين تقني',
  'منصة التعلّم والمسارات المهنية',
]

const { Client } = require(join(root, 'apps/api/node_modules/pg'))
const client = new Client({ connectionString: URL })

/** القيمة مخزَّنة Json، فقد تعود نصّاً مقتبساً. */
const asText = (value) => (typeof value === 'string' ? value : JSON.stringify(value))

try {
  await client.connect()
  // الجدول `settings` لا `Setting`: النموذج في Prisma يحمل `@@map("settings")`.
  // الأعمدة camelCase فتلزم علامات الاقتباس في Postgres.
  const { rows } = await client.query('SELECT key, value FROM settings ORDER BY key')

  console.log(`\nقُرئ ${rows.length} صفّاً من جدول Setting.\n`)

  let drift = 0
  const stored = new Map(rows.map((r) => [r.key, asText(r.value)]))

  for (const [key, expected] of Object.entries(EXPECTED)) {
    if (!stored.has(key)) {
      console.log(`✓ ${key} — لا صفّ مخزَّن، فيسري الافتراضي من الشيفرة.`)
      continue
    }
    const actual = stored.get(key)
    if (actual === expected) {
      console.log(`✓ ${key} — مطابق.`)
    } else {
      drift += 1
      console.log(`✗ ${key} — القاعدة تتفوّق على الشيفرة`)
      console.log(`    المخزَّن : ${actual}`)
      console.log(`    المتوقَّع : ${expected}`)
    }
  }

  for (const [key, value] of stored) {
    for (const retired of RETIRED) {
      if (value.includes(retired)) {
        drift += 1
        console.log(`✗ ${key} — يحوي قيمة متقاعدة «${retired}»: ${value}`)
      }
    }
  }

  if (!drift) {
    console.log('\nلا انحراف. إعدادات القاعدة متّسقة مع وحدة الهوية.\n')
  } else if (!FIX) {
    console.log(`\n${drift} انحرافاً. راجعه ثم أعد التشغيل بـ--fix للإصلاح.`)
    console.log('(القيم المتقاعدة داخل مفاتيح أخرى تُصلَح يدوياً — لا يخمّنها السكربت.)\n')
  } else {
    for (const [key, expected] of Object.entries(EXPECTED)) {
      if (stored.has(key) && stored.get(key) !== expected) {
        await client.query('UPDATE settings SET value = $1, "updatedAt" = now() WHERE key = $2', [
          JSON.stringify(expected),
          key,
        ])
        console.log(`↻ حُدِّث ${key} إلى: ${expected}`)
      }
    }
    console.log('\nتمّ. أعد تشغيل الـAPI إن كان يخزّن الإعدادات مؤقتاً.\n')
  }

  process.exitCode = drift && !FIX ? 1 : 0
} catch (error) {
  // بعض أخطاء الشبكة في `pg` تصل برسالة فارغة، فيظهر السطر بلا سبب مفهوم.
  const reason = error.message || error.code || 'تعذّر الوصول للقاعدة'
  console.error(`\n✗ تعذّر الاتصال أو الاستعلام: ${reason}`)

  if (/ECONNREFUSED/i.test(reason) || !error.message) {
    console.error('  القاعدة لا تستقبل اتصالاً على هذا المضيف والمنفذ.')
    console.error('  للتطوير المحلي: شغّل Postgres أولاً (docker compose up -d).')
  }
  if (/does not exist/i.test(reason)) {
    console.error('  تحقّق من اسم القاعدة — اسم قاعدة الإنتاج قد يحوي مسافة بادئة (%20).')
  }
  if (/password|auth/i.test(reason)) {
    console.error('  بيانات الاعتماد مرفوضة — تأكّد أنك تستعمل رابط الإنتاج لا رابط التطوير.')
  }
  process.exitCode = 1
} finally {
  await client.end().catch(() => {})
}
