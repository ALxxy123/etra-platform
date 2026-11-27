import { describe, expect, it, vi } from 'vitest'
import { watchDelta, createProgressSaver, observeNativeWatch } from './lessonWatch'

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

describe('مشاهدة مشغّل إترا', () => {
  function player() {
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const video = Object.assign(new EventTarget(), { currentTime: 0, paused: true, seeking: false })
    let watched = 0
    const stop = observeNativeWatch(video as unknown as HTMLVideoElement, (seconds) => { watched += seconds })
    function event(name: string, currentTime: number, elapsed = 0) {
      now += elapsed * 1000
      video.currentTime = currentTime
      video.dispatchEvent(new Event(name))
    }
    return { video, event, watched: () => watched, dispose: () => { stop(); clock.mockRestore() } }
  }

  it('يحتسب التشغيل حين تتباعد الأحداث ويحفظ الثواني الأخيرة عند النهاية مرة واحدة', () => {
    const { video, event, watched, dispose } = player()
    try {
      video.paused = false
      event('play', 0)
      event('timeupdate', 204, 204)
      expect(watched()).toBe(204)
      video.paused = true
      event('ended', 235, 31)
      event('pause', 235)
      expect(watched()).toBe(235)
    } finally {
      dispose()
    }
  })

  it('يستأنف احتساب التشغيل بعد التقديم أو الرجوع من موضعه الجديد', () => {
    const { video, event, watched, dispose } = player()
    try {
      video.paused = false
      event('play', 0)
      event('timeupdate', 4, 2)
      event('timeupdate', 4, 12)
      video.seeking = true
      event('timeupdate', 28, 1)
      event('seeking', 28)
      video.seeking = false
      event('seeked', 28)
      event('timeupdate', 30, 1)
      video.paused = true
      event('pause', 31, 1)
      event('timeupdate', 31, 10)
      event('seeking', 0)
      event('seeked', 0)
      expect(watched()).toBe(7)
      video.paused = false
      event('play', 0)
      event('timeupdate', 3, 3)
      expect(watched()).toBe(10)
    } finally {
      dispose()
    }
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
