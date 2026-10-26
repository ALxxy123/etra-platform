import { useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { GUIDANCE_EVIDENCE_TYPES, type GuidanceEvidenceFileRef, type GuidanceEvidenceType } from '@etra/validators'
import { Button } from '../../components/Button/Button'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { backendDelete, backendErrorMessage, backendGetBlob, backendPostForm } from '../../lib/backendClient'
import { EVIDENCE_LABEL } from '../../lib/guidanceCatalogAdmin'
import {
  EVIDENCE_FILE_ACCEPT,
  acceptsFile,
  emptyEvidence,
  evidenceFileIssue,
  fileSizeText,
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
  return (
    <ul className="guidance-admin__list">
      {submission.evidence.map((e, i) => (
        <li key={i}>
          {EVIDENCE_LABEL[e.type]}:{' '}
          {e.file ? (
            <FileDownload file={e.file} />
          ) : (
            <bdi>
              <a href={e.url} target="_blank" rel="noreferrer noopener" dir="ltr">{e.url}</a>
            </bdi>
          )}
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
  const update = (index: number, patch: Partial<EvidenceRow>) => setRows(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  return (
    <fieldset className="guidance-editor__nested">
      <legend style={{ fontWeight: 800 }}>تسليمك</legend>
      {rows.map((row, i) => (
        <div className="guidance-editor__row" key={i}>
          <SelectField id={`ev-type-${i}`} label="نوع الدليل" value={row.type} onChange={(e) => update(i, { type: e.target.value as GuidanceEvidenceType })}>
            {allowed.map((t) => <option key={t} value={t}>{EVIDENCE_LABEL[t]}</option>)}
          </SelectField>
          {row.file && acceptsFile(row.type) ? null : (
            <InputField id={`ev-url-${i}`} label="الرابط (https)" dir="ltr" value={row.url} onChange={(e) => update(i, { url: e.target.value })} />
          )}
          {acceptsFile(row.type) ? (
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
