import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Avatar } from '../components/Avatar/Avatar'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { InputField, SelectField, TextAreaField } from '../components/InputField/InputField'
import { Modal } from '../components/Modal/Modal'
import { PlainProse } from '../components/PlainProse/PlainProse'
import { BackendError, backendErrorMessage, backendGet, backendPatch, backendPost } from '../lib/backendClient'
import { safeExternalUrl } from '../lib/bootcampLearning'
import { formatArNumber } from '../lib/formatAr'
import {
  DEFAULT_FILTERS,
  EMPTY_COUNTS,
  EVENT_LABELS,
  READINESS_LABELS,
  REVIEW_PAGE_SIZE,
  REVIEW_TABS,
  ROLE_LABELS,
  activeFilterCount,
  availableActions,
  buildReviewQuery,
  decisionMeta,
  describeImpact,
  editableStatuses,
  formatRiyadh,
  requiresReason,
  reviewChanges,
  riyadhLocalToIso,
  snapshotChanges,
  statusMeta,
  type FilterOptions,
  type ImpactPreview,
  type ReviewDetail,
  type ReviewFilters,
  type ReviewListItem,
  type ReviewListResult,
  type SubmissionStatus,
} from '../lib/submissionReview'
import './mentor-submissions-center.css'

type ListState =
  | { kind: 'loading'; data: ReviewListResult | null }
  | { kind: 'ready'; data: ReviewListResult }
  | { kind: 'error'; message: string; data: ReviewListResult | null }

const SEARCH_DEBOUNCE_MS = 350

/**
 * مركز التسليمات والتقييمات — كل تسليمات نطاق المرشد لا الجديدة وحدها.
 *
 * كانت الصفحة تعرض `SUBMITTED` وحده، فالمشروع المقيّم يختفي بعد حفظه ولا
 * طريق لتعديله أو إعادة فتحه إلا عبر الإدارة. هنا: تبويبات بعدّادات من الخادم،
 * وبحث وتصفية وترقيم من الخادم، ولوحة تسليم بسجلّه وأثره على الشهادة.
 */
export function MentorSubmissionsCenter({ audience = 'mentor' }: { audience?: 'mentor' | 'admin' } = {}) {
  const [filters, setFilters] = useState<ReviewFilters>(DEFAULT_FILTERS)
  const [searchDraft, setSearchDraft] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [list, setList] = useState<ListState>({ kind: 'loading', data: null })
  const [options, setOptions] = useState<FilterOptions>({ courses: [] })
  const [openId, setOpenId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string>('')
  const [reloadKey, setReloadKey] = useState(0)
  const requestRef = useRef(0)

  const query = useMemo(() => buildReviewQuery(filters), [filters])

  // البحث يُرسل بعد توقّف الكتابة لا مع كل حرف.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) =>
        current.q === searchDraft ? current : { ...current, q: searchDraft, page: 1 },
      )
    }, SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [searchDraft])

  useEffect(() => {
    const ticket = ++requestRef.current
    setList((current) => ({ kind: 'loading', data: current.data }))
    backendGet<ReviewListResult>(`/assignments/submissions/review?${query}`)
      .then((data) => {
        if (ticket !== requestRef.current) return
        // صفحةٌ أفرغها تقييمٌ أو تصفية: نتراجع إلى آخر صفحة موجودة.
        if (!data.items.length && data.totalPages > 0 && filters.page > data.totalPages) {
          setFilters((current) => ({ ...current, page: data.totalPages }))
          return
        }
        setList({ kind: 'ready', data })
      })
      .catch((error) => {
        if (ticket !== requestRef.current) return
        setList((current) => ({
          kind: 'error',
          message: backendErrorMessage(error, 'تعذّر تحميل التسليمات'),
          data: current.data,
        }))
      })
  }, [query, reloadKey, filters.page])

  useEffect(() => {
    backendGet<FilterOptions>('/assignments/submissions/review/filters')
      .then(setOptions)
      .catch(() => setOptions({ courses: [] }))
  }, [])

  const reload = useCallback(() => setReloadKey((key) => key + 1), [])
  const update = (patch: Partial<ReviewFilters>) =>
    setFilters((current) => ({ ...current, ...patch, page: patch.page ?? 1 }))

  const data = list.data
  const counts = data?.counts ?? EMPTY_COUNTS
  const assignmentsForCourse = filters.courseId
    ? options.courses.find((course) => course.id === filters.courseId)?.assignments ?? []
    : options.courses.flatMap((course) => course.assignments)
  const filterCount = activeFilterCount(filters)

  return (
    <section className="review-center" aria-labelledby="review-center-title">
      <header className="review-center__head">
        <div>
          <h2 id="review-center-title">مركز التسليمات والتقييمات</h2>
          <p>
            {audience === 'admin'
              ? 'كل تسليمات المعسكرات: تابع التقييمات وسجلّها، ونفّذ ما يتجاوز صلاحية المرشد كسحب أساس شهادة صادرة بإقرار موثّق.'
              : 'كل تسليمات طلابك في مكان واحد: قيّم الجديد، وعدّل تقييماً سابقاً بسبب موثّق، أو أعِد فتح تسليم لطالب بعينه.'}
          </p>
        </div>
      </header>

      <div className="review-center__tabs" role="tablist" aria-label="تصنيف التسليمات">
        {REVIEW_TABS.map((tab) => {
          const selected = filters.tab === tab.key
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`review-tab ${selected ? 'review-tab--active' : ''}`}
              title={tab.hint}
              onClick={() => update({ tab: tab.key })}
            >
              <span>{tab.label}</span>
              <span className="review-tab__count" aria-label={`${counts[tab.key]} تسليم`}>
                {formatArNumber(counts[tab.key])}
              </span>
            </button>
          )
        })}
      </div>

      <div className="review-filters" role="search">
        <div className="review-filters__main">
          <InputField
            label="بحث باسم الطالب"
            type="search"
            value={searchDraft}
            maxLength={100}
            placeholder="مثال: خالد"
            onChange={(event) => setSearchDraft(event.target.value)}
          />
          <SelectField
            label="المعسكر أو الدورة"
            value={filters.courseId}
            onChange={(event) => update({ courseId: event.target.value, assignmentId: '' })}
          >
            <option value="">كل المعسكرات</option>
            {options.courses.map((course) => (
              <option key={course.id} value={course.id}>{course.title}</option>
            ))}
          </SelectField>
          <SelectField
            label="الواجب أو المشروع"
            value={filters.assignmentId}
            onChange={(event) => update({ assignmentId: event.target.value })}
          >
            <option value="">كل المهام</option>
            {assignmentsForCourse.map((assignment) => (
              <option key={assignment.id} value={assignment.id}>
                {assignment.kind === 'PROJECT' ? 'مشروع: ' : 'واجب: '}{assignment.title}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="قرار الاجتياز"
            value={filters.decision}
            onChange={(event) => update({ decision: event.target.value as ReviewFilters['decision'] })}
          >
            <option value="">الكل</option>
            <option value="PASSED">اجتاز</option>
            <option value="NOT_PASSED">يحتاج تعديل</option>
            <option value="UNDECIDED">بلا قرار</option>
          </SelectField>
        </div>
        <div className="review-filters__bar">
          <button
            type="button"
            className="review-filters__toggle"
            aria-expanded={showAdvanced}
            aria-controls="review-filters-advanced"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? 'إخفاء التصفية بالتاريخ والنوع' : 'التصفية بالتاريخ والنوع'}
          </button>
          {filterCount ? (
            <button
              type="button"
              className="review-filters__clear"
              onClick={() => {
                setSearchDraft('')
                setFilters({ ...DEFAULT_FILTERS, tab: filters.tab })
              }}
            >
              مسح التصفية ({formatArNumber(filterCount)})
            </button>
          ) : null}
        </div>
        {showAdvanced ? (
          <div className="review-filters__advanced" id="review-filters-advanced">
            <SelectField
              label="النوع"
              value={filters.kind}
              onChange={(event) => update({ kind: event.target.value as ReviewFilters['kind'] })}
            >
              <option value="">الواجبات والمشاريع</option>
              <option value="HOMEWORK">الواجبات</option>
              <option value="PROJECT">المشاريع</option>
            </SelectField>
            <InputField label="سُلِّم من" type="date" value={filters.submittedFrom} onChange={(e) => update({ submittedFrom: e.target.value })} />
            <InputField label="سُلِّم إلى" type="date" value={filters.submittedTo} onChange={(e) => update({ submittedTo: e.target.value })} />
            <InputField label="قُيِّم من" type="date" value={filters.reviewedFrom} onChange={(e) => update({ reviewedFrom: e.target.value })} />
            <InputField label="قُيِّم إلى" type="date" value={filters.reviewedTo} onChange={(e) => update({ reviewedTo: e.target.value })} />
          </div>
        ) : null}
      </div>

      {notice ? (
        <p className="review-center__notice" role="status">
          {notice}
          <button type="button" aria-label="إخفاء الرسالة" onClick={() => setNotice('')}>✕</button>
        </p>
      ) : null}

      <div className="review-results" aria-busy={list.kind === 'loading'}>
        {list.kind === 'error' ? (
          <div className="review-results__error" role="alert">
            <p>{list.message}</p>
            <Button size="sm" variant="secondary" onClick={reload}>أعد المحاولة</Button>
          </div>
        ) : null}
        {!data && list.kind === 'loading' ? <ReviewListSkeleton /> : null}
        {data ? (
          <>
            <p className="review-results__summary" aria-live="polite">
              {list.kind === 'loading'
                ? 'جارٍ التحديث…'
                : `${formatArNumber(data.total)} تسليم${filterCount ? ' مطابق للتصفية' : ''}`}
            </p>
            {data.items.length ? (
              <ul className="review-list">
                {data.items.map((item) => (
                  <ReviewRow key={item.id} item={item} onOpen={() => setOpenId(item.id)} />
                ))}
              </ul>
            ) : list.kind !== 'loading' ? (
              <EmptyResults tab={filters.tab} filtered={filterCount > 0} />
            ) : null}
            {data.totalPages > 1 ? (
              <nav className="review-pagination" aria-label="صفحات التسليمات">
                <Button size="sm" variant="ghost" disabled={filters.page <= 1 || list.kind === 'loading'} onClick={() => update({ page: filters.page - 1 })}>
                  السابق
                </Button>
                <span>
                  صفحة {formatArNumber(filters.page)} من {formatArNumber(data.totalPages)}
                </span>
                <Button size="sm" variant="ghost" disabled={filters.page >= data.totalPages || list.kind === 'loading'} onClick={() => update({ page: filters.page + 1 })}>
                  التالي
                </Button>
              </nav>
            ) : null}
          </>
        ) : null}
      </div>

      {openId ? (
        <SubmissionPanel
          id={openId}
          onClose={() => setOpenId(null)}
          onSaved={(message) => {
            setNotice(message)
            reload()
          }}
        />
      ) : null}
    </section>
  )
}

function ReviewListSkeleton() {
  return (
    <ul className="review-list" aria-hidden="true">
      {Array.from({ length: 4 }, (_, i) => (
        <li key={i} className="review-row review-row--skeleton">
          <span /><span /><span />
        </li>
      ))}
    </ul>
  )
}

function EmptyResults({ tab, filtered }: { tab: ReviewFilters['tab']; filtered: boolean }) {
  const text = filtered
    ? 'لا تسليمات تطابق التصفية الحالية — جرّب توسيعها أو مسحها.'
    : tab === 'PENDING'
      ? 'لا تسليمات بانتظار تقييمك الآن. أحسنت!'
      : tab === 'RETURNED'
        ? 'لا تسليمات معادة للتعديل حالياً.'
        : 'لا تسليمات في هذا التصنيف بعد.'
  return <p className="review-empty">{text}</p>
}

function ReviewRow({ item, onOpen }: { item: ReviewListItem; onOpen: () => void }) {
  const status = statusMeta(item.status)
  const decision = decisionMeta(item.assignment.kind, item.certificatePassed)
  return (
    <li className="review-row">
      <div className="review-row__student">
        <Avatar name={item.student.fullName} src={item.student.avatarUrl ?? undefined} size="sm" />
        <div>
          <strong>{item.student.fullName}</strong>
          <span>{item.assignment.course.title}</span>
        </div>
      </div>
      <div className="review-row__work">
        <span className="review-row__kind">{item.assignment.kind === 'PROJECT' ? 'مشروع' : 'واجب'}{item.assignment.isRequired ? ' · مطلوب للشهادة' : ''}</span>
        <strong>{item.assignment.title}</strong>
        <span>
          سُلِّم {formatRiyadh(item.submittedAt, false)}
          {item.attempt > 1 ? ` · النسخة ${formatArNumber(item.attempt)}` : ''}
        </span>
      </div>
      <div className="review-row__state">
        <Badge tone={status.tone}>{status.label}</Badge>
        {decision ? <Badge tone={decision.tone}>{decision.label}</Badge> : null}
      </div>
      <div className="review-row__score">
        {item.score == null ? <span className="review-muted">بلا درجة</span> : (
          <strong>{formatArNumber(item.score)}<small> / {formatArNumber(item.assignment.maxScore)}</small></strong>
        )}
      </div>
      <div className="review-row__action">
        <Button size="sm" variant={item.status === 'SUBMITTED' ? 'primary' : 'secondary'} onClick={onOpen}>
          {item.status === 'SUBMITTED' ? 'تقييم' : 'عرض وإدارة'}
          <span className="visually-hidden"> — {item.student.fullName}: {item.assignment.title}</span>
        </Button>
      </div>
    </li>
  )
}

// ─────────────────────────── لوحة التسليم ───────────────────────────

type Mode =
  | { kind: 'view' }
  | { kind: 'review' }
  | { kind: 'edit' }
  | { kind: 'reopen' }
  | { kind: 'confirm'; action: PendingAction }

type ReviewDraft = { score: string; decision: '' | 'passed' | 'revision'; feedback: string; status: 'GRADED' | 'REVIEWED' | 'RETURNED'; reason: string }
type ReopenDraft = { reason: string; instructions: string; dueAt: string }

type PendingAction =
  | { type: 'review'; body: Record<string, unknown>; next: { status: SubmissionStatus; score: number; certificatePassed: boolean | null; feedback: string | null } }
  | { type: 'reopen'; body: Record<string, unknown> }

function SubmissionPanel({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: (message: string) => void }) {
  const [detail, setDetail] = useState<ReviewDetail | null>(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<Mode>({ kind: 'view' })
  const [review, setReview] = useState<ReviewDraft>({ score: '', decision: '', feedback: '', status: 'GRADED', reason: '' })
  const [reopen, setReopen] = useState<ReopenDraft>({ reason: '', instructions: '', dueAt: '' })
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<ImpactPreview | null>(null)
  const [previewError, setPreviewError] = useState('')
  const [acknowledged, setAcknowledged] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoadError('')
    backendGet<ReviewDetail>(`/assignments/submissions/${id}`)
      .then((value) => {
        if (!cancelled) setDetail(value)
      })
      .catch((error) => {
        if (!cancelled) setLoadError(backendErrorMessage(error, 'تعذّر تحميل التسليم'))
      })
    return () => {
      cancelled = true
    }
  }, [id, reloadKey])

  const close = () => {
    if (!busy) onClose()
  }

  function startReview(kind: 'review' | 'edit') {
    if (!detail) return
    setReview({
      score: detail.score == null ? '' : String(detail.score),
      decision: detail.certificatePassed === true ? 'passed' : detail.certificatePassed === false ? 'revision' : '',
      feedback: detail.feedback ?? '',
      status: kind === 'edit' ? (detail.status === 'SUBMITTED' ? 'GRADED' : (detail.status as ReviewDraft['status'])) : 'GRADED',
      reason: '',
    })
    setFormError('')
    setMode({ kind })
  }

  function startReopen() {
    setReopen({ reason: '', instructions: '', dueAt: '' })
    setFormError('')
    setMode({ kind: 'reopen' })
  }

  /** يتحقق من النموذج ويبني الطلب؛ التعديل وإعادة الفتح يمرّان بالتأكيد. */
  function prepareReview(status: ReviewDraft['status']): PendingAction | null {
    if (!detail) return null
    const isProject = detail.assignment.kind === 'PROJECT'
    const score = Number(review.score)
    if (!review.score.trim() || !Number.isInteger(score) || score < 0 || score > detail.assignment.maxScore) {
      setFormError(`أدخل درجة صحيحة من ٠ إلى ${formatArNumber(detail.assignment.maxScore)}`)
      return null
    }
    if (isProject && status !== 'RETURNED' && !review.decision) {
      setFormError('اختر قراراً صريحاً لاجتياز المشروع')
      return null
    }
    const needsReason = requiresReason(detail.status, status)
    if (needsReason && review.reason.trim().length < 5) {
      setFormError('اكتب سبب تعديل التقييم (٥ أحرف على الأقل) — يُحفظ في السجلّ')
      return null
    }
    const certificatePassed = isProject ? (status === 'RETURNED' ? false : review.decision === 'passed') : null
    const feedback = review.feedback.trim() || null
    setFormError('')
    return {
      type: 'review',
      body: {
        score,
        status,
        feedback: feedback ?? undefined,
        ...(isProject ? { certificatePassed } : {}),
        ...(needsReason ? { reason: review.reason.trim() } : {}),
        expectedVersion: detail.version,
      },
      next: { status, score, certificatePassed, feedback },
    }
  }

  function prepareReopen(): PendingAction | null {
    if (!detail) return null
    if (reopen.reason.trim().length < 5) {
      setFormError('اكتب سبب إعادة الفتح (٥ أحرف على الأقل) — سيظهر للطالب')
      return null
    }
    let dueIso: string | null = null
    if (reopen.dueAt) {
      dueIso = riyadhLocalToIso(reopen.dueAt)
      if (!dueIso || new Date(dueIso).getTime() <= Date.now()) {
        setFormError('اختر موعداً في المستقبل لإعادة التسليم، أو اتركه فارغاً')
        return null
      }
    }
    setFormError('')
    return {
      type: 'reopen',
      body: {
        reason: reopen.reason.trim(),
        instructions: reopen.instructions.trim() || undefined,
        resubmitDueAt: dueIso,
        expectedVersion: detail.version,
      },
    }
  }

  async function toConfirm(action: PendingAction | null) {
    if (!action || !detail) return
    setPreview(null)
    setPreviewError('')
    setAcknowledged(false)
    setMode({ kind: 'confirm', action })
    try {
      const body = action.type === 'reopen'
        ? { action: 'REOPEN' }
        : { action: 'REVIEW', status: action.next.status, certificatePassed: action.next.certificatePassed ?? undefined }
      setPreview(await backendPost<ImpactPreview>(`/assignments/submissions/${detail.id}/impact`, body))
    } catch (error) {
      setPreviewError(backendErrorMessage(error, 'تعذّر حساب أثر العملية على الشهادة'))
    }
  }

  async function execute(action: PendingAction) {
    if (!detail || busy) return
    setBusy(true)
    setFormError('')
    try {
      const body = acknowledged ? { ...action.body, acknowledgeIssuedCertificate: true } : action.body
      if (action.type === 'review') {
        await backendPatch(`/assignments/submissions/${detail.id}/review`, body)
      } else {
        await backendPost(`/assignments/submissions/${detail.id}/reopen`, body)
      }
      const message =
        action.type === 'reopen'
          ? `أُعيد فتح تسليم ${detail.student.fullName} وأُشعر بالسبب.`
          : detail.status === 'SUBMITTED'
            ? `حُفظ تقييم ${detail.student.fullName}.`
            : `حُدّث تقييم ${detail.student.fullName} وحُفظ السبب في السجلّ.`
      onSaved(message)
      setMode({ kind: 'view' })
      setReloadKey((key) => key + 1)
    } catch (error) {
      const stale = error instanceof BackendError && error.status === 409 && error.code === 'SUBMISSION_STALE'
      setFormError(backendErrorMessage(error, 'تعذّر الحفظ'))
      if (stale) setReloadKey((key) => key + 1)
    } finally {
      setBusy(false)
    }
  }

  const title = detail ? `${detail.student.fullName} — ${detail.assignment.title}` : 'التسليم'

  return (
    <Modal open title={title} onClose={close} size="lg">
      {loadError ? (
        <div className="review-results__error" role="alert">
          <p>{loadError}</p>
          <Button size="sm" variant="secondary" onClick={() => setReloadKey((k) => k + 1)}>أعد المحاولة</Button>
        </div>
      ) : !detail ? (
        <p role="status" className="review-muted">جارٍ تحميل التسليم…</p>
      ) : (
        <div className="review-panel">
          <PanelSummary detail={detail} />
          {mode.kind === 'view' ? (
            <>
              <SubmissionBody detail={detail} />
              <PanelActions detail={detail} onReview={() => startReview('review')} onEdit={() => startReview('edit')} onReopen={startReopen} />
              <HistoryTimeline detail={detail} />
            </>
          ) : null}
          {mode.kind === 'review' || mode.kind === 'edit' ? (
            <ReviewForm
              detail={detail}
              mode={mode.kind}
              draft={review}
              onChange={(patch) => setReview((d) => ({ ...d, ...patch }))}
              error={formError}
              busy={busy}
              onCancel={() => setMode({ kind: 'view' })}
              onSubmit={(status) => {
                const action = prepareReview(status)
                if (!action) return
                // التقييم الأول لتسليم جديد يُحفظ مباشرة؛ تعديل ما قُيّم يمرّ بالتأكيد.
                if (mode.kind === 'review') void execute(action)
                else void toConfirm(action)
              }}
            />
          ) : null}
          {mode.kind === 'reopen' ? (
            <ReopenForm
              detail={detail}
              draft={reopen}
              onChange={(patch) => setReopen((d) => ({ ...d, ...patch }))}
              error={formError}
              onCancel={() => setMode({ kind: 'view' })}
              onSubmit={() => void toConfirm(prepareReopen())}
            />
          ) : null}
          {mode.kind === 'confirm' ? (
            <ConfirmStep
              detail={detail}
              action={mode.action}
              preview={preview}
              previewError={previewError}
              acknowledged={acknowledged}
              onAcknowledge={setAcknowledged}
              error={formError}
              busy={busy}
              onBack={() => setMode({ kind: mode.action.type === 'reopen' ? 'reopen' : 'edit' })}
              onConfirm={() => void execute(mode.action)}
            />
          ) : null}
        </div>
      )}
    </Modal>
  )
}

function PanelSummary({ detail }: { detail: ReviewDetail }) {
  const status = statusMeta(detail.status)
  const decision = decisionMeta(detail.assignment.kind, detail.certificatePassed)
  const readiness = detail.certificate?.issued
    ? READINESS_LABELS.ISSUED
    : detail.certificate
      ? READINESS_LABELS[detail.certificate.status.status]
      : null
  return (
    <div className="review-summary">
      <div className="review-summary__badges">
        <Badge tone={status.tone}>{status.label}</Badge>
        {decision ? <Badge tone={decision.tone}>{decision.label}</Badge> : null}
        <Badge tone="gray">{detail.assignment.kind === 'PROJECT' ? 'مشروع' : 'واجب'}{detail.assignment.isRequired ? ' مطلوب للشهادة' : ''}</Badge>
        {detail.attempt > 1 ? <Badge tone="info">النسخة {formatArNumber(detail.attempt)}</Badge> : null}
      </div>
      <dl className="review-summary__facts">
        <div><dt>المعسكر</dt><dd>{detail.assignment.course.title}</dd></div>
        <div><dt>الدرجة</dt><dd>{detail.score == null ? '—' : `${formatArNumber(detail.score)} من ${formatArNumber(detail.assignment.maxScore)}`}</dd></div>
        <div><dt>سُلِّم</dt><dd>{formatRiyadh(detail.submittedAt)}</dd></div>
        <div><dt>آخر تقييم</dt><dd>{detail.reviewedAt ? `${formatRiyadh(detail.reviewedAt)}${detail.reviewedBy ? ` · ${detail.reviewedBy.fullName}` : ''}` : '—'}</dd></div>
      </dl>
      {readiness ? (
        <div className={`review-cert review-cert--${readiness.tone}`}>
          <strong>الشهادة: {readiness.label}</strong>
          {detail.certificate?.issued ? (
            <span>رقم {detail.certificate.issued.certificateNumber} — صدرت {formatRiyadh(detail.certificate.issued.issuedAt, false)}. لا يغيّرها أي تعديل هنا.</span>
          ) : detail.certificate ? (
            <span>
              المشاريع المعتمدة {formatArNumber(detail.certificate.status.projectsPassed)} من {formatArNumber(detail.certificate.status.projectsTotal)}
              {' · '}الأعمال المطلوبة {formatArNumber(detail.certificate.status.requiredDone)} من {formatArNumber(detail.certificate.status.requiredTotal)}
            </span>
          ) : null}
        </div>
      ) : null}
      {detail.status === 'RETURNED' && detail.reopenReason ? (
        <div className="review-reopen-note">
          <strong>أُعيد فتحه للطالب {formatRiyadh(detail.reopenedAt)}</strong>
          <span>السبب: {detail.reopenReason}</span>
          {detail.resubmitDueAt ? <span>موعد إعادة التسليم: {formatRiyadh(detail.resubmitDueAt)}</span> : null}
        </div>
      ) : null}
    </div>
  )
}

function SubmissionBody({ detail }: { detail: ReviewDetail }) {
  const file = safeExternalUrl(detail.fileUrl)
  return (
    <div className="review-block">
      <h3>تسليم الطالب</h3>
      <div className="mentor-submission-preview">
        {detail.content ? <PlainProse source={detail.content} /> : null}
        {file ? <a href={file} target="_blank" rel="noreferrer">فتح الملف المرفق</a> : null}
        {!detail.content && !file ? <p>لم يرفق الطالب نصاً أو ملفاً.</p> : null}
      </div>
      {detail.feedback ? (
        <div className="review-feedback">
          <span>ملاحظات التقييم الحالي</span>
          <PlainProse source={detail.feedback} />
        </div>
      ) : null}
      {detail.reopenInstructions ? (
        <div className="review-feedback">
          <span>تعليمات إعادة الفتح</span>
          <PlainProse source={detail.reopenInstructions} />
        </div>
      ) : null}
      {[['معايير التقييم', detail.assignment.rubric], ['المخرجات المطلوبة', detail.assignment.deliverables], ['المتطلبات', detail.assignment.requirements]].map(([label, value]) =>
        value ? (
          <details key={label} className="review-brief">
            <summary>{label}</summary>
            <PlainProse source={value} />
          </details>
        ) : null,
      )}
    </div>
  )
}

function PanelActions({ detail, onReview, onEdit, onReopen }: { detail: ReviewDetail; onReview: () => void; onEdit: () => void; onReopen: () => void }) {
  const actions = availableActions(detail.status)
  return (
    <div className="review-actions">
      {actions.review ? <Button variant="primary" onClick={onReview}>تقييم التسليم</Button> : null}
      {actions.edit ? <Button variant="secondary" onClick={onEdit}>تعديل التقييم</Button> : null}
      {actions.reopen ? <Button variant="ghost" onClick={onReopen}>إعادة فتح التسليم</Button> : null}
      {detail.status === 'RETURNED' ? (
        <p className="review-muted">بانتظار نسخة معدّلة من الطالب — تعود إلى «بانتظار التقييم» فور إرسالها.</p>
      ) : null}
    </div>
  )
}

function ReviewForm({
  detail,
  mode,
  draft,
  onChange,
  error,
  busy,
  onCancel,
  onSubmit,
}: {
  detail: ReviewDetail
  mode: 'review' | 'edit'
  draft: ReviewDraft
  onChange: (patch: Partial<ReviewDraft>) => void
  error: string
  busy: boolean
  onCancel: () => void
  onSubmit: (status: ReviewDraft['status']) => void
}) {
  const isProject = detail.assignment.kind === 'PROJECT'
  const statuses = editableStatuses(detail.status)
  const needsReason = mode === 'edit' && requiresReason(detail.status, draft.status)
  return (
    <form
      className="review-form"
      // رسائل التحقق العربية الموحّدة بدل فقاعة المتصفح الأصلية.
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit(mode === 'edit' ? draft.status : 'GRADED')
      }}
    >
      <h3>{mode === 'edit' ? 'تعديل التقييم' : 'تقييم التسليم'}</h3>
      {mode === 'edit' ? <p className="review-muted">البيانات الحالية معبّأة مسبقاً. التقييم السابق يُحفظ كاملاً في السجلّ ولا يُستبدل.</p> : null}
      <div className="review-form__grid">
        <InputField
          label={`الدرجة من ${formatArNumber(detail.assignment.maxScore)}`}
          type="number"
          inputMode="numeric"
          min={0}
          max={detail.assignment.maxScore}
          required
          value={draft.score}
          onChange={(event) => onChange({ score: event.target.value })}
        />
        {isProject ? (
          <SelectField label="قرار اجتياز المشروع" value={draft.decision} onChange={(event) => onChange({ decision: event.target.value as ReviewDraft['decision'] })}>
            <option value="">اختر قراراً صريحاً</option>
            <option value="passed">اجتاز</option>
            <option value="revision">يحتاج تعديل</option>
          </SelectField>
        ) : null}
        {mode === 'edit' ? (
          <SelectField label="حالة التقييم" value={draft.status} onChange={(event) => onChange({ status: event.target.value as ReviewDraft['status'] })}>
            {statuses.map((status) => (
              <option key={status} value={status}>{statusMeta(status).label}</option>
            ))}
          </SelectField>
        ) : null}
      </div>
      <TextAreaField id="review-feedback" label="ملاحظات للطالب" rows={4} maxLength={5000} value={draft.feedback} onChange={(event) => onChange({ feedback: event.target.value })} />
      {needsReason ? (
        <TextAreaField
          id="review-reason"
          label="سبب التعديل (إلزامي — يُحفظ في سجلّ العمليات)"
          rows={2}
          maxLength={1000}
          required
          value={draft.reason}
          onChange={(event) => onChange({ reason: event.target.value })}
        />
      ) : null}
      {error ? <p role="alert" className="review-error">{error}</p> : null}
      <div className="review-actions">
        {mode === 'review' ? (
          <>
            <Button type="submit" variant="primary" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ التقييم النهائي'}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => onSubmit('REVIEWED')}>حفظ كمراجعة أوّلية</Button>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => onSubmit('RETURNED')}>إرجاع للتعديل</Button>
          </>
        ) : (
          <Button type="submit" variant="primary" disabled={busy}>مراجعة التغييرات</Button>
        )}
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>إلغاء</Button>
      </div>
    </form>
  )
}

function ReopenForm({
  detail,
  draft,
  onChange,
  error,
  onCancel,
  onSubmit,
}: {
  detail: ReviewDetail
  draft: ReopenDraft
  onChange: (patch: Partial<ReopenDraft>) => void
  error: string
  onCancel: () => void
  onSubmit: () => void
}) {
  return (
    <form
      className="review-form"
      // رسائل التحقق العربية الموحّدة بدل فقاعة المتصفح الأصلية.
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit()
      }}
    >
      <h3>إعادة فتح التسليم</h3>
      <p className="review-muted">
        تخصّ {detail.student.fullName} وهذه المهمة وحدهما: لا تمسّ بقية الطلاب ولا موعد المهمة العام. يتحوّل التسليم إلى «معاد للتعديل»
        {detail.assignment.kind === 'PROJECT' ? ' ويُلغى اعتماد اجتياز المشروع حتى تقيّم النسخة الجديدة' : ''}، ويبقى التقييم الحالي محفوظاً في السجلّ.
      </p>
      <TextAreaField id="reopen-reason" label="سبب إعادة الفتح (إلزامي — يظهر للطالب)" rows={2} maxLength={1000} required value={draft.reason} onChange={(event) => onChange({ reason: event.target.value })} />
      <TextAreaField id="reopen-instructions" label="تعليمات للطالب (اختياري)" rows={3} maxLength={5000} value={draft.instructions} onChange={(event) => onChange({ instructions: event.target.value })} />
      <InputField
        label="موعد إعادة التسليم لهذا الطالب (اختياري، بتوقيت الرياض)"
        type="datetime-local"
        value={draft.dueAt}
        hint="يظهر للطالب موعداً مقترحاً لنسخته المعدّلة، دون تمديد موعد المهمة لبقية الطلاب."
        onChange={(event) => onChange({ dueAt: event.target.value })}
      />
      {error ? <p role="alert" className="review-error">{error}</p> : null}
      <div className="review-actions">
        <Button type="submit" variant="primary">مراجعة قبل التنفيذ</Button>
        <Button type="button" variant="ghost" onClick={onCancel}>إلغاء</Button>
      </div>
    </form>
  )
}

function ConfirmStep({
  detail,
  action,
  preview,
  previewError,
  acknowledged,
  onAcknowledge,
  error,
  busy,
  onBack,
  onConfirm,
}: {
  detail: ReviewDetail
  action: PendingAction
  preview: ImpactPreview | null
  previewError: string
  acknowledged: boolean
  onAcknowledge: (value: boolean) => void
  error: string
  busy: boolean
  onBack: () => void
  onConfirm: () => void
}) {
  const changes =
    action.type === 'review'
      ? reviewChanges(detail.assignment.kind, detail.assignment.maxScore, detail, action.next)
      : reviewChanges(detail.assignment.kind, detail.assignment.maxScore, detail, {
          status: 'RETURNED',
          score: detail.score,
          certificatePassed: detail.assignment.kind === 'PROJECT' ? false : detail.certificatePassed,
          feedback: detail.feedback,
        })
  const impact = describeImpact(preview)
  const blocked = preview?.blocked === 'ADMIN_ONLY'
  const needsAck = preview?.blocked === 'ACKNOWLEDGE_REQUIRED'
  const canConfirm = !busy && !!preview && !blocked && (!needsAck || acknowledged)
  return (
    <div className="review-form" role="group" aria-labelledby="review-confirm-title">
      <h3 id="review-confirm-title">{action.type === 'reopen' ? 'تأكيد إعادة فتح التسليم' : 'تأكيد تعديل التقييم'}</h3>
      {changes.length ? (
        <table className="review-diff">
          <thead><tr><th scope="col">البند</th><th scope="col">الحالي</th><th scope="col">بعد الحفظ</th></tr></thead>
          <tbody>
            {changes.map((change) => (
              <tr key={change.label}><th scope="row">{change.label}</th><td>{change.from}</td><td>{change.to}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="review-muted">لا تغيير في الدرجة أو القرار أو الحالة.</p>
      )}
      {action.type === 'review' && typeof action.body.reason === 'string' ? (
        <p className="review-confirm-reason"><strong>السبب:</strong> {action.body.reason}</p>
      ) : null}
      {action.type === 'reopen' ? (
        <ul className="review-confirm-list">
          <li><strong>السبب للطالب:</strong> {String(action.body.reason)}</li>
          {action.body.instructions ? <li><strong>التعليمات:</strong> {String(action.body.instructions)}</li> : null}
          <li><strong>موعد إعادة التسليم:</strong> {action.body.resubmitDueAt ? formatRiyadh(String(action.body.resubmitDueAt)) : 'بلا موعد خاص'}</li>
          <li>سيصل الطالب إشعار بالسبب، وتظهر له خانة إعادة التسليم من جديد.</li>
        </ul>
      ) : null}
      {!preview && !previewError ? <p role="status" className="review-muted">جارٍ حساب الأثر على الشهادة…</p> : null}
      {previewError ? <p role="alert" className="review-error">{previewError}</p> : null}
      {impact ? (
        <div className={`review-impact review-impact--${impact.tone}`}>
          <strong>{impact.title}</strong>
          {impact.lines.map((line) => <span key={line}>{line}</span>)}
        </div>
      ) : null}
      {needsAck ? (
        <label className="review-ack">
          <input type="checkbox" checked={acknowledged} onChange={(event) => onAcknowledge(event.target.checked)} />
          <span>أُقرّ بأن الشهادة الصادرة لن تُعدَّل ولن تُسحب تلقائياً، وأن هذا الإقرار يُسجَّل باسمي.</span>
        </label>
      ) : null}
      {error ? <p role="alert" className="review-error">{error}</p> : null}
      <div className="review-actions">
        <Button variant={action.type === 'reopen' ? 'danger' : 'primary'} disabled={!canConfirm} onClick={onConfirm}>
          {busy ? 'جارٍ التنفيذ…' : action.type === 'reopen' ? 'تأكيد إعادة الفتح' : 'تأكيد حفظ التعديل'}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onBack}>رجوع للتعديل</Button>
      </div>
    </div>
  )
}

function HistoryTimeline({ detail }: { detail: ReviewDetail }) {
  return (
    <div className="review-block">
      <h3>سجلّ التسليم والتقييم</h3>
      {detail.history.length ? (
        <ol className="review-history">
          {detail.history.map((event) => {
            const changes = snapshotChanges(event, detail.assignment.maxScore)
            return (
              <li key={event.id}>
                <div className="review-history__head">
                  <strong>{EVENT_LABELS[event.type]}</strong>
                  <time dateTime={event.createdAt}>{formatRiyadh(event.createdAt)}</time>
                </div>
                <span className="review-muted">
                  {event.actor.name ?? 'مستخدم'} · {ROLE_LABELS[event.actor.role] ?? event.actor.role}
                  {event.attempt > 1 ? ` · النسخة ${formatArNumber(event.attempt)}` : ''}
                </span>
                {event.reason ? <p className="review-history__reason">السبب: {event.reason}</p> : null}
                {changes.length ? (
                  <ul className="review-history__changes">
                    {changes.map((change) => <li key={change.label}>{change.label}: {change.from} ← {change.to}</li>)}
                  </ul>
                ) : null}
                {(event.type === 'RESUBMITTED' && event.before) ? <PreviousVersion snapshot={event.before} /> : null}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="review-muted">لا سجلّ مفصّل لهذا التسليم بعد — قُيّم قبل تفعيل السجلّ، وكل عملية من الآن تُحفظ هنا.</p>
      )}
    </div>
  )
}

function PreviousVersion({ snapshot }: { snapshot: { content?: string | null; fileUrl?: string | null; score?: number | null } }): ReactNode {
  const file = safeExternalUrl(snapshot.fileUrl ?? null)
  if (!snapshot.content && !file) return null
  return (
    <details className="review-brief">
      <summary>النسخة السابقة{snapshot.score != null ? ` (قُيّمت ${formatArNumber(snapshot.score)})` : ''}</summary>
      {snapshot.content ? <PlainProse source={snapshot.content} /> : null}
      {file ? <a href={file} target="_blank" rel="noreferrer">ملف النسخة السابقة</a> : null}
    </details>
  )
}

export { REVIEW_PAGE_SIZE }
