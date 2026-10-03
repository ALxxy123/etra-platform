import { GUIDANCE_EVIDENCE_TYPES, type GuidanceEvidenceType } from '@etra/validators'
import { Button } from '../../components/Button/Button'
import { InputField, SelectField, TextAreaField } from '../../components/InputField/InputField'
import { EVIDENCE_LABEL } from '../../lib/guidanceCatalogAdmin'
import { emptyEvidence, needsCommit, type EvidenceRow, type SubmissionView } from '../../lib/guidanceJourney'

/** عرض أدلة تسليم ونموذج إدخالها — للتحدي الأساسي وتسليمات المراحل معاً. */

export function EvidenceList({ submission }: { submission: Pick<SubmissionView, 'evidence'> }) {
  return (
    <ul className="guidance-admin__list">
      {submission.evidence.map((e, i) => (
        <li key={i}>
          {EVIDENCE_LABEL[e.type]}:{' '}
          <bdi>
            <a href={e.url} target="_blank" rel="noreferrer noopener" dir="ltr">{e.url}</a>
          </bdi>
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

export function EvidenceForm({
  rows,
  setRows,
  allowed,
  note,
  setNote,
  busy,
  onSubmit,
  submitLabel = 'سلّم التحدي',
}: {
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
          <InputField id={`ev-url-${i}`} label="الرابط (https)" dir="ltr" value={row.url} onChange={(e) => update(i, { url: e.target.value })} />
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
      <p className="guidance-admin__muted">التسليم لا يُعدَّل بعد إرساله.</p>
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
