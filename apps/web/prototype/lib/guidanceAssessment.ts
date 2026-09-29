import {
  startGuidanceAssessmentSchema,
  type GuidanceBackground,
  type GuidanceSkillConfidence,
} from '@etra/validators'

/**
 * نموذج رحلة التقييم للطالب — منطق نقيّ مستخرج من الصفحات ليُختبر.
 * الخادم هو الحكم في كل شيء؛ هنا العرض والتنقّل وحدهما.
 */

export type AssessmentQuestion = {
  id: string
  kind: 'KNOWLEDGE' | 'SCENARIO' | 'EXPLORATION'
  stage: 'EXPLORATION' | 'SKILLS'
  prompt: string
  skillName: string | null
  options: { key: string; text: string }[]
}

export type AssessmentView = {
  id: string
  status: 'IN_PROGRESS' | 'COMPLETED' | 'ABANDONED'
  stage: 'EXPLORATION' | 'SKILLS'
  goal: string
  weeklyHours: number
  track: { slug: string; title: string } | null
  questions: AssessmentQuestion[]
  answers: Record<string, string>
  progress: { answered: number; total: number }
  resumeIndex: number
  recommendation: { slug: string; title: string; score: number }[]
  startedAt: string
  updatedAt: string
}

export type SkillResultView = {
  skillId: string
  name: string
  targetLevel: number
  status: 'MEASURED' | 'UNMEASURED'
  estimatedLevel: number | null
  knowledge: number | null
  application: number | null
  confidence: GuidanceSkillConfidence | null
  answered: number
}

export type BriefView = {
  track: { slug: string; title: string; version: number }
  recommendedLevel: { key: string; title: string } | null
  overallConfidence: GuidanceSkillConfidence
  measuredCount: number
  totalSkills: number
  strengths: string[]
  gaps: { name: string; estimatedLevel: number; targetLevel: number }[]
  unmeasured: string[]
  duration: { hours: number; weeklyHours: number; minWeeks: number; maxWeeks: number }
  sampleOutputs: string[]
  requirements: string[]
}

export type AssessmentResultView = {
  attemptId: string
  goal: string
  weeklyHours: number
  completedAt: string
  skills: SkillResultView[]
  brief: BriefView
}

export type PublishedTrackOutline = {
  slug: string
  title: string
  family: string
  summary: string | null
  version: number
  levels: { key: string; title: string; description: string | null }[]
  skills: { name: string; slug: string; targetLevel: number; levelKey: string | null }[]
  milestones: { key: string; title: string; expectedOutput: string; estimatedHours: number; levelKey: string | null; isRequired: boolean }[]
}

/** خيارات الساعات الأسبوعية — القيمة المرسلة منتصف النطاق المعروض. */
export const WEEKLY_HOURS_OPTIONS = [
  { value: 4, label: '٣–٥ ساعات أسبوعياً' },
  { value: 8, label: '٦–١٠ ساعات أسبوعياً' },
  { value: 13, label: '١١–١٥ ساعة أسبوعياً' },
  { value: 20, label: 'أكثر من ١٥ ساعة أسبوعياً' },
] as const

export const CONFIDENCE_LABEL: Record<GuidanceSkillConfidence, string> = {
  LOW: 'منخفضة',
  MEDIUM: 'متوسطة',
  HIGH: 'عالية',
}

export const LEVEL_LABEL: Record<number, string> = {
  1: 'معرفة أولية',
  2: 'تنفيذ بمساعدة',
  3: 'تنفيذ مستقل',
  4: 'حالات متنوعة ومفاضلات',
  5: 'أداء متقدم مثبت',
}

export type IntakeForm = {
  goal: string
  background: GuidanceBackground | ''
  weeklyHours: number | ''
  targetRole: string
  /** '' = «لا أعرف بعد». */
  trackSlug: string
}

export const EMPTY_INTAKE: IntakeForm = {
  goal: '',
  background: '',
  weeklyHours: '',
  targetRole: '',
  trackSlug: '',
}

/** حمولة البدء أو أول رسالة خطأ بالعربية — بمخطط الخادم نفسه. */
export function intakePayload(form: IntakeForm):
  | { ok: true; body: ReturnType<typeof startGuidanceAssessmentSchema.parse> }
  | { ok: false; error: string } {
  if (!form.background) return { ok: false, error: 'اختر وصف خلفيتك' }
  if (!form.weeklyHours) return { ok: false, error: 'اختر الوقت المتاح أسبوعياً' }
  const parsed = startGuidanceAssessmentSchema.safeParse({
    goal: form.goal,
    background: form.background,
    weeklyHours: form.weeklyHours,
    targetRole: form.targetRole.trim() || undefined,
    trackSlug: form.trackSlug || undefined,
  })
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? 'بيانات غير صالحة' }
  return { ok: true, body: parsed.data }
}

/** أسئلة بلا إجابة في المرحلة الحالية — تُعرض قبل الإكمال (مهاراتها «غير مقاسة»). */
export function unansweredCount(view: AssessmentView): number {
  return view.questions.filter((q) => !view.answers[q.id]).length
}

/** المهارات التي ستبقى بلا قياس لو أُكمل الآن — أسماء فريدة. */
export function unmeasuredIfCompleted(view: AssessmentView): string[] {
  const names = new Map<string, boolean>()
  for (const q of view.questions) {
    if (!q.skillName) continue
    names.set(q.skillName, (names.get(q.skillName) ?? false) || Boolean(view.answers[q.id]))
  }
  return [...names.entries()].filter(([, answered]) => !answered).map(([name]) => name)
}

/** نسبة التقدّم للعرض (٠–١٠٠). */
export function progressPercent(view: Pick<AssessmentView, 'progress'>): number {
  const { answered, total } = view.progress
  return total === 0 ? 0 : Math.round((answered / total) * 100)
}

/** نطاق المدة بالعربية: «٤–٦ أسابيع» أو «أسبوع واحد تقريباً». */
export function durationLabel(brief: Pick<BriefView, 'duration'>): string {
  const { minWeeks, maxWeeks } = brief.duration
  const ar = (n: number) => n.toLocaleString('ar-SA')
  if (minWeeks === maxWeeks) return minWeeks === 1 ? 'أسبوع واحد تقريباً' : `${ar(minWeeks)} أسابيع تقريباً`
  return `${ar(minWeeks)}–${ar(maxWeeks)} أسابيع`
}

/** وصف المهارة في التقرير: «غير مقاس» حالة مستقلة لا درجة صفر (§06). */
export function skillStatusText(skill: SkillResultView): string {
  if (skill.status === 'UNMEASURED' || skill.estimatedLevel === null) return 'غير مقاس'
  return `${skill.estimatedLevel.toLocaleString('ar-SA')} من ٥ — ${LEVEL_LABEL[skill.estimatedLevel] ?? ''}`.trim()
}

/** رابط الدخول الذي يعود بعده الطالب إلى حيث كان. */
export function loginPath(next: string): string {
  return `/login?next=${encodeURIComponent(next)}`
}
