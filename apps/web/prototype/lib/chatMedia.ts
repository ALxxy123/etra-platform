import {
  CHAT_IMAGE_MAX_BYTES,
  CHAT_MAX_ATTACHMENTS,
  CHAT_VIDEO_MAX_BYTES,
  chatMediaKindOf,
  normalizeChatContentType,
  type ChatMediaKind,
} from '@etra/validators'
import { backendDelete, backendPost } from './backendClient'

/**
 * وسائط المحادثة في المتصفّح: التحضير (فحص وضغط وأبعاد) ثم الرفع المباشر
 * إلى التخزين بتذكرة موقّعة. الخادم يعيد فحص كل شيء، فما هنا لتجربة سريعة
 * ورسالة مفهومة قبل أن يضيع وقت المستخدم في رفعٍ سيُرفض.
 */

export { CHAT_MAX_ATTACHMENTS }

/** أطول ضلع للصورة بعد الضغط — حادّة على شاشات 2x ولا تثقل المحادثة. */
const IMAGE_MAX_EDGE = 2560
/** ما دون هذا الحجم وبأبعاد معقولة يُرسل كما هو بلا إعادة ترميز. */
const IMAGE_KEEP_BELOW_BYTES = 1.5 * 1024 * 1024
const IMAGE_QUALITY = 0.86

export type PreparedChatFile = {
  file: Blob
  fileName: string
  contentType: string
  kind: ChatMediaKind
  width?: number
  height?: number
  durationMs?: number
  /** رابط محلي للمعاينة في الدرج — يُحرَّر عند الإزالة أو الإرسال. */
  previewUrl: string
  /** المقطع الذي تعذّر أخذ إطار منه يُعاين بعنصر فيديو لا صورة. */
  previewIsVideo?: boolean
}

export class ChatMediaError extends Error {}

const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024))

/**
 * يفحص الملف ويجهّزه للرفع.
 *
 * الصورة الكبيرة تُصغَّر وتُضغط هنا: صورة جوال بـ١٢ ميغا تصير نحو ميغا
 * واحدة بلا فرق يُرى في المحادثة، فيصل الرفع أسرع ويُحمَّل للطرف الآخر أسرع.
 * GIF يبقى كما هو كي لا تتوقّف حركته.
 */
export async function prepareChatFile(file: File): Promise<PreparedChatFile> {
  let type = normalizeChatContentType(file.type)
  // الآيفون يرسل HEIC أحياناً؛ سفاري يفكّه فنحوّله إلى JPEG، وغيره يرفضه.
  const isHeic = /^image\/hei[cf]$/.test(type) || /\.hei[cf]$/i.test(file.name)
  if (isHeic) type = 'image/heic'
  const kind = isHeic ? 'IMAGE' : chatMediaKindOf(type)
  if (!kind) {
    throw new ChatMediaError(`«${file.name}» ليس صورة أو مقطعاً مدعوماً — المقبول: JPG، PNG، WebP، GIF، MP4، MOV، WebM`)
  }

  if (kind === 'VIDEO') {
    if (file.size > CHAT_VIDEO_MAX_BYTES) {
      throw new ChatMediaError(`المقطع «${file.name}» أكبر من ${megabytes(CHAT_VIDEO_MAX_BYTES)} ميغابايت — اختر مقطعاً أقصر`)
    }
    const meta = await readVideoMeta(file)
    return {
      file,
      fileName: file.name,
      contentType: type,
      kind,
      ...meta,
      previewUrl: meta.posterUrl ?? URL.createObjectURL(file),
      previewIsVideo: !meta.posterUrl,
    }
  }

  const bitmap = await decodeImage(file).catch(() => null)
  if (!bitmap) {
    if (isHeic) throw new ChatMediaError('صيغة HEIC غير مدعومة في هذا المتصفّح — صدّر الصورة بصيغة JPG ثم أرسلها')
    throw new ChatMediaError(`تعذّرت قراءة الصورة «${file.name}» — قد تكون تالفة`)
  }
  const { width, height } = bitmap
  const tooLarge = Math.max(width, height) > IMAGE_MAX_EDGE
  const mustConvert = isHeic || (type !== 'image/gif' && (tooLarge || file.size > IMAGE_KEEP_BELOW_BYTES))

  if (!mustConvert) {
    closeBitmap(bitmap)
    if (file.size > CHAT_IMAGE_MAX_BYTES) {
      throw new ChatMediaError(`الصورة «${file.name}» أكبر من ${megabytes(CHAT_IMAGE_MAX_BYTES)} ميغابايت`)
    }
    return { file, fileName: file.name, contentType: type, kind, width, height, previewUrl: URL.createObjectURL(file) }
  }

  const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(width, height))
  const target = { width: Math.round(width * scale), height: Math.round(height * scale) }
  // PNG بشفافية (لقطة شاشة) يبقى PNG إن لم يكبر — JPEG يسوّد الخلفية الشفافة.
  const keepPng = type === 'image/png' && !tooLarge
  const output = keepPng ? 'image/png' : 'image/jpeg'
  const blob = await encodeImage(bitmap, target, output)
  closeBitmap(bitmap)
  // إعادة الترميز لم توفّر شيئاً؟ نرسل الأصل (ما دام مقبولاً وليس HEIC).
  const useOriginal = !isHeic && !tooLarge && blob.size >= file.size
  const finalBlob = useOriginal ? file : blob
  const finalType = useOriginal ? type : output
  if (finalBlob.size > CHAT_IMAGE_MAX_BYTES) {
    throw new ChatMediaError(`الصورة «${file.name}» كبيرة جداً حتى بعد الضغط`)
  }
  const stem = file.name.replace(/\.[^.]{1,8}$/, '') || 'صورة'
  return {
    file: finalBlob,
    fileName: useOriginal ? file.name : `${stem}.${finalType === 'image/png' ? 'png' : 'jpg'}`,
    contentType: finalType,
    kind,
    width: useOriginal ? width : target.width,
    height: useOriginal ? height : target.height,
    previewUrl: URL.createObjectURL(finalBlob),
  }
}

type Decoded = ImageBitmap | HTMLImageElement

async function decodeImage(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    try {
      // `from-image` يطبّق اتجاه EXIF — بدونه تظهر صور الجوال مقلوبة.
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // سفاري القديم لا يقبل الخيارات — نجرّب عنصر الصورة.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

function closeBitmap(bitmap: Decoded) {
  if ('close' in bitmap) bitmap.close()
}

function encodeImage(
  source: Decoded,
  size: { width: number; height: number },
  type: string,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) return Promise.reject(new ChatMediaError('تعذّر تجهيز الصورة في هذا المتصفّح'))
  if (type === 'image/jpeg') {
    context.fillStyle = '#fff'
    context.fillRect(0, 0, size.width, size.height)
  }
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, size.width, size.height)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ChatMediaError('تعذّر ضغط الصورة'))),
      type,
      type === 'image/jpeg' ? IMAGE_QUALITY : undefined,
    )
  })
}

/**
 * مدّة المقطع وأبعاده وإطار للمعاينة في الدرج. ما يتعذّر قراءته لا يمنع
 * الإرسال: مقطع MOV قد لا يُفكّ في كروم ويندوز ويُشغَّل عند الطرف الآخر.
 */
function readVideoMeta(file: Blob): Promise<{ width?: number; height?: number; durationMs?: number; posterUrl?: string }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    let settled = false
    const finish = (value: { width?: number; height?: number; durationMs?: number; posterUrl?: string }) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      resolve(value)
    }
    const timer = window.setTimeout(() => finish({}), 8000)
    video.preload = 'metadata'
    video.muted = true
    video.playsInline = true
    video.onerror = () => finish({})
    video.onloadedmetadata = () => {
      const durationMs = Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : undefined
      const meta = {
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
        durationMs,
      }
      // إطار من الثانية الأولى صورةً للدرج — الأسود في اللحظة صفر شائع.
      video.onseeked = () => {
        try {
          const canvas = document.createElement('canvas')
          const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight, 1))
          canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
          canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
          canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
          canvas.toBlob((blob) => finish({ ...meta, posterUrl: blob ? URL.createObjectURL(blob) : undefined }), 'image/jpeg', 0.8)
        } catch {
          finish(meta)
        }
      }
      try {
        video.currentTime = Math.min(1, (video.duration || 0) / 2)
      } catch {
        finish(meta)
      }
    }
    video.src = url
  })
}

type UploadTicket = {
  attachmentId: string
  uploadUrl: string
  contentType: string
}

/**
 * يرفع ملفاً محضّراً ويعيد معرّف المرفق ليُرسل مع الرسالة.
 * XHR لا `fetch`: الأخير لا يبلّغ عن تقدّم الرفع، والتقدّم هنا هو التجربة.
 */
export async function uploadChatFile(
  conversationId: string,
  prepared: PreparedChatFile,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<string> {
  const ticket = await backendPost<UploadTicket>(`/chat/conversations/${conversationId}/attachments`, {
    fileName: prepared.fileName,
    contentType: prepared.contentType,
    fileSize: prepared.file.size,
    ...(prepared.width ? { width: prepared.width } : {}),
    ...(prepared.height ? { height: prepared.height } : {}),
    ...(prepared.durationMs !== undefined ? { durationMs: prepared.durationMs } : {}),
  })
  if (options.signal?.aborted) {
    void discardChatUpload(ticket.attachmentId)
    throw new DOMException('أُلغي الرفع', 'AbortError')
  }

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const abort = () => xhr.abort()
    options.signal?.addEventListener('abort', abort, { once: true })
    xhr.open('PUT', ticket.uploadUrl)
    // النوع الذي وقّع عليه الخادم بالحرف — أي اختلاف يجعل R2 يرفض.
    xhr.setRequestHeader('Content-Type', ticket.contentType)
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve()
      else reject(new ChatMediaError(`رفض التخزين الملف (${xhr.status}) — أعد المحاولة`))
    }
    xhr.onerror = () => reject(new ChatMediaError('انقطع الاتصال أثناء الرفع — أعد المحاولة'))
    xhr.onabort = () => reject(new DOMException('أُلغي الرفع', 'AbortError'))
    xhr.onloadend = () => options.signal?.removeEventListener('abort', abort)
    xhr.send(prepared.file)
  }).catch((error: unknown) => {
    // رفعٌ لم يكتمل: نحذف تذكرته فوراً بدل انتظار تنظيف اليوم التالي.
    void discardChatUpload(ticket.attachmentId)
    throw error
  })
  options.onProgress?.(1)
  return ticket.attachmentId
}

export function discardChatUpload(attachmentId: string): Promise<void> {
  return backendDelete(`/chat/attachments/${attachmentId}`).then(
    () => undefined,
    () => undefined,
  )
}

export function formatDuration(ms?: number | null): string {
  if (ms === undefined || ms === null || !Number.isFinite(ms)) return ''
  const total = Math.max(0, Math.round(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ك.ب`
  return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} م.ب`
}
