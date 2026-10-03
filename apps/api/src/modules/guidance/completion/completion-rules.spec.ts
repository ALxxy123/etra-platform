import { describe, expect, it } from 'vitest';
import { guidanceVerifyCodeSchema } from '@etra/validators';
import {
  certificateNumber,
  graduationChecks,
  holderName,
  readyForAssessment,
  reportSections,
  skillsReport,
  verifyCodeFrom,
  type GraduationFacts,
} from './completion-rules';

const facts = (patch: Partial<GraduationFacts> = {}): GraduationFacts => ({
  milestones: [
    { title: 'الأساس', isRequired: true, status: 'PASSED' },
    { title: 'إثراء', isRequired: false, status: 'LOCKED' },
    { title: 'المتقدم', isRequired: true, status: 'PASSED' },
  ],
  project: { status: 'PASSED' },
  openAppeals: 0,
  assessed: false,
  ...patch,
});
const met = (f: GraduationFacts) => Object.fromEntries(graduationChecks(f).map((c) => [c.key, c.met]));

describe('graduationChecks — §21', () => {
  it('الاختيارية لا تمنع التخرج، والإلزامية غير المجتازة تُذكر باسمها', () => {
    expect(met(facts())).toEqual({ milestones: true, project: true, appeals: true, assessment: false });
    const pending = graduationChecks(facts({ milestones: [{ title: 'المتقدم', isRequired: true, status: 'CHANGES_REQUESTED' }] }));
    expect(pending[0]).toMatchObject({ met: false, hint: 'بقي: «المتقدم».' });
  });

  it('بلا خطة، أو بلا مشروع، أو باعتراض مفتوح ⇒ لا تخرج', () => {
    expect(met(facts({ milestones: [] })).milestones).toBe(false);
    expect(met(facts({ project: null })).project).toBe(false);
    expect(met(facts({ project: { status: 'DEFENSE' } })).project).toBe(false);
    expect(met(facts({ openAppeals: 1 })).appeals).toBe(false);
  });

  it('التقييم الختامي يُسجَّل بعد اكتمال ما سواه وحده', () => {
    expect(readyForAssessment(graduationChecks(facts()))).toEqual({ ok: true });
    const blocked = readyForAssessment(graduationChecks(facts({ project: null, openAppeals: 2 })));
    expect(blocked).toMatchObject({ ok: false });
    expect(!blocked.ok && blocked.issues).toHaveLength(2);
  });
});

describe('الشهادة', () => {
  it('الرقم بسنة وتسلسل من ستة أرقام', () => {
    expect(certificateNumber(2026, 7)).toBe('EG-2026-000007');
    expect(certificateNumber(2027, 1234567)).toBe('EG-2027-1234567');
  });

  it('رمز التحقق ١٦ حرفاً من الأبجدية غير الملتبسة ويقبله مخطط التحقق', () => {
    const code = verifyCodeFrom(Uint8Array.from({ length: 16 }, (_, i) => i * 17));
    expect(code).toHaveLength(16);
    expect(code).not.toMatch(/[01ILO]/);
    expect(guidanceVerifyCodeSchema.parse(code.toLowerCase())).toBe(code);
    expect(() => verifyCodeFrom(new Uint8Array(4))).toThrow();
  });

  it('اسم حامل الشهادة بلا محارف اتجاه ولا مسافات زائدة', () => {
    expect(holderName('  سارة ‮  العتيبي\n')).toBe('سارة العتيبي');
  });
});

describe('التقرير', () => {
  const skills = [
    { skillId: 's1', name: 'HTTP', targetLevel: 3 },
    { skillId: 's2', name: 'SQL', targetLevel: 4 },
  ];

  it('«قبل» من المقاس في التقييم وحده، و«بعد» أعلى دليل — وغيرهما «غير مقاس»', () => {
    const report = skillsReport(
      skills,
      [
        { skillId: 's1', status: 'MEASURED', estimatedLevel: 2 },
        { skillId: 's2', status: 'UNMEASURED', estimatedLevel: null },
      ],
      [
        { skillId: 's1', level: 3, source: 'الأساس' },
        { skillId: 's1', level: 3, source: 'الأساس' },
      ],
    );
    expect(report).toEqual([
      { skillId: 's1', name: 'HTTP', targetLevel: 3, before: 2, after: 3, evidence: ['الأساس'] },
      { skillId: 's2', name: 'SQL', targetLevel: 4, before: null, after: null, evidence: [] },
    ]);
  });

  it('بلا تقييم سابق ⇒ «قبل» غير مقاس لا صفر', () => {
    expect(skillsReport(skills, null, []).every((s) => s.before === null && s.after === null)).toBe(true);
  });

  it('عمق التقرير بحسب الباقة', () => {
    expect(reportSections('BASIC')).toEqual({ rubricDetail: false, career: false });
    expect(reportSections('PRO')).toEqual({ rubricDetail: true, career: false });
    expect(reportSections('ULTIMATE')).toEqual({ rubricDetail: true, career: true });
  });
});
