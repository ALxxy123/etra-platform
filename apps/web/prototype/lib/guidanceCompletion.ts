import type { GuidanceEnrollmentStatus, GuidancePackageTier, GuidanceProjectStatus } from '@etra/validators'
import { LEVEL_LABEL } from './guidanceAssessment'
import type { ScoreRow } from './guidanceProgress'

/**
 * التخرج والشهادة والتقرير في الواجهة — أنواع ردود الخادم ونصوص العرض. شروط التخرج
 * وعمق التقرير بحسب الباقة يقرّرهما الخادم؛ هنا تُعرض.
 */

export type GraduationCheck = {
  key: 'milestones' | 'project' | 'appeals' | 'assessment'
  label: string
  met: boolean
  hint: string | null
}

export type SkillReportRow = {
  skillId: string
  name: string
  targetLevel: number
  before: number | null
  after: number | null
  evidence: string[]
}

export type CertificateView = {
  id: string
  number: string
  verifyCode: string
  kind: 'GUIDANCE' | 'SPRINT'
  title: string
  holderName: string
  trackTitle: string
  packageName: string
  issuedAt: string
  revokedAt: string | null
  revokeReason: string | null
}

export type ReportView = {
  enrollmentId: string
  status: GuidanceEnrollmentStatus
  startsAt: string | null
  endsAt: string | null
  student: { fullName: string }
  trackTitle: string
  package: { name: string; tier: GuidancePackageTier }
  sections: { rubricDetail: boolean; career: boolean }
  checks: GraduationCheck[]
  skills: SkillReportRow[]
  outputs: { title: string; expectedOutput: string; passedAt: string | null }[]
  rubric: { title: string; scorePercent: number | null; scores: ScoreRow[] }[] | null
  project: {
    title: string
    status: GuidanceProjectStatus
    passedAt: string | null
    review: { scorePercent: number | null; scores: ScoreRow[] } | null
    defenseNotes: string | null
  } | null
  assessment: {
    summary: string
    developmentPoints: string
    verification: string | null
    readiness: string | null
    recommendation: string | null
    assessedAt: string
    assessor: string
  } | null
  certificate: CertificateView | null
}

export type PublicCertificate = {
  valid: boolean
  revoked: boolean
  title: string
  number: string
  holderName: string
  trackTitle: string
  issuedAt: string
}

const ar = (n: number) => n.toLocaleString('ar-SA')

/** نصّ ثابت يرافق التقرير (§21): النتائج في حدود ما راجعته إترا. */
export const REPORT_SCOPE_NOTE = 'النتائج تعكس نطاق الأدلة التي راجعتها إترا، ولا تُعمَّم على كل مهارات المهنة.'

/** مستوى مهارة للعرض — «غير مقاس» حالة مستقلة لا صفر. */
export function levelText(level: number | null): string {
  if (level === null) return 'غير مقاس'
  return `${ar(level)} — ${LEVEL_LABEL[level] ?? ''}`.replace(/ — $/, '')
}

/** ما تغيّر في المهارة: لا يُدَّعى تقدّم بلا قياس قبله أو دليل بعده. */
export function skillChange(row: Pick<SkillReportRow, 'before' | 'after'>): string {
  if (row.after === null) return row.before === null ? 'لم تُقَس بعد' : 'لا دليل مراجَع بعد'
  if (row.before === null) return 'أُثبتت بدليل'
  if (row.after > row.before) return `ارتفعت ${ar(row.after - row.before)}`
  return 'ثبتت بدليل'
}

/** رابط التحقق العام الذي يُطبع على الشهادة ويُشارَك. */
export function verifyUrl(origin: string, code: string): string {
  return `${origin.replace(/\/$/, '')}/guidance/verify/${code}`
}

/** رمز التحقق مقروءاً في مجموعات رباعية. */
export function groupedCode(code: string): string {
  return code.replace(/(.{4})(?=.)/g, '$1-')
}

/** أول شرط لم يتحقق — «خطوة الاستكمال المناسبة» لمن لم يستوفِ بعد. */
export function nextRequirement(checks: GraduationCheck[]): GraduationCheck | null {
  return checks.find((c) => !c.met) ?? null
}

export const graduated = (report: Pick<ReportView, 'status' | 'certificate'>) => report.status === 'COMPLETED' && report.certificate !== null

/** ما يلزم المرشد في التقييم الختامي بحسب الباقة والدفاع — الخادم يفرضه، وهنا يُعرض قبل الحفظ. */
export function assessmentNeeds(report: Pick<ReportView, 'sections' | 'project'>): { verification: boolean; career: boolean } {
  return { verification: !report.project?.defenseNotes, career: report.sections.career }
}
