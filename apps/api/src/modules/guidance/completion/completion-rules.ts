import {
  GUIDANCE_VERIFY_CODE_ALPHABET,
  GUIDANCE_VERIFY_CODE_LENGTH,
  type GuidanceMilestoneStatus,
  type GuidancePackageTier,
  type GuidanceProjectStatus,
} from '@etra/validators';

/**
 * شروط التخرج والتقرير (§21) — دوال نقيّة. لا شهادة لانتهاء المدة ولا لسداد الرسوم:
 * المراحل الإلزامية، والمشروع، وحسم الاعتراضات، ثم التقييم الختامي.
 */

export type GraduationCheckKey = 'milestones' | 'project' | 'appeals' | 'assessment';

export interface GraduationCheck {
  key: GraduationCheckKey;
  label: string;
  met: boolean;
  /** ما ينقص وخطوة الاستكمال — يُعرض للطالب حين لا يتحقق الشرط. */
  hint: string | null;
}

export interface GraduationFacts {
  /** مراحل الخطة المعتمدة (داخلها وحدها). */
  milestones: { title: string; isRequired: boolean; status: GuidanceMilestoneStatus }[];
  project: { status: GuidanceProjectStatus } | null;
  openAppeals: number;
  assessed: boolean;
}

export function graduationChecks(facts: GraduationFacts): GraduationCheck[] {
  const required = facts.milestones.filter((m) => m.isRequired);
  const remaining = required.filter((m) => m.status !== 'PASSED');
  const milestonesMet = required.length > 0 && remaining.length === 0;
  const projectMet = facts.project?.status === 'PASSED';
  return [
    {
      key: 'milestones',
      label: 'اجتياز المراحل الإلزامية',
      met: milestonesMet,
      hint: milestonesMet
        ? null
        : required.length === 0
          ? 'لا خطة معتمدة بمراحل إلزامية بعد.'
          : `بقي: ${remaining.map((m) => `«${m.title}»`).join('، ')}.`,
    },
    {
      key: 'project',
      label: 'اجتياز المشروع النهائي',
      met: projectMet,
      hint: projectMet ? null : facts.project ? 'المشروع النهائي لم يُجتَز بعد.' : 'لم يُسنَد المشروع النهائي بعد.',
    },
    {
      key: 'appeals',
      label: 'حسم الاعتراضات',
      met: facts.openAppeals === 0,
      hint: facts.openAppeals === 0 ? null : 'اعتراض قيد البتّ — تصدر الشهادة بعد حسمه.',
    },
    {
      key: 'assessment',
      label: 'التقييم الختامي',
      met: facts.assessed,
      hint: facts.assessed ? null : 'يسجّله مرشدك بعد اكتمال ما سبق.',
    },
  ];
}

/** هل يجوز تسجيل التقييم الختامي الآن؟ كل الشروط ما عداه. */
export function readyForAssessment(checks: GraduationCheck[]): { ok: true } | { ok: false; issues: string[] } {
  const unmet = checks.filter((c) => c.key !== 'assessment' && !c.met);
  return unmet.length === 0 ? { ok: true } : { ok: false, issues: unmet.map((c) => `${c.label}: ${c.hint ?? ''}`.trim()) };
}

/** رقم الشهادة: EG-<السنة>-<تسلسل بستة أرقام>. التسلسل من القاعدة فلا يتكرّر. */
export function certificateNumber(year: number, sequence: number): string {
  return `EG-${year}-${String(sequence).padStart(6, '0')}`;
}

/** رمز تحقق من بايتات عشوائية — أبجدية بلا حروف ملتبسة، ونحو ٧٩ بت. */
export function verifyCodeFrom(bytes: Uint8Array): string {
  if (bytes.length < GUIDANCE_VERIFY_CODE_LENGTH) throw new Error('بايتات غير كافية لرمز التحقق');
  let code = '';
  for (let i = 0; i < GUIDANCE_VERIFY_CODE_LENGTH; i++) {
    code += GUIDANCE_VERIFY_CODE_ALPHABET[bytes[i]! % GUIDANCE_VERIFY_CODE_ALPHABET.length];
  }
  return code;
}

/** الاسم على الشهادة: بلا مسافات زائدة ولا محارف تحكّم. */
export function holderName(fullName: string): string {
  // eslint-disable-next-line no-control-regex
  return fullName.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim();
}

export interface SkillReportRow {
  skillId: string;
  name: string;
  targetLevel: number;
  /** المستوى المقدَّر في تقييم ما قبل الاشتراك؛ `null` = غير مقاس. */
  before: number | null;
  /** أعلى دليل مثبت بعد المراجعة؛ `null` = غير مقاس. */
  after: number | null;
  evidence: string[];
}

/**
 * المهارات قبل وبعد (§21): «قبل» من تقييم ما قبل الاشتراك إن قيست، و«بعد» من الأدلة
 * التي راجعتها إترا وحدها — النتيجة لا تُعمَّم على ما لم يُراجَع.
 */
export function skillsReport(
  trackSkills: { skillId: string; name: string; targetLevel: number }[],
  assessed: unknown,
  evidence: { skillId: string; level: number; source: string }[],
): SkillReportRow[] {
  const before = new Map<string, number>();
  if (Array.isArray(assessed)) {
    for (const row of assessed as { skillId?: unknown; status?: unknown; estimatedLevel?: unknown }[]) {
      if (typeof row?.skillId === 'string' && row.status === 'MEASURED' && typeof row.estimatedLevel === 'number') {
        before.set(row.skillId, row.estimatedLevel);
      }
    }
  }
  return trackSkills.map((skill) => {
    const mine = evidence.filter((e) => e.skillId === skill.skillId);
    return {
      skillId: skill.skillId,
      name: skill.name,
      targetLevel: skill.targetLevel,
      before: before.get(skill.skillId) ?? null,
      after: mine.length === 0 ? null : Math.max(...mine.map((e) => e.level)),
      evidence: [...new Set(mine.map((e) => e.source))],
    };
  });
}

/** عمق التقرير بحسب الباقة: Pro يضيف تفصيل الـRubric والمشروع، وUltimate الاستعداد المهني والدفاع. */
export function reportSections(tier: GuidancePackageTier): { rubricDetail: boolean; career: boolean } {
  return { rubricDetail: tier !== 'BASIC', career: tier === 'ULTIMATE' };
}
