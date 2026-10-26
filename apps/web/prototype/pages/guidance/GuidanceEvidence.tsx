import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { GUIDANCE_EVIDENCE_TYPES, type GuidanceEvidenceFileRef, type GuidanceEvidenceType } from '@etra/validators'
import { Button } from '../../components/Button/Button'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { backendDelete, backendErrorMessage, backendGet, backendGetBlob, backendPostForm } from '../../lib/backendClient'
import { EVIDENCE_LABEL } from '../../lib/guidanceCatalogAdmin'
import {
  EVIDENCE_FILE_ACCEPT,
  acceptsFile,
  emptyEvidence,
  evidenceFileIssue,
  fileSizeText,
  guidanceLabEvidencePath,
  needsCommit,
  type EvidenceRow,
  type SubmissionView,
} from '../../lib/guidanceJourney'

/** عرض أدلة تسليم ونموذج إدخالها — للتحدي الأساسي وتسليمات المراحل والمشروع معاً. */

/**
 * ملف الدليل خاصّ: يُنزَّل بجلسة المستخدم لا برابط عام. الطالب من مساره، والمرشد والأدمن من
 * مسار الفريق — الخادم يتحقق من الحق في الحالتين.
 */
function FileDownload({ file }: { file: GuidanceEvidenceFileRef }) {
  const { pathname } = useLocation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const path = pathname.startsWith('/student') ? `/guidance/evidence-files/${file.id}` : `/guidance/mentor/evidence-files/${file.id}`

  async function download() {
    setBusy(true)
    setError(null)
    try {
      const url = URL.createObjectURL(await backendGetBlob(path))
      const link = document.createElement('a')
      link.href = url
      link.download = file.name
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنزيل الملف.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="guidance-evidence__file">
      <bdi>{file.name}</bdi>
      <span className="guidance-admin__muted">{fileSizeText(file.size)}</span>
      <Button size="sm" variant="secondary" disabled={busy} onClick={() => void download()}>
        {busy ? 'جارٍ التنزيل…' : 'نزّل الملف'}
      </Button>
      {error ? <span role="alert" className="guidance-evidence__error">{error}</span> : null}
    </span>
  )
}

export function EvidenceList({ submission }: { submission: Pick<SubmissionView, 'evidence'> }) {
  const { pathname } = useLocation()
  return (
    <ul className="guidance-admin__list">
      {submission.evidence.map((e, i) => (
        <li key={i}>
          {EVIDENCE_LABEL[e.type]}:{' '}
          {e.lab ? (
            <span>
              <a href={guidanceLabEvidencePath(pathname, e.lab.attemptId)}>
                {e.lab.title}
              </a>
              {' · '}نتيجة داخل إترا راجعها المرشد: {e.lab.score.toLocaleString('ar-SA')}/١٠٠
              {' · '}نسخة اللاب {e.lab.labVersion.toLocaleString('ar-SA')}
              <span className="guidance-admin__muted"> — أُرفقت نسخة النتيجة وقت التسليم؛ اجتياز المرحلة له مراجعته المستقلة.</span>
            </span>
          ) : e.file ? (
            <FileDownload file={e.file} />
          ) : (
            <bdi>
              <a href={e.url} target="_blank" rel="noreferrer noopener" dir="ltr">{e.url}</a>
            </bdi>
          )}
          {e.type === 'LAB_RESULT' && !e.lab ? <span className="guidance-admin__muted"> — دليل خارجي يُراجع ضمن التسليم</span> : null}
          {e.commitSha ? (
            <>
              {' · '}
              <code dir="ltr">commit {e.commitSha.slice(0, 10)}</code>
            </>
          ) : null}
          {e.note ? ` — ${e.note}` : null}
        </li>
      ))}
    </ul>
  )
}

type ReviewedLab = {
  id: string
  enrollmentId: string | null
  title: string
  labVersion: number
  passed: boolean | null
  score: number | null
}

/** قائمة النتائج للمالك؛ الخادم يتحقق من الملكية والبصمة عند التسليم مجدداً. */
function ReviewedLabField({ index, enrollmentId, value, onChange }: {
  index: number
  enrollmentId: string
  value: string
  onChange: (id: string) => void
}) {
  const [page, setPage] = useState(1)
  const [results, setResults] = useState<ReviewedLab[]>([])
  const [pages, setPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let current = true
    setLoading(true)
    setError(null)
    void backendGet<{ items: ReviewedLab[]; totalPages: number }>(
      `/guidance-labs/attempts?paged=1&pageSize=20&status=reviewed&enrollmentId=${encodeURIComponent(enrollmentId)}&page=${page}`,
    ).then((response) => {
      if (!current) return
      setResults(response.items.filter((r) => r.enrollmentId === enrollmentId && r.passed === true))
      setPages(response.totalPages)
    }).catch((err) => {
      if (current) setError(backendErrorMessage(err, 'تعذّر تحميل نتائج اللابات.'))
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [enrollmentId, page, retry])
  return (
    <div>
      <SelectField id={`ev-lab-${index}`} label="نتيجة لاب ناجحة راجعها المرشد" value={value} disabled={loading} onChange={(e) => onChange(e.target.value)}>
        <option value="">استخدم رابطاً أو ملفاً خارجياً، أو اختر نتيجة من إترا</option>
        {value && !results.some((r) => r.id === value) ? <option value={value}>النتيجة المختارة محفوظة</option> : null}
        {results.map((r) => <option key={r.id} value={r.id}>{r.title} — نسخة {r.labVersion} — {r.score}/١٠٠</option>)}
      </SelectField>
      {loading ? <p role="status">جارٍ تحميل النتائج…</p> : null}
      {!loading && !error && results.length === 0 ? <p className="guidance-admin__muted">لا توجد نتيجة ناجحة في هذه الصفحة لهذا الاشتراك. أكمل اللاب وانتظر مراجعته، أو أرفق دليلاً خارجياً.</p> : null}
      {pages > 1 ? <div>
        <Button size="sm" variant="ghost" disabled={loading || page <= 1} onClick={() => setPage((p) => p - 1)}>السابق</Button>
        <span>{page.toLocaleString('ar-SA')} / {pages.toLocaleString('ar-SA')}</span>
        <Button size="sm" variant="ghost" disabled={loading || page >= pages} onClick={() => setPage((p) => p + 1)}>التالي</Button>
      </div> : null}
      {error ? <div role="alert">{error} <Button size="sm" variant="ghost" onClick={() => setRetry((n) => n + 1)}>أعد المحاولة</Button></div> : null}
      <p className="guidance-admin__muted">تُرفق النتيجة بنسختها المراجَعة، ثم يراجع المرشد متطلبات المرحلة؛ نجاح اللاب وحده لا يجيزها.</p>
    </div>
  )
}

/** رفع ملف دليل لصفّ واحد: يُرفع فور اختياره مسودةً عند صاحبه، ويدخل التسليم بمعرّفه. */
function EvidenceFileField({
  index,
  enrollmentId,
  file,
  onChange,
}: {
  index: number
  enrollmentId: string
  file: GuidanceEvidenceFileRef | null
  onChange: (file: GuidanceEvidenceFileRef | null) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function upload(picked: File) {
    const issue = evidenceFileIssue(picked)
    if (issue) {
      setError(issue)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const body = new FormData()
      body.append('file', picked)
      onChange(await backendPostForm<GuidanceEvidenceFileRef>(`/guidance/enrollments/${encodeURIComponent(enrollmentId)}/evidence-files`, body, true))
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر رفع الملف.'))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }

  async function remove() {
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      await backendDelete(`/guidance/evidence-files/${file.id}`)
      onChange(null)
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّرت إزالة الملف.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="guidance-evidence__upload">
      {file ? (
        <span className="guidance-evidence__file">
          <bdi>{file.name}</bdi>
          <span className="guidance-admin__muted">{fileSizeText(file.size)}</span>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>أزل الملف</Button>
        </span>
      ) : (
        <>
          <label className="etra-field__label" htmlFor={`ev-file-${index}`}>أو ارفع ملفاً</label>
          {/* حقل المتصفح الخام يُخفى بصرياً ويبقى للوحة المفاتيح وقارئ الشاشة؛ الزر يفتحه بنصّ عربي. */}
          <input
            ref={input}
            id={`ev-file-${index}`}
            className="visually-hidden"
            type="file"
            accept={EVIDENCE_FILE_ACCEPT}
            disabled={busy}
            onChange={(e) => {
              const picked = e.target.files?.[0]
              if (picked) void upload(picked)
            }}
          />
          <div>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
              {busy ? 'جارٍ الرفع…' : 'اختر ملفاً'}
            </Button>
          </div>
          <span className="etra-field__hint">PDF أو صورة، حتى ١٠ ميغابايت. يبقى خاصاً بك حتى تسلّم.</span>
        </>
      )}
      {error ? <span role="alert" className="guidance-evidence__error">{error}</span> : null}
    </div>
  )
}

export function EvidenceForm({
  enrollmentId,
  rows,
  setRows,
  allowed,
  note,
  setNote,
  busy,
  onSubmit,
  submitLabel = 'سلّم التحدي',
}: {
  enrollmentId: string
  rows: EvidenceRow[]
  setRows: (rows: EvidenceRow[]) => void
  allowed: GuidanceEvidenceType[]
  note: string
  setNote: (note: string) => void
  busy: boolean
  onSubmit: () => void
  submitLabel?: string
}) {
  // A page can load asynchronously with only LAB_RESULT allowed while its initial
  // row still defaults to GIT_COMMIT. Keep state aligned with the visible option.
  useEffect(() => {
    const firstAllowed = allowed[0]
    if (!firstAllowed || rows.every((row) => allowed.includes(row.type))) return
    setRows(rows.map((row) => allowed.includes(row.type) ? row : { ...row, type: firstAllowed, guidanceLabAttemptId: undefined }))
  }, [allowed, rows, setRows])
  const update = (index: number, patch: Partial<EvidenceRow>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  return (
    <fieldset className="guidance-editor__nested">
      <legend style={{ fontWeight: 800 }}>تسليمك</legend>
      {rows.map((row, i) => (
        <div className="guidance-editor__row" key={i}>
          <SelectField id={`ev-type-${i}`} label="نوع الدليل" value={row.type} onChange={(e) => update(i, { type: e.target.value as GuidanceEvidenceType, guidanceLabAttemptId: undefined })}>
            {allowed.map((t) => <option key={t} value={t}>{EVIDENCE_LABEL[t]}</option>)}
          </SelectField>
          {row.type === 'LAB_RESULT' ? <ReviewedLabField index={i} enrollmentId={enrollmentId} value={row.guidanceLabAttemptId ?? ''} onChange={(id) => update(i, { guidanceLabAttemptId: id || undefined })} /> : null}
          {row.guidanceLabAttemptId || (row.file && acceptsFile(row.type)) ? null : (
            <InputField id={`ev-url-${i}`} label="الرابط (https)" dir="ltr" value={row.url} onChange={(e) => update(i, { url: e.target.value })} />
          )}
          {!row.guidanceLabAttemptId && acceptsFile(row.type) ? (
            <EvidenceFileField index={i} enrollmentId={enrollmentId} file={row.file} onChange={(file) => update(i, { file })} />
          ) : null}
          {needsCommit(row.type) ? (
            <InputField
              id={`ev-sha-${i}`}
              label="معرّف commit"
              hint="يثبت النسخة التي تُقيَّم — رابط المستودع وحده يتغيّر"
              dir="ltr"
              value={row.commitSha}
              onChange={(e) => update(i, { commitSha: e.target.value })}
            />
          ) : null}
          {rows.length > 1 ? (
            <div className="guidance-editor__row-actions">
              <Button size="sm" variant="ghost" onClick={() => setRows(rows.filter((_, j) => j !== i))}>إزالة</Button>
            </div>
          ) : null}
        </div>
      ))}
      <div>
        <Button size="sm" variant="secondary" disabled={rows.length >= 10} onClick={() => setRows([...rows, emptyEvidence(allowed[0])])}>
          دليل آخر
        </Button>
      </div>
      <TextAreaField id="ev-note" label="ملاحظة للمرشد (اختيارية)" value={note} onChange={(e) => setNote(e.target.value)} />
      <p className="guidance-admin__muted">التسليم لا يُعدَّل بعد إرساله — روابطه وملفاته تثبت كما هي.</p>
      <div>
        <Button variant="primary" disabled={busy} onClick={onSubmit}>{busy ? 'جارٍ التسليم…' : submitLabel}</Button>
      </div>
    </fieldset>
  )
}

/** اختيار أنواع الدليل المقبولة — لمرحلة أو تحدٍّ أو مشروع. */
export function EvidenceChecks({
  id,
  value,
  onChange,
}: {
  id: string
  value: GuidanceEvidenceType[]
  onChange: (next: GuidanceEvidenceType[]) => void
}) {
  return (
    <div className="guidance-editor__checks" role="group" aria-label="أنواع الدليل">
      {GUIDANCE_EVIDENCE_TYPES.map((type) => (
        <label key={type} htmlFor={`${id}-ev-${type}`}>
          <input
            id={`${id}-ev-${type}`}
            type="checkbox"
            checked={value.includes(type)}
            onChange={(e) => onChange(e.target.checked ? [...value, type] : value.filter((t) => t !== type))}
          />
          {EVIDENCE_LABEL[type]}
        </label>
      ))}
    </div>
  )
}
