/**
 * رفع ملف مقطع إلى CranL Storage بأجزاء — مباشرةً من المتصفّح.
 *
 * محرّكٌ بلا React: يُختبر في Node بواجهة رفع مصطنعة. ما يضمنه:
 * - **الاستكمال**: قبل البدء يسأل الخادم أيّ الأجزاء وصلت ويتجاوزها. إعادة
 *   تحميل الصفحة ثم اختيار الملف نفسه تكمل من حيث توقّفت.
 * - **إعادة المحاولة**: جزءٌ فشل يُعاد حتى ٥ مرات بتأخير متزايد؛ وانقطاع
 *   الشبكة (offline) ينتظر عودتها ولا يُحسب محاولة.
 * - **انتهاء الروابط**: رابط الجزء يعيش ساعة؛ 403 منه يعني رابطاً منتهياً
 *   فيُطلب غيره ولا يُعدّ فشلاً.
 * - **الإيقاف والإلغاء**: يقطعان الأجزاء الجارية فوراً (AbortController).
 */

export type UploadState =
  | 'preparing'
  | 'uploading'
  | 'paused'
  | 'offline'
  | 'completing'
  | 'done'
  | 'error'
  | 'cancelled'

export interface UploadProgress {
  state: UploadState
  uploadedBytes: number
  totalBytes: number
  /** بايت/ثانية، متوسّط متحرّك */
  speedBps: number
  /** ثوانٍ متبقية تقديراً، أو `null` حين لا يُعرف */
  etaSeconds: number | null
  error: string | null
}

export interface UploadTicket {
  uploadId: string
  partSize: number
  partCount: number
  concurrency: number
}

export interface UploadApi {
  partUrls(uploadId: string, partNumbers: number[]): Promise<{ parts: { partNumber: number; size: number; url: string }[] }>
  uploadedParts(uploadId: string): Promise<{ uploaded: { partNumber: number; size: number }[] }>
  complete(uploadId: string): Promise<unknown>
}

export class PartHttpError extends Error {
  constructor(readonly status: number) {
    super(`PUT ${status}`)
  }
}

export type PutPart = (
  url: string,
  body: Blob,
  onProgress: (loaded: number) => void,
  signal: AbortSignal,
) => Promise<void>

/** PUT بـXMLHttpRequest — `fetch` لا يبلّغ عن تقدّم الرفع. */
export const xhrPut: PutPart = (url, body, onProgress, signal) =>
  new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('aborted', 'AbortError'))
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', url)
    xhr.timeout = 5 * 60_000
    const cleanup = () => signal.removeEventListener('abort', abort)
    xhr.onloadend = cleanup
    xhr.upload.onprogress = (event) => onProgress(event.loaded)
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new PartHttpError(xhr.status))
    xhr.onerror = () => reject(new PartHttpError(0))
    xhr.ontimeout = () => reject(new PartHttpError(0))
    const abort = () => xhr.abort()
    signal.addEventListener('abort', abort, { once: true })
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'))
    xhr.send(body)
  })

export interface UploaderOptions {
  put?: PutPart
  maxRetries?: number
  /** مُدخَل للاختبار: التأخير بين المحاولات */
  sleep?: (ms: number) => Promise<void>
  isOnline?: () => boolean
  waitOnline?: (signal: AbortSignal) => Promise<void>
  onProgress?: (progress: UploadProgress) => void
  now?: () => number
}

const URL_BATCH = 20
const MAX_URL_REFRESHES = 20

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const defaultOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const defaultWaitOnline = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (typeof window === 'undefined' || defaultOnline() || signal.aborted) return resolve()
    const finish = () => {
      window.removeEventListener('online', finish)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    window.addEventListener('online', finish, { once: true })
    signal.addEventListener('abort', finish, { once: true })
  })

export class MultipartUploader {
  private readonly put: PutPart
  private readonly maxRetries: number
  private readonly sleep: (ms: number) => Promise<void>
  private readonly isOnline: () => boolean
  private readonly waitOnline: (signal: AbortSignal) => Promise<void>
  private readonly now: () => number
  private state: UploadState = 'preparing'
  private error: string | null = null
  private readonly done = new Map<number, number>()
  private readonly inflight = new Map<number, number>()
  private readonly urls = new Map<number, string>()
  private controllers = new Set<AbortController>()
  private speedBps = 0
  private lastSample: { at: number; bytes: number } | null = null
  private run: Promise<UploadState> | null = null
  private interruption = new AbortController()
  private readyToComplete = false

  constructor(
    private readonly file: Blob,
    private readonly ticket: UploadTicket,
    private readonly api: UploadApi,
    private readonly options: UploaderOptions = {},
  ) {
    this.put = options.put ?? xhrPut
    this.maxRetries = options.maxRetries ?? 5
    this.sleep = options.sleep ?? defaultSleep
    this.isOnline = options.isOnline ?? defaultOnline
    this.waitOnline = options.waitOnline ?? defaultWaitOnline
    this.now = options.now ?? (() => Date.now())
  }

  get progress(): UploadProgress {
    const uploadedBytes =
      [...this.done.values()].reduce((sum, size) => sum + size, 0) +
      [...this.inflight.values()].reduce((sum, loaded) => sum + loaded, 0)
    const remaining = this.file.size - uploadedBytes
    return {
      state: this.state,
      uploadedBytes: Math.min(uploadedBytes, this.file.size),
      totalBytes: this.file.size,
      speedBps: this.speedBps,
      etaSeconds: this.speedBps > 0 ? Math.ceil(remaining / this.speedBps) : null,
      error: this.error,
    }
  }

  private emit(state?: UploadState) {
    if (state) this.state = state
    const progress = this.progress
    const at = this.now()
    if (!this.lastSample) this.lastSample = { at, bytes: progress.uploadedBytes }
    else if (at - this.lastSample.at >= 1000) {
      const instant = ((progress.uploadedBytes - this.lastSample.bytes) * 1000) / (at - this.lastSample.at)
      this.speedBps = this.speedBps ? this.speedBps * 0.7 + Math.max(0, instant) * 0.3 : Math.max(0, instant)
      this.lastSample = { at, bytes: progress.uploadedBytes }
    }
    this.options.onProgress?.(this.progress)
  }

  private partBlob(partNumber: number): Blob {
    const start = (partNumber - 1) * this.ticket.partSize
    return this.file.slice(start, Math.min(start + this.ticket.partSize, this.file.size))
  }

  /** يبدأ أو يستأنف. يعود حين يكتمل الرفع أو يُوقف أو يُلغى أو يفشل. */
  start(): Promise<UploadState> {
    if (this.run) return this.run
    if (this.state === 'cancelled' || this.state === 'done') return Promise.resolve(this.state)
    this.interruption = new AbortController()
    this.run = this.execute().finally(() => {
      this.run = null
    })
    return this.run
  }

  pause(): void {
    if (this.state !== 'uploading' && this.state !== 'offline' && this.state !== 'preparing') return
    this.state = 'paused'
    this.abortAll()
    this.emit()
  }

  resume(): Promise<UploadState> {
    // Wait for the paused execution to unwind before starting another set of workers.
    if (this.run && (this.state === 'paused' || this.state === 'error')) return this.run.then(() => this.resume())
    if (this.state === 'paused' || this.state === 'error') {
      this.error = null
      this.state = 'preparing'
    }
    return this.start()
  }

  cancel(): void {
    this.state = 'cancelled'
    this.abortAll()
    this.emit()
  }

  private abortAll() {
    this.interruption.abort()
    for (const controller of this.controllers) controller.abort()
    this.controllers.clear()
    this.inflight.clear()
  }

  private stopped(): boolean {
    return this.state === 'paused' || this.state === 'cancelled' || this.state === 'error'
  }

  private async untilInterrupted<T>(pending: Promise<T>): Promise<{ value: T } | null> {
    const signal = this.interruption.signal
    if (signal.aborted) return null
    return new Promise<{ value: T } | null>((resolve, reject) => {
      const stop = () => { signal.removeEventListener('abort', stop); resolve(null) }
      signal.addEventListener('abort', stop, { once: true })
      pending.then((value) => { signal.removeEventListener('abort', stop); resolve({ value }) },
        (error) => { signal.removeEventListener('abort', stop); reject(error) })
    })
  }

  private async execute(): Promise<UploadState> {
    try {
      // If the completion response was lost, the server may already have
      // consumed the multipart upload. Re-send its idempotent completion call
      // rather than asking for parts of an upload which no longer exists.
      if (this.readyToComplete) return await this.finish()
      this.emit('preparing')
      const parts = await this.untilInterrupted(this.api.uploadedParts(this.ticket.uploadId))
      if (!parts || this.stopped()) return this.state
      const { uploaded } = parts.value
      this.done.clear()
      for (const part of uploaded) {
        // جزءٌ وصل بحجمٍ غير متوقّع يُعاد رفعه.
        if (Number.isInteger(part.partNumber) && part.partNumber >= 1 && part.partNumber <= this.ticket.partCount &&
          part.size === this.partBlob(part.partNumber).size) this.done.set(part.partNumber, part.size)
      }
      if (this.stopped()) return this.state

      const queue: number[] = []
      for (let n = 1; n <= this.ticket.partCount; n += 1) if (!this.done.has(n)) queue.push(n)
      this.emit('uploading')

      const worker = async () => {
        while (queue.length > 0 && !this.stopped()) {
          const partNumber = queue.shift()!
          const ok = await this.uploadPart(partNumber, queue)
          if (!ok) return
        }
      }
      const width = Math.max(1, Math.min(this.ticket.concurrency, 6))
      await Promise.all(Array.from({ length: width }, worker))
      if (this.stopped() || this.state === 'error') return this.state
      if (this.done.size < this.ticket.partCount) return this.state

      this.readyToComplete = true
      return await this.finish()
    } catch (error) {
      if (this.stopped()) return this.state
      this.error = error instanceof Error ? error.message : String(error)
      this.emit('error')
      return this.state
    }
  }

  private async finish(): Promise<UploadState> {
    this.emit('completing')
    await this.api.complete(this.ticket.uploadId)
    if (!this.stopped()) this.emit('done')
    return this.state
  }

  private async urlFor(partNumber: number, queue: number[]): Promise<string> {
    const cached = this.urls.get(partNumber)
    if (cached) return cached
    // دفعة: الجزء المطلوب وما يليه في الطابور — يقلّل طلبات التوقيع.
    const batch = [partNumber, ...queue.filter((n) => !this.urls.has(n)).slice(0, URL_BATCH - 1)]
    const result = await this.untilInterrupted(this.api.partUrls(this.ticket.uploadId, batch))
    if (!result || this.stopped()) throw new DOMException('aborted', 'AbortError')
    const { parts } = result.value
    for (const part of parts) this.urls.set(part.partNumber, part.url)
    const url = this.urls.get(partNumber)
    if (!url) throw new Error('لم يُعِد الخادم رابط الجزء')
    return url
  }

  private async uploadPart(partNumber: number, queue: number[]): Promise<boolean> {
    const body = this.partBlob(partNumber)
    let attempt = 0
    let refreshes = 0
    for (;;) {
      if (this.stopped()) return false
      if (!this.isOnline()) {
        this.emit('offline')
        await this.untilInterrupted(this.waitOnline(this.interruption.signal))
        if (this.stopped()) return false
        this.emit('uploading')
      }
      const controller = new AbortController()
      this.controllers.add(controller)
      try {
        const url = await this.urlFor(partNumber, queue)
        if (this.stopped() || controller.signal.aborted) return false
        this.inflight.set(partNumber, 0)
        await this.put(url, body, (loaded) => {
          if (this.inflight.has(partNumber)) {
            this.inflight.set(partNumber, loaded)
            this.emit()
          }
        }, controller.signal)
        this.inflight.delete(partNumber)
        this.done.set(partNumber, body.size)
        this.emit()
        return true
      } catch (error) {
        this.inflight.delete(partNumber)
        if (this.stopped()) return false
        if (error instanceof PartHttpError && error.status === 403 && refreshes < MAX_URL_REFRESHES) {
          // رابط انتهت مهلته: يُطلب غيره ولا تُحسب محاولة.
          refreshes += 1
          this.urls.delete(partNumber)
          continue
        }
        if (!this.isOnline()) continue
        attempt += 1
        if (attempt > this.maxRetries) {
          this.error = 'تعذّر رفع جزء من الملف بعد عدّة محاولات. تحقّق من اتصالك ثم استأنف.'
          this.emit('error')
          this.abortAll()
          return false
        }
        await this.untilInterrupted(this.sleep(Math.min(30_000, 1000 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 250)))
      } finally {
        this.controllers.delete(controller)
      }
    }
  }
}

/** بصمة الملف لاستكمال الرفع بعد إعادة التحميل — بلا قراءة محتواه. */
export function fileFingerprint(file: { name: string; size: number; lastModified: number }): string {
  return `${file.name}|${file.size}|${file.lastModified}`
}

const RESUME_PREFIX = 'etra:video-upload:'

/**
 * معرّف الطلب المحفوظ لهذا الملف في هذا الدرس. نفس المعرّف يعيد الرفعة نفسها
 * من الخادم، فيُكمل الاستكمالُ ما وصل بدل أن يبدأ رفعاً ثانياً.
 * التخزين المحلّي راحةٌ لا ضمان: بلا وصول إليه يبدأ رفعٌ جديد فقط.
 */
export function resumeRequestId(lessonId: string, fingerprint: string, create: () => string): string {
  const key = `${RESUME_PREFIX}${lessonId}`
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { fingerprint: string; requestId: string } | null
    if (saved?.fingerprint === fingerprint) return saved.requestId
    const requestId = create()
    localStorage.setItem(key, JSON.stringify({ fingerprint, requestId }))
    return requestId
  } catch {
    return create()
  }
}

export function forgetResume(lessonId: string): void {
  try {
    localStorage.removeItem(`${RESUME_PREFIX}${lessonId}`)
  } catch {
    /* لا شيء يُصلَح */
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 م.ب'
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} غ.ب`
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} م.ب`
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${seconds} ث`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} د`
  return `${Math.floor(minutes / 60)} س ${minutes % 60} د`
}
