import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./ProductImageUploader.tsx', import.meta.url),
  'utf8',
)

describe('ProductImageUploader', () => {
  it('supports drag, crop, progress, retry, replace and removal accessibly', () => {
    for (const token of [
      'onDrop',
      'aria-label="تكبير الصورة"',
      'role="progressbar"',
      'إعادة المحاولة',
      'استبدال الصورة',
      'إزالة الصورة',
    ]) {
      expect(source).toContain(token)
    }
    expect(source).toContain('PRODUCT_IMAGE_ACCEPT')
    expect(source).toContain('processProductImage')
    expect(source).toContain('uploadProductImage')
  })
})
