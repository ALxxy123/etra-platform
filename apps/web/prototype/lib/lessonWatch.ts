type Clock = { paused: boolean; currentTime: number }

/** لا يُحسب موضع الفيديو مشاهدةً: نعدّ تقدّمه المتصل فقط وبحد سرعة ٢×. */
export function watchDelta(source: Clock | null, previous: number | null, elapsed: number): number {
  if (!source || source.paused || previous === null || elapsed <= 0 || elapsed > 3) return 0
  const delta = source.currentTime - previous
  if (!Number.isFinite(delta) || delta <= 0 || delta > elapsed * 2 + 0.5) return 0
  return Math.min(delta, elapsed * 2)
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
