type Clock = { paused: boolean; currentTime: number }

/** لا يُحسب موضع الفيديو مشاهدةً: نعدّ تقدّمه المتصل فقط وبحد سرعة ٢×. */
export function watchDelta(source: Clock | null, previous: number | null, elapsed: number): number {
  if (!source || source.paused || previous === null || elapsed <= 0 || elapsed > 3) return 0
  const delta = source.currentTime - previous
  if (!Number.isFinite(delta) || delta <= 0 || delta > elapsed * 2 + 0.5) return 0
  return Math.min(delta, elapsed * 2)
}

/** أحداث الفيديو الأصلي تحفظ المشاهدة حتى عند تأخّر مؤقّت الصفحة أو انتهاء المقطع. */
export function observeNativeWatch(video: HTMLVideoElement, onWatch: (seconds: number) => void) {
  let previous: { position: number; at: number } | null = null
  const snapshot = () => ({ position: video.currentTime, at: performance.now() })
  const reset = () => { previous = null }
  const start = () => { previous = video.paused || video.seeking ? null : snapshot() }
  const sample = () => {
    if (!previous || video.seeking) return
    const next = snapshot()
    const delta = next.position - previous.position
    const elapsed = (next.at - previous.at) / 1000
    previous = next
    if (Number.isFinite(delta) && delta > 0 && delta <= elapsed * 2 + 0.5) onWatch(delta)
  }
  const finish = () => {
    sample()
    reset()
  }
  const events = {
    play: start,
    timeupdate: sample,
    pause: finish,
    ended: finish,
    seeking: reset,
    seeked: start,
    emptied: reset,
  }
  for (const [name, handler] of Object.entries(events)) video.addEventListener(name, handler)
  start()
  return () => {
    for (const [name, handler] of Object.entries(events)) video.removeEventListener(name, handler)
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
      if (!pending) pending = drain().finally(() => { pending = null })
      return pending
    },
  }
}
