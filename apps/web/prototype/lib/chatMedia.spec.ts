import { describe, expect, it } from 'vitest'
import { CHAT_VIDEO_MAX_BYTES } from '@etra/validators'
import { ChatMediaError, formatBytes, formatDuration, prepareChatFile } from './chatMedia'

function fakeFile(name: string, type: string, size: number): File {
  return { name, type, size } as File
}

describe('prepareChatFile — الرفض المبكّر قبل أي رفع', () => {
  it.each([
    ['page.html', 'text/html'],
    ['logo.svg', 'image/svg+xml'],
    ['notes.pdf', 'application/pdf'],
    ['movie.mkv', 'video/x-matroska'],
  ])('يرفض %s برسالة تذكر المقبول', async (name, type) => {
    await expect(prepareChatFile(fakeFile(name, type, 100))).rejects.toThrow(ChatMediaError)
    await expect(prepareChatFile(fakeFile(name, type, 100))).rejects.toThrow(/المقبول/)
  })

  it('يرفض المقطع الأكبر من الحدّ قبل قراءته', async () => {
    await expect(
      prepareChatFile(fakeFile('long.mp4', 'video/mp4', CHAT_VIDEO_MAX_BYTES + 1)),
    ).rejects.toThrow(/أكبر من/)
  })
})

describe('تنسيق العرض', () => {
  it('مدّة المقطع بصيغة المشغّلات', () => {
    expect(formatDuration(5_000)).toBe('0:05')
    expect(formatDuration(65_400)).toBe('1:05')
    expect(formatDuration(3_726_000)).toBe('1:02:06')
    expect(formatDuration(null)).toBe('')
  })

  it('الحجم بالكيلو أو الميغا', () => {
    expect(formatBytes(300)).toBe('1 ك.ب')
    expect(formatBytes(512 * 1024)).toBe('512 ك.ب')
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 م.ب')
    expect(formatBytes(40 * 1024 * 1024)).toBe('40 م.ب')
  })
})
