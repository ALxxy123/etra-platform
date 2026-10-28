import { useState, type ReactNode } from 'react'
import {
  GUIDANCE_APPEAL_STATUS_LABELS,
  GUIDANCE_CRITERION_LEVEL_LABELS,
  GUIDANCE_CRITERION_LEVELS,
} from '@etra/validators'
import { Badge } from '../../components/Badge/Badge'
import { Button } from '../../components/Button/Button'
import { SelectField, TextAreaField } from '../../components/InputField/InputField'
import { BackendError, backendErrorMessage, backendPost } from '../../lib/backendClient'
import { riyadhDayLabel, riyadhTimeLabel } from '../../lib/guidanceIntro'
import {
  APPEAL_TONE,
  passBlock,
  scorePreview,
  type AppealView,
  type Criterion,
  type LevelChoice,
  type MilestoneReview,
  type MilestoneSubmission,
  type ScoreRow,
} from '../../lib/guidanceProgress'
import { EvidenceList } from './GuidanceEvidence'

/**
 * أجزاء المراجعة المشتركة بين تسليمات المراحل والمشروع النهائي: عرض المحاولة ومراجعتها
 * واعتراضها، وتقييم المرشد بمعايير الـRubric، ونموذج الاعتراض.
 */

const ar = (n: number) => n.toLocaleString('ar-SA')

export type Act = (run: () => Promise<string>) => Promise<void>

/** ينفّذ طلباً ويعيد التحميل بعد النجاح وحده — الفشل يُبقي ما كتبه المستخدم ليصحّحه. */
export function useAction(reload: () => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [issues, setIssues] = useState<string[]>([])
  const [notice, setNotice] = useState<string | null>(null)

  async function act(run: () => Promise<string>) {
    setBusy(true)
    setError(null)
    setIssues([])
    setNotice(null)
    try {
      setNotice(await run())
      reload()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر تنفيذ الطلب.'))
      if (err instanceof BackendError) setIssues(err.issues)
    } finally {
      setBusy(false)
    }
  }

  const messages = (
    <>
      {error ? <p className="guidance-admin__alert" role="alert">{error}</p> : null}
      {issues.length > 0 ? <ul className="guidance-admin__list">{issues.map((i) => <li key={i}>{i}</li>)}</ul> : null}
      {notice && !error ? <p className="guidance-admin__notice" role="status">{notice}</p> : null}
    </>
  )
  return { busy, act, messages }
}

export function ScoreLines({ scores }: { scores: ScoreRow[] }) {
  if (scores.length === 0) return null
  return (
    <ul className="guidance-admin__list">
      {scores.map((s) => (
        <li key={s.id}>
          {s.title}
          {s.isCritical ? ' (حرج)' : ''}: {GUIDANCE_CRITERION_LEVEL_LABELS[s.level]}
          {s.note ? ` — ${s.note}` : ''}
        </li>
      ))}
    </ul>
  )
}

export function AppealLine({ appeal }: { appeal: AppealView }) {
  return (
    <div className="guidance-editor__nested">
      <div className="guidance-admin__actions">
        <strong>الاعتراض</strong>
        <Badge tone={APPEAL_TONE[appeal.status]}>{GUIDANCE_APPEAL_STATUS_LABELS[appeal.status]}</Badge>
      </div>
      <span>{appeal.reason}</span>
      {appeal.resolution ? <span>القرار: {appeal.resolution}</span> : <span className="guidance-admin__muted">يبتّ فيه مالك المسار — لا مرشدك الذي راجع.</span>}
    </div>
  )
}

/** `passedLabel`: «اجتيزت» للمرحلة، و«اعتُمد»/«قُبل» لتصميم المشروع وتنفيذه. */
export function ReviewResult({ review, passedLabel = 'اجتيزت' }: { review: MilestoneReview; passedLabel?: string }) {
  const passed = review.decision === 'PASSED'
  return (
    <div className="guidance-editor__nested">
      <div className="guidance-admin__actions">
        <Badge tone={passed ? 'success' : 'warning'}>{passed ? passedLabel : 'مطلوب تعديل'}</Badge>
        {review.scorePercent !== null ? (
          <span>
            النتيجة: {ar(review.scorePercent)}٪{review.criticalMet === false ? ' — معيار حرج غير مستوفى' : ''}
          </span>
        ) : null}
      </div>
      <ScoreLines scores={review.scores} />
      <span>ملاحظة المرشد: {review.feedback}</span>
      {review.dueAt ? <span>موعد إعادة التسليم المتفق عليه: {riyadhDayLabel(review.dueAt)}</span> : null}
      {review.internalNotes ? <span className="guidance-admin__muted">داخلي: {review.internalNotes}</span> : null}
    </div>
  )
}

export function Attempt({
  submission,
  label,
  passedLabel,
  children,
}: {
  submission: MilestoneSubmission
  label?: string
  passedLabel?: string
  children?: ReactNode
}) {
  return (
    <div className="guidance-progress__attempt">
      <strong>
        {label ? `${label} — ` : ''}المحاولة {ar(submission.attempt)} · {riyadhDayLabel(submission.submittedAt)}
      </strong>
      <EvidenceList submission={submission} />
      {submission.note ? <span className="guidance-admin__muted">ملاحظة الطالب: {submission.note}</span> : null}
      {!submission.review && submission.reviewDueAt ? <span className="guidance-admin__muted">موعد المراجعة: {riyadhDayLabel(submission.reviewDueAt)}، {riyadhTimeLabel(submission.reviewDueAt)} بتوقيت الرياض.</span> : null}
      {submission.review ? <ReviewResult review={submission.review} passedLabel={passedLabel} /> : <span className="guidance-admin__muted">بانتظار مراجعة المرشد.</span>}
      {submission.review?.appeal ? <AppealLine appeal={submission.review.appeal} /> : null}
      {children}
    </div>
  )
}

export function Section({ title, text }: { title: string; text: string | null }) {
  if (!text) return null
  return (
    <section className="guidance-progress__section">
      <h3>{title}</h3>
      <p className="guidance-progress__text">{text}</p>
    </section>
  )
}

/** خطوات متتالية بعلامة لما اكتمل منها. */
export function Steps({ items, label = 'مراحل البداية' }: { items: { label: string; done: boolean }[]; label?: string }) {
  return (
    <ol className="guidance-journey__steps" aria-label={label}>
      {items.map((s, i) => (
        <li key={s.label} className={s.done ? 'is-done' : ''}>
          <span aria-hidden="true">{s.done ? '✓' : ar(i + 1)}</span>
          {s.label}
          <span className="visually-hidden">{s.done ? ' (مكتملة)' : ''}</span>
        </li>
      ))}
    </ol>
  )
}

/** معايير الـRubric بدرجاتها، والنتيجة كما سيحسبها الخادم قبل الحفظ. */
export function RubricScoring({
  criteria,
  passingScore,
  levels,
  setLevels,
}: {
  criteria: Criterion[]
  passingScore: number | null
  levels: LevelChoice
  setLevels: (levels: LevelChoice) => void
}) {
  if (criteria.length === 0) return null
  const preview = scorePreview(criteria, levels)
  const blocked = passBlock(preview, passingScore)
  return (
    <fieldset className="guidance-editor__nested">
      <legend style={{ fontWeight: 800 }}>معايير الـRubric</legend>
      {criteria.map((c) => (
        <SelectField
          key={c.id}
          id={`crit-${c.id}`}
          label={`${c.title} (${ar(c.weight)}٪${c.isCritical ? ' · حرج' : ''})`}
          hint={c.description ?? undefined}
          value={levels[c.id] === undefined ? '' : String(levels[c.id])}
          onChange={(e) => setLevels({ ...levels, [c.id]: Number(e.target.value) })}
        >
          <option value="" disabled>اختر الدرجة</option>
          {GUIDANCE_CRITERION_LEVELS.map((l) => (
            <option key={l} value={l}>{ar(l)} — {GUIDANCE_CRITERION_LEVEL_LABELS[l]}</option>
          ))}
        </SelectField>
      ))}
      <p className={preview.complete && blocked ? 'guidance-editor__weight guidance-editor__weight--bad' : 'guidance-editor__weight guidance-editor__weight--ok'} role="status">
        {preview.scorePercent === null || passingScore === null
          ? 'قيّم كل المعايير لتظهر النتيجة.'
          : `النتيجة ${ar(preview.scorePercent)}٪ — حدّ النجاح ${ar(passingScore)}٪.${blocked ? ` ${blocked}` : ' يجوز الاجتياز.'}`}
      </p>
    </fieldset>
  )
}

/** اعتراض الطالب على آخر مراجعة طلبت تعديلاً — يبتّ فيه مالك المسار. */
export function AppealForm({ reviewId, busy, act }: { reviewId: string; busy: boolean; act: Act }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  return (
    <div className="guidance-admin__form">
      <div>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen((o) => !o)}>
          {open ? 'تراجع' : 'أعترض على هذا التقييم'}
        </Button>
      </div>
      {open ? (
        <>
          <TextAreaField
            id="appeal-reason"
            label="ما الخطأ في التقييم؟"
            hint="اذكر المعيار والدليل. يبتّ فيه مالك المسار، ولا يُسلَّم جديد حتى يُبتّ — ولا تُحتسب محاولة."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await backendPost(`/guidance/reviews/${reviewId}/appeal`, { reason })
                  return 'أُرسل اعتراضك. يصلك إشعار بالقرار.'
                })
              }
            >
              أرسل الاعتراض
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}
