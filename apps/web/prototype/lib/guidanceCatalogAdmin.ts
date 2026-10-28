import {
  GUIDANCE_TRACK_FAMILY_LABELS,
  type GuidanceContentStatus,
  type GuidanceEvidenceType,
  type GuidanceTrackFamily,
  type GuidanceVersionAction,
  type GuidanceVersionContent,
} from '@etra/validators'

/**
 * نموذج لوحة كتالوج «إرشاد إترا» — منطق نقيّ مستخرج من الصفحات لأن `vitest`
 * هنا يطابق `.ts` دون `.tsx`. الصفحات تعرض، وهذا الملف يقرّر.
 *
 * الانتقالات المعروضة **مرآة** لـ`track-version-status.ts` في الخادم، والخادم
 * هو الحكم: زرٌّ لا يعرضه هذا الملف قد يرفضه الخادم أيضاً، لا العكس.
 */

export type GuidanceVersionSummary = {
  id: string
  version: number
  status: GuidanceContentStatus
  publishedAt: string | null
  updatedAt: string
}

export type GuidanceTrackRow = {
  id: string
  slug: string
  title: string
  family: GuidanceTrackFamily
  domainId?: string | null
  domain?: { id: string; slug: string; name: string } | null
  summary: string | null
  createdAt: string
  updatedAt: string
  versions: GuidanceVersionSummary[]
}

export type GuidanceSkillRow = {
  id: string
  slug: string
  name: string
  description: string | null
}

export type GuidanceVersionDetail = {
  id: string
  trackId: string
  version: number
  status: GuidanceContentStatus
  changeNote: string | null
  reviewNote: string | null
  submittedAt: string | null
  approvedAt: string | null
  publishedAt: string | null
  deprecatedAt: string | null
  updatedAt: string
  editable: boolean
  content: GuidanceVersionContent
  reviewIssues: string[]
}

export const STATUS_LABEL: Record<GuidanceContentStatus, string> = {
  DRAFT: 'مسودة',
  IN_REVIEW: 'قيد المراجعة',
  CHANGES_REQUESTED: 'مطلوب تعديل',
  APPROVED: 'معتمد',
  PUBLISHED: 'منشور',
  DEPRECATED: 'متوقف',
}

export const STATUS_TONE: Record<
  GuidanceContentStatus,
  'brand' | 'success' | 'warning' | 'error' | 'gray' | 'info'
> = {
  DRAFT: 'gray',
  IN_REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  APPROVED: 'brand',
  PUBLISHED: 'success',
  DEPRECATED: 'gray',
}

export const FAMILY_LABEL = GUIDANCE_TRACK_FAMILY_LABELS

export const EVIDENCE_LABEL: Record<GuidanceEvidenceType, string> = {
  CODE: 'كود',
  GIT_COMMIT: 'مستودع Git بـcommit ثابت',
  FILE: 'ملف',
  NOTEBOOK: 'Notebook',
  DATASET: 'مجموعة بيانات',
  DASHBOARD: 'لوحة بيانات',
  DESIGN: 'تصميم',
  NETWORK_CONFIG: 'إعداد شبكة',
  ARCHITECTURE_DOC: 'مستند معماري',
  LAB_RESULT: 'نتيجة لاب',
  DEMO_RECORDING: 'تسجيل عرض',
  DEMO_LINK: 'رابط عرض',
}

export type VersionActionView = {
  action: GuidanceVersionAction
  label: string
  needsReason: boolean
  variant: 'primary' | 'secondary' | 'danger'
}

const ACTIONS: Record<GuidanceContentStatus, VersionActionView[]> = {
  DRAFT: [{ action: 'SUBMIT', label: 'إرسال للمراجعة', needsReason: false, variant: 'primary' }],
  CHANGES_REQUESTED: [
    { action: 'SUBMIT', label: 'إعادة الإرسال للمراجعة', needsReason: false, variant: 'primary' },
  ],
  IN_REVIEW: [
    { action: 'APPROVE', label: 'اعتماد', needsReason: false, variant: 'primary' },
    { action: 'REQUEST_CHANGES', label: 'طلب تعديل', needsReason: true, variant: 'secondary' },
  ],
  APPROVED: [{ action: 'PUBLISH', label: 'نشر', needsReason: false, variant: 'primary' }],
  PUBLISHED: [{ action: 'DEPRECATE', label: 'إيقاف الإصدار', needsReason: true, variant: 'danger' }],
  DEPRECATED: [],
}

export function versionActions(status: GuidanceContentStatus): VersionActionView[] {
  return ACTIONS[status]
}

/** الإصدار المفتوح (قيد التحرير أو المراجعة) — واحد على الأكثر لكل مسار. */
export function openVersion(track: GuidanceTrackRow): GuidanceVersionSummary | undefined {
  return track.versions.find((v) => v.status !== 'PUBLISHED' && v.status !== 'DEPRECATED')
}

export function publishedVersion(track: GuidanceTrackRow): GuidanceVersionSummary | undefined {
  return track.versions.find((v) => v.status === 'PUBLISHED')
}

/** «إصدار جديد» متاح حين لا إصدار مفتوحاً — القاعدة تفرض ذلك أيضاً. */
export function canCreateNextVersion(track: GuidanceTrackRow): boolean {
  return !openVersion(track)
}

export function rubricWeightTotal(rubric: GuidanceVersionContent['rubrics'][number]): number {
  return rubric.criteria.reduce((sum, criterion) => sum + (Number(criterion.weight) || 0), 0)
}

/** مفتاح داخلي جديد لا يتصادم مع القائم: `m1`، `m2`، … */
export function nextKey(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  let n = 1
  while (used.has(`${prefix}${n}`)) n += 1
  return `${prefix}${n}`
}

/** كل مفاتيح التحديات في الإصدار — فريدة على مستواه كله. */
export function challengeKeys(content: GuidanceVersionContent): string[] {
  return content.milestones.flatMap((m) => m.challenges.map((c) => c.key))
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (to < 0 || to >= items.length || from === to) return items
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item as T)
  return next
}

export function emptyMilestone(key: string): GuidanceVersionContent['milestones'][number] {
  return {
    key,
    title: '',
    problem: '',
    expectedOutput: '',
    acceptanceCriteria: '',
    estimatedHours: 4,
    evidenceTypes: ['GIT_COMMIT'],
    isRequired: true,
    skillIds: [],
    resources: [],
    challenges: [],
  }
}

export function emptyRubric(key: string): GuidanceVersionContent['rubrics'][number] {
  return {
    key,
    title: '',
    passingScore: 70,
    criteria: [{ title: '', weight: 100, isCritical: false }],
  }
}

export function emptyChallenge(key: string): GuidanceVersionContent['milestones'][number]['challenges'][number] {
  return { key, title: '', prompt: '', evidenceTypes: ['GIT_COMMIT'], isBaseline: false }
}

/** slug مقترح من العنوان: الحروف العربية تسقط، والباقي بصيغة kebab. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/[\s-]+/g, '-')
    .replace(/^-|-$/g, '')
}

/**
 * يزيل الحقول النصية الفارغة الاختيارية قبل الإرسال — الخادم يقبل غيابها لا
 * نصاً فارغاً (مثل `levelKey: ''` الذي سيُرفض كمرجع لمستوى غير موجود).
 */
export function contentPayload(content: GuidanceVersionContent): GuidanceVersionContent {
  const blank = (value: string | undefined) => (value && value.trim() ? value : undefined)
  return {
    ...content,
    changeNote: blank(content.changeNote),
    requirements: content.requirements.map((r) => r.trim()).filter(Boolean),
    levels: content.levels.map((l) => ({ ...l, description: blank(l.description) })),
    skills: content.skills.map((s) => ({ ...s, levelKey: blank(s.levelKey) })),
    rubrics: content.rubrics.map((r) => ({
      ...r,
      criteria: r.criteria.map((c) => ({ ...c, weight: Number(c.weight), description: blank(c.description) })),
    })),
    milestones: content.milestones.map((m) => ({
      ...m,
      estimatedHours: Number(m.estimatedHours),
      levelKey: blank(m.levelKey),
      rubricKey: blank(m.rubricKey),
      concept: blank(m.concept),
      demo: blank(m.demo),
      practice: blank(m.practice),
      mentorInsight: blank(m.mentorInsight),
      challenges: m.challenges.map((c) => ({ ...c, rubricKey: blank(c.rubricKey) })),
    })),
  }
}

/** المهارات التي لم تُضف بعد للإصدار — لقائمة «أضف مهارة». */
export function unusedSkills(all: GuidanceSkillRow[], content: GuidanceVersionContent): GuidanceSkillRow[] {
  const used = new Set(content.skills.map((s) => s.skillId))
  return all.filter((skill) => !used.has(skill.id))
}

/**
 * إزالة مهارة من الإصدار تُزيل كل مرجع إليها (المتطلبات ومهارات المراحل) —
 * وإلا بقي المستند يشير إلى مهارة غير موجودة فيرفضه الخادم عند الحفظ.
 */
export function removeSkillFromContent(content: GuidanceVersionContent, skillId: string): GuidanceVersionContent {
  return {
    ...content,
    skills: content.skills.filter((s) => s.skillId !== skillId),
    prerequisites: content.prerequisites.filter(
      (p) => p.skillId !== skillId && p.requiresSkillId !== skillId,
    ),
    milestones: content.milestones.map((m) => ({
      ...m,
      skillIds: m.skillIds.filter((id) => id !== skillId),
    })),
  }
}

/** حذف مستوى يفكّ ربط ما يشير إليه بدل أن يترك مرجعاً معلّقاً. */
export function removeLevelFromContent(content: GuidanceVersionContent, key: string): GuidanceVersionContent {
  return {
    ...content,
    levels: content.levels.filter((l) => l.key !== key),
    skills: content.skills.map((s) => (s.levelKey === key ? { ...s, levelKey: undefined } : s)),
    milestones: content.milestones.map((m) => (m.levelKey === key ? { ...m, levelKey: undefined } : m)),
  }
}

/** حذف Rubric يفكّ ربط المراحل والتحديات المقيّمة به. */
export function removeRubricFromContent(content: GuidanceVersionContent, key: string): GuidanceVersionContent {
  return {
    ...content,
    rubrics: content.rubrics.filter((r) => r.key !== key),
    milestones: content.milestones.map((m) => ({
      ...m,
      rubricKey: m.rubricKey === key ? undefined : m.rubricKey,
      challenges: m.challenges.map((c) => (c.rubricKey === key ? { ...c, rubricKey: undefined } : c)),
    })),
  }
}

export type GuidanceDomainRow = { id: string; slug: string; name: string; description: string | null; archivedAt: string | null }
export const trackDomainName = (track: Pick<GuidanceTrackRow, 'domain' | 'family'>) => track.domain?.name ?? FAMILY_LABEL[track.family]
