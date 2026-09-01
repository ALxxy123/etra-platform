import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

/**
 * نظافة مخرجات البناء.
 *
 * `next build` بـ`output: 'export'` يكتب في `out/` **ولا يحذف ما فيها**. فبقيت
 * حزم JS من بناءات سابقة تُخفي أن البناء الحالي لا يُخرج بعضها، وظلّ كل شيء
 * يعمل بالمصادفة. وحين نُظّف المجلد وأُعيد البناء ظهرت الواجهة بشاشة
 * «حدث خطأ غير متوقّع» و`ChunkLoadError` — أي أن أي نشر على بيئة نظيفة
 * (حاوية جديدة أو CI بلا ذاكرة مؤقتة) كان قد يُقدّم صفحة ميتة للمستخدمين.
 */
describe('build hygiene', () => {
  const packageJson = JSON.parse(
    readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
  ) as { scripts: Record<string, string> }

  it('cleans the export directory before every build', () => {
    // `prebuild` يعمل تلقائياً قبل `build` في npm وpnpm معاً.
    expect(packageJson.scripts.prebuild).toBeDefined()
    expect(packageJson.scripts.prebuild).toContain('clean-export')
  })

  /*
   * أسقط نشر `2dea0a8`: النسخة الأولى من `prebuild` حذفت `.next` أيضاً،
   * و`.next/cache` مجلدٌ مُركَّب في بيئة البناء فارتدّ `EBUSY` على `rmdir`
   * وفشل النشر كلّه. و`out` وحدها هي ما يُقدَّم للمستخدم.
   */
  it('never touches the next cache — it is a mounted volume on the builder', () => {
    const script = readFileSync(
      new URL('./scripts/clean-export.mjs', import.meta.url),
      'utf8',
    )
    const code = script
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/[^\n]*/g, '')
    expect(code).not.toContain('.next')
    expect(code).toContain("'out'")
  })

  /* التنظيف تحسينٌ لا شرط: تعذّره لا يجوز أن يُسقط نشراً. */
  it('never fails the build when cleaning is not possible', () => {
    const script = readFileSync(
      new URL('./scripts/clean-export.mjs', import.meta.url),
      'utf8',
    )
    expect(script).toContain('catch')
  })

  it('never ships a local export into the docker image', () => {
    /*
     * `COPY apps/web ./apps/web` في الـDockerfile ينسخ `out/` المحلية إن
     * وُجدت، فيبني عليها. `.dockerignore` يستثني `.next` وكان يغفل `out`.
     */
    const dockerignore = readFileSync(
      new URL('../../.dockerignore', import.meta.url),
      'utf8',
    )
    const patterns = dockerignore.split('\n').map((line) => line.trim())
    expect(patterns).toContain('**/out')
  })
})
