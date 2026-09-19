import { describe, expect, it, vi } from 'vitest'
import { watchDelta, createProgressSaver } from './lessonWatch'

describe('وقت المشاهدة الفعلي', () => {
  it('لا يحتسب غياب المشغل أو إيقافه أو تخزينه المؤقت', () => {
    expect(watchDelta(null, null, 1)).toBe(0)
    expect(watchDelta({ paused: true, currentTime: 50 }, 49, 1)).toBe(0)
    expect(watchDelta({ paused: false, currentTime: 50 }, 50, 1)).toBe(0)
  })
  it('لا يحتسب القفز إلى نهاية المقطع أو الرجوع', () => {
    expect(watchDelta({ paused: false, currentTime: 600 }, 10, 1)).toBe(0)
    expect(watchDelta({ paused: false, currentTime: 5 }, 10, 1)).toBe(0)
    expect(watchDelta({ paused: false, currentTime: 600 }, null, 1)).toBe(0)
  })
  it('يحتسب التشغيل العادي والسريع دون احتساب عودة تبويب خامل', () => {
    expect(watchDelta({ paused: false, currentTime: 11 }, 10, 1)).toBe(1)
    expect(watchDelta({ paused: false, currentTime: 12 }, 10, 1)).toBe(2)
    expect(watchDelta({ paused: false, currentTime: 70 }, 10, 60)).toBe(0)
  })
})

describe('حفظ المشاهدة', () => {
  it('يبدأ بصفر ثم يحفظ التقدم ويعيد الطلب الفاشل', async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    const saver = createProgressSaver(send)
    await saver.flush()
    expect(send).toHaveBeenLastCalledWith(0)
    saver.update(31)
    send.mockRejectedValueOnce(new Error('offline'))
    await expect(saver.flush()).rejects.toThrow('offline')
    await saver.flush()
    expect(send).toHaveBeenLastCalledWith(31)
    expect(send).toHaveBeenCalledTimes(3)
    await saver.flush()
    expect(send).toHaveBeenCalledTimes(3)
  })
  it('يحفظ آخر تقدم بعد الطلب الجاري دون طلبات متسابقة', async () => {
    let release!: () => void
    const send = vi.fn().mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve })).mockResolvedValue(undefined)
    const saver = createProgressSaver(send)
    const pending = saver.flush()
    saver.update(20)
    const leaving = saver.flush()
    expect(send).toHaveBeenCalledTimes(1)
    release()
    await Promise.all([pending, leaving])
    expect(send.mock.calls.map(([seconds]) => seconds)).toEqual([0, 20])
  })
})
