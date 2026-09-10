import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const courses = readFileSync(
  new URL('./admin/AdminTracks.tsx', import.meta.url),
  'utf8',
)
const bootcamps = readFileSync(
  new URL('./adminBootcamps.tsx', import.meta.url),
  'utf8',
)

describe('admin product image policy', () => {
  it('uses one local uploader and exposes no URL field', () => {
    for (const source of [courses, bootcamps]) {
      expect(source).toContain('<ProductImageUploader')
      expect(source).not.toContain('رابط صورة الغلاف')
      expect(source).not.toContain('placeholder="https://…"')
      expect(source).not.toContain('type="file"')
    }
  })
})
