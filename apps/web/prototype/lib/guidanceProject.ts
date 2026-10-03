import type { GuidanceEnrollmentStatus, GuidanceEvidenceType, GuidanceProjectStatus } from '@etra/validators'
import { dueAtIso, type Criterion, type MilestoneSubmission } from './guidanceProgress'

/**
 * المشروع النهائي في الواجهة — أنواع ردود الخادم وما يُعرض للطالب عن خطوته التالية.
 * مسار المشروع (بوابة التصميم والدفاع) وخصم دورات إعادة التسليم يقرّرهما الخادم.
 */

export type ProjectSubmission = MilestoneSubmission & { kind: 'PROJECT_DESIGN' | 'PROJECT' }

export type ProjectRubric = { id: string; key: string; title: string; passingScore: number; criteria: Criterion[] }

export type ProjectView = {
  id: string
  title: string
  brief: string
  deliverables: string
  evidenceTypes: GuidanceEvidenceType[]
  requiresDesign: boolean
  requiresDefense: boolean
  status: GuidanceProjectStatus
  dueAt: string | null
  acceptedAt: string | null
  passedAt: string | null
  defense: { notes: string; at: string; sessionId: string } | null
  rubric: ProjectRubric
  submissions: ProjectSubmission[]
}

export type ProjectCycles = { granted: number; available: number } | null

export type StudentProject = {
  enrollmentId: string
  trackTitle: string
  enrollmentStatus: GuidanceEnrollmentStatus
  hasMentor: boolean
  cycles: ProjectCycles
  project: ProjectView | null
  actions: {
    live: boolean
    canSubmitDesign: boolean
    canSubmitBuild: boolean
    nextUsesCycle: boolean
    noCycles: boolean
    appealOpen: boolean
    canAppeal: boolean
  }
}

export type MentorProject = {
  enrollmentId: string
  enrollmentStatus: GuidanceEnrollmentStatus
  endsAt: string | null
  trackTitle: string
  student: { fullName: string }
  gates: { requiresDesign: boolean; requiresDefense: boolean }
  rubrics: ProjectRubric[]
  cycles: ProjectCycles
  completedSessions: { id: string; startAt: string }[]
  project: ProjectView | null
  canAssign: boolean
}

const ar = (n: number) => n.toLocaleString('ar-SA')

export const PROJECT_TONE: Record<GuidanceProjectStatus, 'gray' | 'info' | 'brand' | 'warning' | 'success'> = {
  ASSIGNED: 'info',
  DESIGN_REVIEW: 'info',
  DESIGN_CHANGES: 'warning',
  BUILDING: 'brand',
  REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  DEFENSE: 'brand',
  PASSED: 'success',
}

const ORDER: GuidanceProjectStatus[] = ['ASSIGNED', 'DESIGN_REVIEW', 'DESIGN_CHANGES', 'BUILDING', 'REVIEW', 'CHANGES_REQUESTED', 'DEFENSE', 'PASSED']
const reached = (status: GuidanceProjectStatus, target: GuidanceProjectStatus) => ORDER.indexOf(status) >= ORDER.indexOf(target)

/** خطوات مسار المشروع بحسب ما تشمله الباقة: التصميم والدفاع يظهران حين يلزمان فقط. */
export function projectSteps(project: Pick<ProjectView, 'status' | 'requiresDesign' | 'requiresDefense'>): { label: string; done: boolean }[] {
  const accepted = project.status === 'DEFENSE' || project.status === 'PASSED'
  return [
    ...(project.requiresDesign ? [{ label: 'اعتماد التصميم', done: reached(project.status, 'BUILDING') }] : []),
    { label: 'قبول التنفيذ', done: accepted },
    ...(project.requiresDefense ? [{ label: 'الدفاع', done: project.status === 'PASSED' }] : []),
  ]
}

export function cyclesText(cycles: ProjectCycles): string {
  if (!cycles) return 'باقتك لا تشمل دورات إعادة تسليم للمشروع.'
  return `دورات إعادة التسليم المتبقية: ${ar(Math.max(0, cycles.available))} من ${ar(cycles.granted)}.`
}

/** ما على الطالب فعله الآن في مشروعه — سطر واحد واضح. */
export function projectNextStep(view: Pick<StudentProject, 'project' | 'actions'>): string {
  const { project, actions } = view
  if (!project) return 'يسند مرشدك مشروعك النهائي بعد اعتماد خطتك.'
  if (actions.appealOpen) return 'اعتراضك قيد البتّ — لا تسليم جديداً حتى يصلك القرار.'
  switch (project.status) {
    case 'ASSIGNED':
      return project.requiresDesign ? 'ابدأ بتسليم تصميم مشروعك — يعتمده مرشدك قبل التنفيذ.' : 'اعمل على مشروعك وسلّمه حين يكتمل.'
    case 'DESIGN_REVIEW':
      return 'تصميمك عند مرشدك للمراجعة.'
    case 'DESIGN_CHANGES':
      return 'مطلوب تعديل في التصميم — راجع ملاحظة مرشدك وأعد تسليمه (بلا خصم من رصيدك).'
    case 'BUILDING':
      return 'اعتُمد تصميمك — نفّذ المشروع وسلّمه.'
    case 'REVIEW':
      return 'مشروعك عند مرشدك للمراجعة.'
    case 'CHANGES_REQUESTED':
      return actions.noCycles
        ? 'مطلوب تعديل، واستُنفدت دورات إعادة التسليم في باقتك — تواصل مع مرشدك.'
        : 'مطلوب تعديل — راجع ملاحظة مرشدك. إعادة التسليم تستهلك دورة من باقتك.'
    case 'DEFENSE':
      return 'قُبل تنفيذ مشروعك — احجز جلسة مع مرشدك للدفاع عنه.'
    case 'PASSED':
      return 'اجتزت مشروعك النهائي.'
  }
}

export const pendingSubmission = (project: ProjectView | null) => project?.submissions.find((s) => s.status === 'SUBMITTED') ?? null

// ─────────────────────────────── وصف المشروع (المرشد) ───────────────────────────────

export type BriefDraft = {
  title: string
  brief: string
  deliverables: string
  rubricId: string
  evidenceTypes: GuidanceEvidenceType[]
  due: string
}

/** القيم الأولى للنموذج: من المشروع القائم، أو فارغة بأول Rubric في إصدار المسار. */
export function briefDraft(project: ProjectView | null, rubrics: ProjectRubric[]): BriefDraft {
  return {
    title: project?.title ?? '',
    brief: project?.brief ?? '',
    deliverables: project?.deliverables ?? '',
    rubricId: project?.rubric.id ?? rubrics[0]?.id ?? '',
    evidenceTypes: project?.evidenceTypes ?? ['GIT_COMMIT'],
    // التاريخ كما يراه المرشد في الرياض.
    due: project?.dueAt ? new Date(new Date(project.dueAt).getTime() + 3 * 3_600_000).toISOString().slice(0, 10) : '',
  }
}

export function briefPayload(draft: BriefDraft) {
  const dueAt = dueAtIso(draft.due)
  return {
    title: draft.title,
    brief: draft.brief,
    deliverables: draft.deliverables,
    rubricId: draft.rubricId,
    evidenceTypes: draft.evidenceTypes,
    ...(dueAt ? { dueAt } : {}),
  }
}
