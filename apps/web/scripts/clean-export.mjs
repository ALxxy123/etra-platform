import { rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * تنظيف مخرَج التصدير قبل البناء.
 *
 * ### لماذا `out` وحدها
 *
 * `next build` بـ`output: 'export'` يكتب في `out/` **ولا يحذف ما فيها**، وهي
 * المجلد الذي يقدّمه الخادم فعلاً. فبقيت حزم JS من بناءات سابقة تُخفي أن
 * البناء الحالي لا يُخرج بعضها، حتى ظهرت الواجهة بـ`ChunkLoadError` على أول
 * بناء نظيف.
 *
 * أما `.next` فلا تُقدَّم لأحد، و`.next/cache` **مجلد مُركَّب في بيئة البناء**
 * (Railpack/Docker) — حذفه يفشل بـ`EBUSY` على `rmdir` ويُسقط النشر كلّه، كما
 * وقع في نشر `2dea0a8`. وذاكرته المؤقتة مقصودةٌ لتُعاد بين البناءات.
 *
 * ### ولماذا لا يفشل هذا السكربت أبداً
 *
 * التنظيف **تحسينٌ لا شرط**: بناءٌ فوق مخرَج قديم يظلّ أفضل من نشرٍ لا يقع.
 * فأي تعذّر يُسجَّل تحذيراً ويمضي البناء.
 */
const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const exportDir = resolve(webRoot, 'out')

try {
  rmSync(exportDir, { recursive: true, force: true })
  console.log(`[prebuild] نُظّف ${exportDir}`)
} catch (error) {
  console.warn(
    `[prebuild] تعذّر تنظيف ${exportDir} — يمضي البناء: ${String(error)}`,
  )
}
