import { afterEach, describe, expect, it, vi } from 'vitest'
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

describe('أحداث مشاهدة الفيديو الأصلي', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function setup() {
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    const video = Object.assign(new EventTarget(), { paused: true, seeking: false, currentTime: 0 })
    vi.stubGlobal('document', page)
    const now = vi.spyOn(performance, 'now').mockReturnValue(0)
    let watched = 0
    const saves: number[] = []
    const cleanup = observeNativeWatch(video as unknown as HTMLVideoElement, (delta) => {
      watched += delta
    }, () => { saves.push(watched) })
    function emit(event: string, time: number, timestamp: number) {
      now.mockReturnValue(timestamp)
      video.currentTime = time
      video.dispatchEvent(new Event(event))
    }
    return { page, video, emit, saves, cleanup, watched: () => watched }
  }

  it('يحفظ الجزء الأخير عند نهاية المقطع حتى إن توقف العنصر قبل آخر تحديث', () => {
    const { video, emit, saves, cleanup } = setup()
    video.paused = false
    emit('playing', 0, 0)
    emit('timeupdate', 4.75, 4750)
    video.paused = true
    emit('timeupdate', 5, 5000)
    emit('ended', 5, 5000)
    expect(saves).toEqual([5])
    cleanup()
  })

  it('يستأنف العدّ بعد القفز دون احتساب الجزء المتجاوز أو الوقت خارج الصفحة', () => {
    const { page, video, emit, saves, cleanup, watched } = setup()
    video.paused = false
    emit('playing', 0, 0)
    emit('timeupdate', 2, 1000)
    video.seeking = true
    emit('seeking', 60, 1100)
    emit('timeupdate', 60, 1200)
    video.seeking = false
    emit('seeked', 60, 1300)
    emit('timeupdate', 61, 2300)
    page.visibilityState = 'hidden'
    page.dispatchEvent(new Event('visibilitychange'))
    emit('timeupdate', 64, 5300)
    page.visibilityState = 'visible'
    page.dispatchEvent(new Event('visibilitychange'))
    video.paused = true
    emit('pause', 65, 6300)
    expect(saves).toEqual([4])
    cleanup()
    video.paused = false
    emit('playing', 65, 6300)
    emit('timeupdate', 66, 7300)
    expect(watched()).toBe(4)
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
