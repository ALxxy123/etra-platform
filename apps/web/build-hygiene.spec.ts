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
    expect(packageJson.scripts.prebuild).toContain('out')
    expect(packageJson.scripts.prebuild).toContain('.next')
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
