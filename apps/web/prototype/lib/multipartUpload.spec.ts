import { describe, expect, it, vi } from 'vitest'
import {
  MultipartUploader,
  PartHttpError,
  fileFingerprint,
  formatBytes,
  type PutPart,
  type UploadApi,
} from './multipartUpload'

const PART = 10
function file(size: number) {
  return new Blob([new Uint8Array(size).fill(7)])
}

function api(uploaded: { partNumber: number; size: number }[] = []) {
  const urls = vi.fn(async (_id: string, numbers: number[]) => ({
    parts: numbers.map((n) => ({ partNumber: n, size: PART, url: `https://s3.test/p${n}?v=${urls.mock.calls.length}` })),
  }))
  return {
    partUrls: urls,
    uploadedParts: vi.fn(async () => ({ uploaded })),
    complete: vi.fn(async () => ({})),
  } satisfies UploadApi
}

const ticket = (partCount: number, concurrency = 2) => ({ uploadId: 'up-1', partSize: PART, partCount, concurrency })
const noSleep = async () => {}

describe('MultipartUploader', () => {
  it('يرفع كل الأجزاء ثم يعلن الاكتمال للخادم مرة واحدة', async () => {
    const put: PutPart = vi.fn(async (_url, body, onProgress) => onProgress(body.size))
    const server = api()
    const uploader = new MultipartUploader(file(35), ticket(4), server, { put, sleep: noSleep })
    await expect(uploader.start()).resolves.toBe('done')
    expect(put).toHaveBeenCalledTimes(4)
    expect(server.complete).toHaveBeenCalledTimes(1)
    expect(uploader.progress).toMatchObject({ uploadedBytes: 35, totalBytes: 35, state: 'done' })
    // الجزء الأخير بحجمه الدقيق.
    const sizes = vi.mocked(put).mock.calls.map((call) => (call[1] as Blob).size).sort()
    expect(sizes).toEqual([10, 10, 10, 5])
  })

  it('يستكمل: الأجزاء التي وصلت لا تُرفع مرة ثانية', async () => {
    const put: PutPart = vi.fn(async () => {})
    const server = api([
      { partNumber: 1, size: 10 },
      { partNumber: 2, size: 10 },
      { partNumber: 3, size: 3 }, // حجم خاطئ ⇒ يُعاد
    ])
    const uploader = new MultipartUploader(file(40), ticket(4), server, { put, sleep: noSleep })
    await uploader.start()
    const urls = vi.mocked(put).mock.calls.map((call) => call[0])
    expect(urls.some((u) => u.includes('/p1'))).toBe(false)
    expect(urls.some((u) => u.includes('/p3'))).toBe(true)
    expect(urls.some((u) => u.includes('/p4'))).toBe(true)
  })

  it('يعيد محاولة الجزء الفاشل بحدّ، ويطلب رابطاً جديداً عند انتهائه (403) دون احتسابه', async () => {
    let calls = 0
    const put: PutPart = vi.fn(async () => {
      calls += 1
      if (calls === 1) throw new PartHttpError(403)
      if (calls === 2) throw new PartHttpError(500)
    })
    const server = api()
    const uploader = new MultipartUploader(file(10), ticket(1, 1), server, { put, sleep: noSleep, maxRetries: 1 })
    await expect(uploader.start()).resolves.toBe('done')
    expect(server.partUrls).toHaveBeenCalledTimes(2)
  })

  it('يتوقّف برسالة بعد استنفاد المحاولات، ويُستأنف بعدها', async () => {
    let failing = true
    const put: PutPart = vi.fn(async () => {
      if (failing) throw new PartHttpError(500)
    })
    const uploader = new MultipartUploader(file(10), ticket(1, 1), api(), { put, sleep: noSleep, maxRetries: 2 })
    await expect(uploader.start()).resolves.toBe('error')
    expect(uploader.progress.error).toMatch(/عدّة محاولات/)
    failing = false
    await expect(uploader.resume()).resolves.toBe('done')
  })

  it('انقطاع الشبكة ينتظر عودتها ولا يُحسب محاولة', async () => {
    let online = false
    const states: string[] = []
    const put: PutPart = vi.fn(async () => {})
    const uploader = new MultipartUploader(file(10), ticket(1, 1), api(), {
      put,
      sleep: noSleep,
      maxRetries: 0,
      isOnline: () => online,
      waitOnline: async () => {
        online = true
      },
      onProgress: (p) => states.push(p.state),
    })
    await expect(uploader.start()).resolves.toBe('done')
    expect(states).toContain('offline')
  })

  it('الإيقاف يقطع الأجزاء الجارية، والإلغاء لا يعلن اكتمالاً', async () => {
    let release: (() => void) | null = null
    const put: PutPart = vi.fn(
      (_url, _body, _progress, signal) =>
        new Promise<void>((resolve, reject) => {
          release = resolve
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    const server = api()
    const uploader = new MultipartUploader(file(20), ticket(2, 1), server, { put, sleep: noSleep })
    const running = uploader.start()
    await vi.waitFor(() => expect(put).toHaveBeenCalled())
    uploader.pause()
    await expect(running).resolves.toBe('paused')
    expect(release).not.toBeNull()

    const again = new MultipartUploader(file(20), ticket(2, 1), server, { put, sleep: noSleep })
    const second = again.start()
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2))
    again.cancel()
    await expect(second).resolves.toBe('cancelled')
    expect(server.complete).not.toHaveBeenCalled()
  })

  it('بصمة الملف والتنسيق', () => {
    expect(fileFingerprint({ name: 'درس.mp4', size: 5, lastModified: 9 })).toBe('درس.mp4|5|9')
    expect(formatBytes(1024 * 1024 * 1536)).toBe('1.50 غ.ب')
    expect(formatBytes(1024 * 1024 * 12.34)).toBe('12.3 م.ب')
  })
})
