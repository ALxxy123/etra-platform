import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

/**
 * إصدار Node مثبَّت في موضع واحد لا ثلاثة.
 *
 * كان الإنتاج يعمل على Node 20 — **انتهى دعمه في أبريل ٢٠٢٦**، أي بلا ترقيعات
 * أمنية. وسجلّ التطبيق كان يحذّر أن AWS SDK سيشترط `>=22` من يناير ٢٠٢٧.
 *
 * والتثبيت متفرّق: `engines` في الجذر (يقرؤه Railpack على CranL)، و`.nvmrc`،
 * وصورتا Docker. تفرّقها يعني بناءً بإصدار وتشغيلاً بآخر.
 */
const MIN_MAJOR = 22

describe('Node runtime pinning', () => {
  it('يشترط Node 22 فأعلى في كل موضع تثبيت', () => {
    const root = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { engines?: { node?: string } }
    expect(root.engines?.node).toBe(`>=${MIN_MAJOR}`)

    const nvmrc = readFileSync(
      new URL('../../.nvmrc', import.meta.url),
      'utf8',
    ).trim()
    expect(Number(nvmrc)).toBeGreaterThanOrEqual(MIN_MAJOR)

    for (const path of ['../api/Dockerfile', './Dockerfile']) {
      const dockerfile = readFileSync(new URL(path, import.meta.url), 'utf8')
      const images = dockerfile.match(/FROM node:(\d+)/g) ?? []
      expect(images.length, path).toBeGreaterThan(0)
      for (const image of images) {
        const major = Number(image.replace('FROM node:', ''))
        expect(major, `${path} → ${image}`).toBeGreaterThanOrEqual(MIN_MAJOR)
      }
    }
  })

  /*
   * التوثيق موضع تثبيت أيضاً: كان README يقول «Node.js ≥ 20» والمستودع كلّه
   * يشترط 22 — فمن يتبع التوثيق يثبّت إصداراً منتهي الدعم ويصطدم بـ`engines`.
   */
  it('README يذكر الإصدار نفسه', () => {
    const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
    const stated = [...readme.matchAll(/Node\.js\s*(?:≥|>=)?\s*(\d+)/g)].map((m) => Number(m[1]))
    expect(stated.length, 'README لا يذكر إصدار Node').toBeGreaterThan(0)
    for (const major of stated) expect(major).toBe(MIN_MAJOR)
  })
})
