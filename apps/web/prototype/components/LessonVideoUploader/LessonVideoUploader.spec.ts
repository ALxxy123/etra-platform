import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(
  new URL('./LessonVideoUploader.tsx', import.meta.url),
  'utf8',
)

describe('LessonVideoUploader', () => {
  it('يرفع إلى نقطة TUS التي يعطيها الخادم لا إلى عنوان مكتوب في الواجهة', () => {
    // العنوان من التذكرة: تغييره في المزوّد لا يستوجب نشر واجهة جديدة.
    expect(source).toContain('ticket.endpoint')
    expect(source).not.toContain('video.bunnycdn.com')
  })

  it('لا يذكر مفتاح Bunny بأي صورة', () => {
    expect(source).not.toMatch(/AccessKey|API_KEY/)
  })

  it('يستدعي complete بعد نجاح الرفع — وإلا بقيت الرفعة غير مكتملة', () => {
    expect(source).toContain('/complete')
  })

  it('يقدّم يوتيوب على الرفع في النصّ المعروض للمرشد', () => {
    expect(source).toContain('تعذّر عليّ يوتيوب')
  })
})
