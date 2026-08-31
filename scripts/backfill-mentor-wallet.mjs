#!/usr/bin/env node
/**
 * ردم محافظ المرشدين عن المبيعات السابقة.
 *
 * ## لماذا
 *
 * قيد حصّة المرشد أُضيف إلى `settlePayment` متأخّراً. فكل دفعة سُوّيت قبل ذلك
 * تحمل `mentorShareAmount` في سجلّها ولا يقابلها قيد في المحفظة — رصيد المرشد
 * يبدأ من صفر وكأنّه لم يبع شيئاً.
 *
 * ## الأمان
 *
 * **إعادة التشغيل بلا أثر.** القيد الفريد في القاعدة على
 * `(walletId, type, referenceId)` يجعل تكرار القيد مستحيلاً، فالسكربت يُشغَّل
 * مرّات بلا خطر ازدواج — وهو أهمّ ضمانة هنا لأن الخطأ مالي.
 *
 * ولا يكتب شيئاً في وضع المعاينة (الافتراضي): يُطلب `--apply` صراحةً.
 *
 * ## التاريخ يُعاد كما وقع
 *
 * المسترَدّة تُقيَّد ثم تُعكس، لا تُتخطّى. فالسجلّ يقرأ ما حدث فعلاً: بيعٌ ثم
 * استرداد — وتخطّيها يجعل الرصيد صحيحاً والسجلّ كاذباً.
 *
 * ## التشغيل
 *
 *   node scripts/backfill-mentor-wallet.mjs            # معاينة
 *   node scripts/backfill-mentor-wallet.mjs --apply    # تنفيذ
 *
 * ويقرأ `DATABASE_URL` من البيئة أو من `apps/api/.env`.
 */

import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/*
 * برِيزما مثبَّتة في `apps/api` لا في جذر المستودع، وحلّ الوحدات في ESM يبدأ من
 * مجلّد السكربت لا من مجلّد التشغيل — فاستيراد `@prisma/client` مباشرةً يفشل
 * بـ`ERR_MODULE_NOT_FOUND` مهما كان `cwd`. نثبّت الحلّ عند `apps/api` كما يفعل
 * `audit-brand-settings.mjs`.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const requireFromApi = createRequire(join(root, 'apps/api/package.json'))
const { PrismaPg } = requireFromApi('@prisma/adapter-pg')
const { PrismaClient } = requireFromApi('@prisma/client')

const APPLY = process.argv.includes('--apply')

function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  try {
    const env = readFileSync(join(root, 'apps/api/.env'), 'utf8')
    const match = env.match(/^DATABASE_URL="?([^"\n]+)"?/m)
    if (match) return match[1]
  } catch {
    /* لا ملف بيئة — نسقط للرسالة أدناه */
  }
  throw new Error(
    'DATABASE_URL غير مضبوط. صدّره في البيئة أو ضعه في apps/api/.env',
  )
}

/**
 * أين نكتب، ومن أين جاء العنوان — يُطبع قبل أي عمل.
 *
 * بلا هذا السطر يبدو التشغيل على قاعدة التطوير الفارغة مطابقاً تماماً للتشغيل
 * على الإنتاج: «دفعات مؤهّلة: 0» في الحالتين. حدث فعلاً — `$env:` كُتب في
 * `cmd.exe` فلم يُضبط شيء، وسقط السكربت على `.env` المحلي بلا أن يشي بذلك.
 * كلمة المرور لا تُطبع.
 */
function describe(url, source) {
  try {
    const u = new URL(url)
    const database = decodeURIComponent(u.pathname.slice(1))
    return `${u.username}@${u.hostname}:${u.port || 5432}/«${database}» (من ${source})`
  } catch {
    return `عنوان غير قابل للتحليل (من ${source})`
  }
}

async function main() {
  const fromEnv = Boolean(process.env.DATABASE_URL)
  const url = databaseUrl()
  console.log(
    `القاعدة: ${describe(url, fromEnv ? 'DATABASE_URL' : 'apps/api/.env')}`,
  )
  console.log(APPLY ? 'الوضع: تنفيذ (--apply)\n' : 'الوضع: معاينة\n')

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  })

  /*
   * الدفعات التي تستحقّ قيداً: مدفوعة أو مسترَدّة، لها مرشد ولها حصّة مخزَّنة.
   *
   * `mentorShareAmount` لقطة وقت البيع — تُستعمل كما هي ولا تُعاد حسابتها من
   * النسبة الحالية، وإلا أعاد الردم كتابة الماضي بأسعار اليوم.
   */
  const payments = await prisma.payment.findMany({
    where: {
      status: { in: ['PAID', 'REFUNDED'] },
      earningMentorId: { not: null },
      mentorShareAmount: { not: null },
    },
    orderBy: { paidAt: 'asc' },
    select: {
      id: true,
      status: true,
      earningMentorId: true,
      mentorShareAmount: true,
      paidAt: true,
    },
  })

  const eligible = payments.filter(
    (p) => Number(p.mentorShareAmount) > 0 && p.earningMentorId,
  )

  console.log(`دفعات مؤهّلة: ${eligible.length}`)
  if (eligible.length === 0) {
    await prisma.$disconnect()
    return
  }

  const perMentor = new Map()
  for (const p of eligible) {
    const amount = Number(p.mentorShareAmount)
    const current = perMentor.get(p.earningMentorId) ?? { credit: 0, debit: 0 }
    current.credit += amount
    if (p.status === 'REFUNDED') current.debit += amount
    perMentor.set(p.earningMentorId, current)
  }

  console.log(`مرشدون متأثّرون: ${perMentor.size}`)
  for (const [mentorId, sums] of perMentor) {
    const net = sums.credit - sums.debit
    console.log(
      `  ${mentorId}: +${sums.credit.toFixed(2)} −${sums.debit.toFixed(2)} = ${net.toFixed(2)}`,
    )
  }

  if (!APPLY) {
    console.log('\nمعاينة فقط. أضف --apply للتنفيذ.')
    await prisma.$disconnect()
    return
  }

  let credited = 0
  let reversed = 0
  let skipped = 0

  for (const payment of eligible) {
    const amount = Number(payment.mentorShareAmount)
    const wallet = await ensureWallet(prisma, payment.earningMentorId)

    credited += (await write(prisma, wallet.id, 'CREDIT', payment.id, amount, 'حصة مرشد من عملية بيع (ردم)'))
      ? 1
      : (skipped++, 0)

    if (payment.status === 'REFUNDED') {
      reversed += (await write(prisma, wallet.id, 'DEBIT', payment.id, amount, 'عكس حصة مرشد بعد استرداد (ردم)'))
        ? 1
        : 0
    }
  }

  console.log(
    `\nتمّ: ${credited} قيد إيداع، ${reversed} قيد خصم، ${skipped} مقيَّد سابقاً (تُجوهل).`,
  )
  await prisma.$disconnect()
}

async function ensureWallet(prisma, userId) {
  const existing = await prisma.wallet.findUnique({ where: { userId } })
  if (existing) return existing
  return prisma.wallet.create({ data: { userId } })
}

/**
 * قيد واحد + تعديل الرصيد في معاملة واحدة.
 *
 * يعيد `false` حين يكون القيد موجوداً سابقاً — وهو ما يجعل السكربت قابلاً
 * لإعادة التشغيل. وأي خطأ آخر يُرمى: ابتلاعه يجعل ردماً فاشلاً يبدو ناجحاً.
 */
async function write(prisma, walletId, type, referenceId, amount, description) {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.walletTransaction.create({
        data: { walletId, type, amount, referenceId, description },
      })
      await tx.wallet.update({
        where: { id: walletId },
        data:
          type === 'CREDIT'
            ? { balance: { increment: amount } }
            : { balance: { decrement: amount } },
      })
    })
    return true
  } catch (error) {
    if (error?.code === 'P2002') return false
    throw error
  }
}

main().catch((error) => {
  console.error('فشل الردم:', error)
  process.exitCode = 1
})
