import {
  GUIDANCE_COMMIT_EVIDENCE,
  GUIDANCE_EVIDENCE_FILE_MAX_BYTES,
  GUIDANCE_EVIDENCE_FILE_TYPES,
  GUIDANCE_LINK_ONLY_EVIDENCE,
  type GuidanceEvidenceFileRef,
  type GuidanceEnrollmentStatus,
  type GuidanceEvidenceType,
  type GuidancePlanStatus,
  type GuidanceStoredEvidence,
} from '@etra/validators'

/**
 * التحدي الأساسي والخطة في الواجهة — أنواع ردود الخادم وأدوات تحرير الخطة بلا حالة.
 * الشروط نفسها يفرضها الخادم؛ هنا تُعرض قبل الحفظ كي لا يُفاجأ أحد بالرفض.
 */

/** صفّ دليل في نموذج التسليم: رابط يكتبه الطالب، أو ملف رفعه (`file`) — واحد منهما. */
export type EvidenceRow = { type: GuidanceEvidenceType; url: string; commitSha: string; note: string; file: GuidanceEvidenceFileRef | null; guidanceLabAttemptId?: string }

export type ReviewView = {
  decision: string
  startLevelKey: string | null
  scorePercent: number | null
  criticalMet: boolean | null
  scores: { criterionId: string; title: string; weight: number; isCritical: boolean; level: number; note?: string }[]
  feedback: string
  internalNotes?: string | null
  createdAt: string
}

export type SubmissionView = {
  id: string
  attempt: number
  evidence: GuidanceStoredEvidence[]
  note: string | null
  status: 'SUBMITTED' | 'REVIEWED'
  submittedAt: string
  reviewDueAt?: string | null
  review: ReviewView | null
}

export type PlanItemView = {
  milestoneId: string
  position: number
  title: string
  estimatedHours: number
  isRequired: boolean
  targetWeek: number | null
  note: string | null
}

export type PlanView = {
  id: string
  version: number
  revision: number
  status: GuidancePlanStatus
  startLevelKey: string
  summary: string
  reason: string | null
  changeRequest: string | null
  proposedAt: string | null
  approvedAt: string | null
  items: PlanItemView[]
  load: { totalHours: number; weeksNeeded: number | null; fits: boolean | null }
}

export type LevelView = { key: string; title: string; position: number }
export type TemplateMilestone = {
  id: string
  position: number
  title: string
  estimatedHours: number
  isRequired: boolean
  levelPosition: number | null
}

export type StudentJourney = {
  enrollmentId: string
  status: GuidanceEnrollmentStatus
  startsAt: string | null
  endsAt: string | null
  durationWeeks: number
  trackTitle: string
  hasMentor: boolean
  levels: LevelView[]
  baseline: { id: string; title: string; prompt: string; evidenceTypes: GuidanceEvidenceType[]; milestoneTitle: string } | null
  submissions: SubmissionView[]
  steps: {
    diagnosisDone: boolean
    baselineSubmitted: boolean
    baselineAssessed: boolean
    startLevelKey: string | null
    planInPreparation: boolean
    planApproved: boolean
  }
  plans: PlanView[]
}

export type MentorJourney = {
  enrollmentId: string
  userId: string
  status: GuidanceEnrollmentStatus
  startsAt: string | null
  endsAt: string | null
  durationWeeks: number
  weeklyHours: number | null
  student: { id: string; fullName: string; email: string }
  track: { title: string }
  package: { name: string }
  brief: unknown
  levels: LevelView[]
  template: TemplateMilestone[]
  baseline:
    | (StudentJourney['baseline'] & {
        criteria: { id: string; title: string; description: string | null; weight: number; isCritical: boolean }[]
      })
    | null
  submissions: SubmissionView[]
  diagnosisDone: boolean
  plans: PlanView[]
}

export const emptyEvidence = (type: GuidanceEvidenceType = 'GIT_COMMIT'): EvidenceRow => ({ type, url: '', commitSha: '', note: '', file: null })

export const needsCommit = (type: GuidanceEvidenceType) => (GUIDANCE_COMMIT_EVIDENCE as readonly string[]).includes(type)

/** الكود يثبته commit والعرض الحي رابط؛ ما سواهما يُثبَت برابط أو بملف مرفوع. */
export const acceptsFile = (type: GuidanceEvidenceType) => !(GUIDANCE_LINK_ONLY_EVIDENCE as readonly string[]).includes(type)

/** صيغ ملف الدليل لحقل الاختيار — الخادم يتحقق من المحتوى نفسه. */
export const EVIDENCE_FILE_ACCEPT = GUIDANCE_EVIDENCE_FILE_TYPES.join(',')

/** ما يمنع رفع الملف قبل إرساله — كي لا ينتظر الطالب رفعاً يُرفض. */
export function evidenceFileIssue(file: { size: number; type: string }): string | null {
  if (file.size === 0) return 'الملف فارغ.'
  if (file.size > GUIDANCE_EVIDENCE_FILE_MAX_BYTES) return 'حجم الملف يجب ألا يتجاوز ١٠ ميغابايت.'
  if (file.type && !(GUIDANCE_EVIDENCE_FILE_TYPES as readonly string[]).includes(file.type)) return 'الصيغ المقبولة: PDF أو PNG أو JPG أو WEBP.'
  return null
}

/** حجم الملف كما يُقرأ: كيلوبايت تحت الميغا، ثم ميغابايت بكسر واحد. */
export function fileSizeText(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('ar-SA')} ك.ب`
  return `${(Math.round((bytes / (1024 * 1024)) * 10) / 10).toLocaleString('ar-SA')} م.ب`
}

/** ما يُرسل: ملف مرفوع بمعرّفه أو رابط، والحقول الفارغة تُسقط، والـcommit لنوعَي الكود وحدهما. */
export function evidencePayload(rows: EvidenceRow[]) {
  return rows.map((r) => ({
    type: r.type,
      ...(r.type === 'LAB_RESULT' && r.guidanceLabAttemptId
        ? { guidanceLabAttemptId: r.guidanceLabAttemptId }
        : r.file && acceptsFile(r.type) ? { fileId: r.file.id } : { url: r.url.trim() }),
    ...(needsCommit(r.type) && r.commitSha.trim() ? { commitSha: r.commitSha.trim() } : {}),
    ...(r.note.trim() ? { note: r.note.trim() } : {}),
  }))
}

/** Keep evidence navigation inside the viewer's dashboard; the destination still authorizes access. */
export function guidanceLabEvidencePath(pathname: string, attemptId: string): string {
  const section = /^\/admin(?:\/|$)/.test(pathname) ? 'admin' : /^\/mentor(?:\/|$)/.test(pathname) ? 'mentor' : 'student'
  return `/${section}/guidance/labs?attemptId=${encodeURIComponent(attemptId)}${section === 'student' ? '' : '&panel=reviews'}`
}

export function levelTitle(levels: LevelView[], key: string | null): string {
  return levels.find((l) => l.key === key)?.title ?? '—'
}

// ─────────────────────────────── محرّر الخطة ───────────────────────────────

export type DraftItem = { milestoneId: string; targetWeek: string; note: string }

/** المرحلة إلزامية في نطاق مستوى البداية — لا تُزال من الخطة. */
export function lockedInPlan(m: TemplateMilestone, startLevelPosition: number): boolean {
  return m.isRequired && (m.levelPosition === null || m.levelPosition >= startLevelPosition)
}

export function draftFromPlan(plan: PlanView): DraftItem[] {
  return plan.items.map((i) => ({
    milestoneId: i.milestoneId,
    targetWeek: i.targetWeek === null ? '' : String(i.targetWeek),
    note: i.note ?? '',
  }))
}

export function toggleItem(items: DraftItem[], milestoneId: string, include: boolean, template: TemplateMilestone[]): DraftItem[] {
  if (!include) return items.filter((i) => i.milestoneId !== milestoneId)
  if (items.some((i) => i.milestoneId === milestoneId)) return items
  // المرحلة المضافة تأخذ مكانها بترتيب المسار بين المختارة.
  const order = new Map(template.map((m) => [m.id, m.position]))
  const next = [...items, { milestoneId, targetWeek: '', note: '' }]
  const pos = order.get(milestoneId) ?? Infinity
  const insertAt = items.findIndex((i) => (order.get(i.milestoneId) ?? Infinity) > pos)
  if (insertAt === -1) return next
  return [...items.slice(0, insertAt), next[next.length - 1]!, ...items.slice(insertAt)]
}

export function moveItem(items: DraftItem[], index: number, delta: -1 | 1): DraftItem[] {
  const target = index + delta
  if (target < 0 || target >= items.length) return items
  const next = [...items]
  ;[next[index], next[target]] = [next[target]!, next[index]!]
  return next
}

export function planPayload(items: DraftItem[], summary: string, expectedRevision: number) {
  return {
    expectedRevision,
    summary,
    items: items.map((i) => ({
      milestoneId: i.milestoneId,
      targetWeek: i.targetWeek.trim() ? Number(i.targetWeek) : null,
      ...(i.note.trim() ? { note: i.note.trim() } : {}),
    })),
  }
}

/** الحمل كما يراه المرشد أثناء التحرير — الخادم يعيده محسوباً بعد الحفظ. */
export function draftLoad(items: DraftItem[], template: TemplateMilestone[], weeklyHours: number | null, durationWeeks: number) {
  const hours = new Map(template.map((m) => [m.id, m.estimatedHours]))
  const totalHours = items.reduce((sum, i) => sum + (hours.get(i.milestoneId) ?? 0), 0)
  if (!weeklyHours) return { totalHours, weeksNeeded: null, fits: null }
  const weeksNeeded = Math.ceil(totalHours / weeklyHours)
  return { totalHours, weeksNeeded, fits: weeksNeeded <= durationWeeks }
}

const ar = (n: number) => n.toLocaleString('ar-SA')

export function loadText(load: { totalHours: number; weeksNeeded: number | null; fits: boolean | null }, durationWeeks: number): string {
  if (load.weeksNeeded === null) return `مجموع الساعات المقدّرة: ${ar(load.totalHours)} ساعة.`
  return load.fits
    ? `${ar(load.totalHours)} ساعة — نحو ${ar(load.weeksNeeded)} أسبوع بوقتك الأسبوعي، ضمن مدة الباقة (${ar(durationWeeks)} أسبوع).`
    : `${ar(load.totalHours)} ساعة تحتاج نحو ${ar(load.weeksNeeded)} أسبوع بوقتك الأسبوعي — أطول من مدة الباقة (${ar(durationWeeks)} أسبوع). راجِعا الخطة أو وقتك المتاح.`
}
