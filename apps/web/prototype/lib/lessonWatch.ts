type Clock = { paused: boolean; currentTime: number }

/** لا يُحسب موضع الفيديو مشاهدةً: نعدّ تقدّمه المتصل فقط وبحد سرعة ٢×. */
export function watchDelta(source: Clock | null, previous: number | null, elapsed: number): number {
  if (!source || source.paused || previous === null || elapsed <= 0 || elapsed > 3) return 0
  const delta = source.currentTime - previous
  if (!Number.isFinite(delta) || delta <= 0 || delta > elapsed * 2 + 0.5) return 0
  return Math.min(delta, elapsed * 2)
}

/** احتساب تشغيل الفيديو الأصلي على امتداد أحداثه، بما في ذلك آخر جزء قبل التوقف. */
export function observeNativeWatch(
  video: HTMLVideoElement,
  onWatch: (seconds: number) => void,
  onStop: () => void,
) {
  let previous: { time: number; at: number } | null = null

  function reset() {
    previous = null
  }

  function sample() {
    if (video.seeking || document.visibilityState !== 'visible') {
      reset()
      return
    }
    const current = { time: video.currentTime, at: performance.now() }
    const last = previous
    previous = current
    if (!last) return

    const elapsed = (current.at - last.at) / 1000
    const delta = current.time - last.time
    if (elapsed > 0 && Number.isFinite(delta) && delta > 0 && delta <= elapsed * 2 + 0.5) {
      onWatch(delta)
    }
  }

  function start() {
    if (!video.paused && !previous) sample()
  }

  function onTimeUpdate() {
    if (previous && !video.paused) sample()
  }

  function endInterval() {
    if (previous) sample()
    reset()
  }

  function stop() {
    endInterval()
    onStop()
  }

  function onVisibilityChange() {
    reset()
    start()
  }

  const events = {
    playing: start,
    timeupdate: onTimeUpdate,
    waiting: endInterval,
    seeking: reset,
    seeked: start,
    emptied: reset,
    pause: stop,
    ended: stop,
  }
  for (const [event, handler] of Object.entries(events)) video.addEventListener(event, handler)
  document.addEventListener('visibilitychange', onVisibilityChange)
  start()

  return () => {
    for (const [event, handler] of Object.entries(events)) video.removeEventListener(event, handler)
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
}

/** صفّ إرسال مستقل لكل درس؛ الطلب الفاشل يبقى قابلاً لإعادة المحاولة. */
export function createProgressSaver(send: (seconds: number) => Promise<unknown>, initial = 0) {
  let latest = initial
  let saved = -1
  let pending: Promise<void> | null = null
  async function drain() {
    while (saved < latest) {
      const value = latest
      await send(value)
      saved = value
    }
  }
  return {
    update(seconds: number) { latest = Math.max(latest, Math.floor(seconds)) },
    flush(): Promise<void> {
      if (!pending && saved >= latest) return Promise.resolve()
      if (!pending) pending = drain().finally(() => { pending = null })
      return pending
    },
  }
}
