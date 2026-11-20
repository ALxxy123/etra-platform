import { HTML_ATTACHMENT_MAX_BYTES, isHtmlAttachmentName } from '@etra/validators'
import { useEffect, useState, type FormEvent } from 'react'
import { Card } from '../../components/Card/Card'
import { Button } from '../../components/Button/Button'
import { HtmlAttachmentFrame, HtmlAttachmentPreviewButton, prepareHtmlPreview } from '../../components/HtmlAttachmentPreview/HtmlAttachmentPreview'
import { InputField, SelectField } from '../../components/InputField/InputField'
import { DashboardResourceState } from '../../components/ResourceState/ResourceState'
import { backendErrorMessage, backendGet, backendGetBlob, backendPostForm } from '../../lib/backendClient'
import { useBackendResource } from '../../lib/useBackendResource'
import { fileSizeText } from '../../lib/guidanceJourney'
import { HtmlAttachmentFormatError, readHtmlFile } from '../../lib/htmlAttachment'

type Asset = { id: string; fileName: string; contentType: string; sizeBytes: number; visibility: string; milestoneKey: string | null }
type Props = { versionId?: string; enrollmentId?: string; audience: 'admin' | 'mentor' | 'student'; editable?: boolean; milestones?: { key: string; title: string }[] }
type AssetPreview = { asset: Asset } & ({ url: string; html?: never } | { html: string; url?: never })
class VideoPlaybackError extends Error {}

/** Local compatibility check only: this is not a server transcoder or malware scan. */
async function checkVideoPlayback(file: File): Promise<void> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.preload = 'metadata'
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => finish(new VideoPlaybackError('تعذر قراءة المقطع خلال المهلة؛ اختر MP4 صالحًا للتشغيل في المتصفح')), 15_000)
      const finish = (error?: Error) => {
        window.clearTimeout(timer); video.onloadedmetadata = null; video.onerror = null
        if (error) reject(error); else resolve()
      }
      video.onloadedmetadata = () => finish(Number.isFinite(video.duration) && video.duration > 0 && video.videoWidth > 0 && video.videoHeight > 0
        ? undefined : new VideoPlaybackError('الملف لا يحتوي مقطع فيديو قابلًا للتشغيل في المتصفح'))
      video.onerror = () => finish(new VideoPlaybackError('تعذر قراءة مقطع MP4؛ تحقق من الملف وترميز الفيديو ثم أعد المحاولة'))
      video.src = url
    })
  } finally {
    video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url)
  }
}

/** Authenticated content only. Existing authorized bytes cannot be made uncopiable; no DRM claim. */
export function GuidanceContentAssets({ versionId, enrollmentId, audience, editable = false, milestones = [] }: Props) {
  const staff = audience !== 'student'
  const path = staff && versionId ? `/guidance/content-versions/${versionId}/assets` : enrollmentId ? `/guidance/enrollments/${enrollmentId}/content-assets` : null
  const state = useBackendResource<Asset[]>({ path, initial: [], isEmpty: assets => assets.length === 0, errorMessage: 'تعذر تحميل ملفات المحتوى' })
  const [visibility, setVisibility] = useState('LEARNER')
  const [milestoneKey, setMilestoneKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [preview, setPreview] = useState<AssetPreview | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [inputKey, setInputKey] = useState(0)
  const [uploadPhase, setUploadPhase] = useState<'checking' | 'uploading' | null>(null)
  const [playback, setPlayback] = useState<'loading' | 'ready' | 'failed'>('loading')
  useEffect(() => { setPreview(null); setError(null) }, [path])
  useEffect(() => {
    if (!preview || !path) return
    let alive = true
    const check = async () => {
      try {
        const assets = await backendGet<Asset[]>(path)
        if (alive && !assets.some(asset => asset.id === preview.asset.id)) { setPreview(null); setError('انتهى حق الوصول إلى الملف') }
      } catch { if (alive) { setPreview(null); setError('تعذر التحقق من استمرار الوصول؛ أعد فتح الملف بعد التحقق من اشتراكك') } }
    }
    const timer = window.setInterval(() => { void check() }, 15_000)
    return () => {
      alive = false
      window.clearInterval(timer)
      if (preview.url) URL.revokeObjectURL(preview.url)
    }
  }, [preview, path])

  async function upload(event: FormEvent) {
    event.preventDefault()
    if (!file || !path || busy) return
    if (file.size > 20 * 1024 * 1024) { setError('حد الملف ٢٠ ميغابايت'); return }
    setBusy(true); setError(null); setNotice(null)
    try {
      if (isHtmlAttachmentName(file.name)) {
        await readHtmlFile(file)
      } else if (file.type === 'video/mp4' || /\.mp4$/i.test(file.name)) {
        setUploadPhase('checking')
        await checkVideoPlayback(file)
      }
      setUploadPhase('uploading')
      const data = new FormData(); data.set('file', file); data.set('visibility', visibility)
      if (milestoneKey) data.set('milestoneKey', milestoneKey)
      await backendPostForm(path, data)
      setFile(null); setInputKey(key => key + 1)
      setNotice(`أُضيف «${file.name}» إلى مسودة المحتوى.`); state.retry()
    } catch (err) {
      setError(err instanceof VideoPlaybackError || err instanceof HtmlAttachmentFormatError
        ? err.message
        : backendErrorMessage(err, 'تعذر رفع الملف'))
    }
    finally { setBusy(false); setUploadPhase(null) }
  }

  async function open(asset: Asset) {
    setBusy(true); setError(null)
    try {
      setPreview(null); setPlayback('loading')
      const blob = await backendGetBlob(`/guidance/content-assets/${asset.id}${enrollmentId ? `?enrollmentId=${encodeURIComponent(enrollmentId)}` : ''}`)
      const opened = asset.contentType === 'text/html'
        ? { asset, html: await prepareHtmlPreview(blob) }
        : { asset, url: URL.createObjectURL(blob) }
      setPreview(opened)
    } catch (err) {
      setError(err instanceof HtmlAttachmentFormatError ? err.message : backendErrorMessage(err, 'تعذّر عرض الملف.'))
    }
    finally { setBusy(false) }
  }

  return <Card><h2>ملفات المحتوى المحمية</h2>
    <p>ملفات إترا ومقاطعها للاستخدام التعليمي خلال مدة الوصول. الملفات المرتبطة بمرحلة تظهر بعد فتحها في خطتك.</p>
    {error && <p className="guidance-admin__alert" role="alert">{error}</p>}
    {notice && <p className="guidance-admin__notice" role="status">{notice}</p>}
    {busy && <p role="status">{uploadPhase === 'checking' ? 'يجري التحقق من قابلية تشغيل المقطع في متصفحك…' : uploadPhase === 'uploading' ? 'يجري رفع الملف وحفظه…' : 'يجري تحميل المحتوى المحمي…'}</p>}
    {staff && editable && <form className="guidance-access__form" onSubmit={upload}>
      <div className="guidance-asset-file">
        <InputField key={inputKey} label="ملف المحتوى" type="file" required disabled={busy}
          accept=".html,.htm,text/html,application/pdf,image/png,image/jpeg,image/webp,video/mp4"
          hint="HTML وHTM حتى ٥ ميغابايت. ملفات PDF والصور ومقاطع MP4 حتى ٢٠ ميغابايت."
          onChange={event => { setFile(event.target.files?.[0] ?? null); setError(null); setNotice(null) }} />
        {file && !busy && file.size <= HTML_ATTACHMENT_MAX_BYTES && isHtmlAttachmentName(file.name) && (
          <HtmlAttachmentPreviewButton key={`${file.name}-${file.lastModified}`} title={file.name} source={file} />
        )}
      </div>
      <SelectField label="جمهور الملف" value={visibility} disabled={busy} onChange={event => setVisibility(event.target.value)}><option value="LEARNER">محتوى تعليمي للطالب</option><option value="STAFF">ملف خاص للفريق أو حل مرجعي</option></SelectField>
      <SelectField label="ربط بمرحلة" value={milestoneKey} disabled={busy} onChange={event => setMilestoneKey(event.target.value)}><option value="">مورد عام للمسار</option>{milestones.map(milestone => <option key={milestone.key} value={milestone.key}>{milestone.title}</option>)}</SelectField>
      <Button type="submit" disabled={busy}>{uploadPhase ? 'جارٍ تجهيز الملف…' : 'رفع الملف إلى المسودة'}</Button>
    </form>}
    <DashboardResourceState state={state} onRetry={state.retry} emptyTitle="لا توجد ملفات محتوى متاحة">{assets => <ul className="guidance-admin__list">{assets.map(asset => <li key={asset.id}><bdi>{asset.fileName}</bdi> · {fileSizeText(asset.sizeBytes)} {staff && asset.visibility === 'STAFF' ? '· خاص بالفريق' : ''} <Button size="sm" variant="secondary" disabled={busy} onClick={() => void open(asset)}>{asset.contentType === 'text/html' ? 'معاينة HTML' : 'عرض المحتوى'}</Button></li>)}</ul>}</DashboardResourceState>
    {preview && <section className="guidance-asset-preview" aria-label="معاينة الملف المحمي">
      <div className="guidance-asset-preview__header">
        <h3><bdi>{preview.asset.fileName}</bdi></h3>
        <Button variant="ghost" onClick={() => setPreview(null)}>إغلاق المعاينة</Button>
      </div>
      {preview.html !== undefined ? (
        <HtmlAttachmentFrame title={preview.asset.fileName} documentHtml={preview.html} />
      ) : preview.asset.contentType === 'video/mp4' ? <>
        <p role={playback === 'failed' ? 'alert' : 'status'}>{playback === 'loading' ? 'يجري تجهيز المقطع للتشغيل…' : playback === 'ready' ? 'المقطع جاهز للمشاهدة' : 'تعذر تشغيل المقطع؛ تحقق من اتصالك أو اطلب من المرشد رفع MP4 بترميز يدعمه المتصفح'}</p>
        <video aria-label={preview.asset.fileName} controls controlsList="nodownload noplaybackrate" disablePictureInPicture preload="metadata" src={preview.url} onCanPlay={() => setPlayback('ready')} onError={() => setPlayback('failed')} style={{ width: '100%', maxHeight: '70vh' }} />
      </> : preview.asset.contentType.startsWith('image/') ? <img src={preview.url} alt={preview.asset.fileName} style={{ maxWidth: '100%', maxHeight: '70vh', objectFit: 'contain' }} /> : <iframe title={preview.asset.fileName} src={preview.url} sandbox="" style={{ width: '100%', height: '65vh', border: 0 }} />}
    </section>}
  </Card>
}
