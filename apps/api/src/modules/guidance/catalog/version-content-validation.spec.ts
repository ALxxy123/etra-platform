import { describe, expect, it } from 'vitest';
import { SKILL, completeContent } from './catalog.fixtures';
import {
  contentCompletenessIssues,
  contentReferenceIssues,
  hasPrerequisiteCycle,
} from './version-content-validation';

describe('سلامة مراجع مستند الإصدار (عند الحفظ)', () => {
  it('المستند المكتمل بلا مشكلات', () => {
    expect(contentReferenceIssues(completeContent())).toEqual([]);
  });

  it('المسودة الفارغة مقبولة للحفظ', () => {
    expect(contentReferenceIssues(completeContent({ levels: [], skills: [], prerequisites: [], rubrics: [], milestones: [] }))).toEqual([]);
  });

  it('مفاتيح مكرّرة تُرفض', () => {
    const content = completeContent();
    content.levels.push({ ...content.levels[0]! });
    expect(contentReferenceIssues(content)).toContain('مفتاح المستوى «L1» مكرّر');
  });

  it('مفتاح تحدٍّ مكرّر عبر مرحلتين يُرفض — فريد على مستوى الإصدار', () => {
    const content = completeContent();
    const first = content.milestones[0]!;
    content.milestones.push({ ...first, key: 'second', challenges: first.challenges });
    expect(contentReferenceIssues(content)).toContain('مفتاح التحدي «baseline» مكرّر');
  });

  it('مرجع مستوى أو Rubric غير موجود يُرفض', () => {
    const content = completeContent();
    content.milestones[0]!.levelKey = 'L9';
    content.milestones[0]!.rubricKey = 'missing';
    const issues = contentReferenceIssues(content);
    expect(issues.some((i) => i.includes('مستوى غير موجود'))).toBe(true);
    expect(issues.some((i) => i.includes('Rubric غير موجود'))).toBe(true);
  });

  it('مرحلة تطوّر مهارة خارج مهارات الإصدار تُرفض', () => {
    const content = completeContent();
    content.milestones[0]!.skillIds.push(SKILL.db);
    expect(contentReferenceIssues(content).some((i) => i.includes('ليست ضمن مهارات الإصدار'))).toBe(true);
  });

  it('متطلب سابق لمهارة خارج الإصدار يُرفض', () => {
    const content = completeContent({
      prerequisites: [{ skillId: SKILL.api, requiresSkillId: SKILL.db }],
    });
    expect(contentReferenceIssues(content)).toContain(
      'المتطلب السابق يشير إلى مهارة ليست ضمن مهارات الإصدار',
    );
  });
});

describe('اكتمال الإصدار (عند الإرسال للمراجعة)', () => {
  it('المستند المكتمل صالح', () => {
    expect(contentCompletenessIssues(completeContent())).toEqual([]);
  });

  it('أوزان Rubric لا مجموعها ١٠٠ تُرفض برسالة المجموع الفعلي', () => {
    const content = completeContent();
    content.rubrics[0]!.criteria[0]!.weight = 30;
    expect(contentCompletenessIssues(content)).toContain(
      'مجموع أوزان «Rubric المشروع البرمجي» 95٪ — يجب أن يكون ١٠٠٪',
    );
  });

  it('حلقة في المتطلبات السابقة تُرفض', () => {
    const content = completeContent({
      prerequisites: [
        { skillId: SKILL.api, requiresSkillId: SKILL.http },
        { skillId: SKILL.http, requiresSkillId: SKILL.api },
      ],
    });
    expect(contentCompletenessIssues(content)).toContain(
      'المتطلبات السابقة تكوّن حلقة — لا يمكن فتح أيٍّ من مهاراتها',
    );
  });

  it('بلا تحدٍّ أساسي يُرفض', () => {
    const content = completeContent();
    content.milestones[0]!.challenges[0]!.isBaseline = false;
    expect(contentCompletenessIssues(content)).toContain(
      'أضف تحدياً أساسياً (Baseline) واحداً يؤكّد مستوى البداية',
    );
  });

  it('مرحلة بلا Rubric أو بلا مهارة تُرفض', () => {
    const content = completeContent();
    content.milestones[0]!.rubricKey = undefined;
    content.milestones[0]!.skillIds = [];
    const issues = contentCompletenessIssues(content);
    expect(issues).toContain('المرحلة «بناء API حجز» بلا Rubric تُقيَّم به');
    expect(issues).toContain('المرحلة «بناء API حجز» لا تطوّر أي مهارة');
  });

  it('المستند الفارغ يسرد كل ما ينقصه', () => {
    const issues = contentCompletenessIssues(
      completeContent({ levels: [], skills: [], prerequisites: [], rubrics: [], milestones: [] }),
    );
    expect(issues).toEqual(
      expect.arrayContaining([
        'أضف مستوى واحداً على الأقل',
        'أضف مهارة واحدة على الأقل',
        'أضف Rubric واحداً على الأقل',
        'أضف مرحلة إلزامية واحدة على الأقل',
      ]),
    );
  });
});

describe('كشف الحلقات', () => {
  it.each([
    [[], false],
    [[{ skillId: 'a', requiresSkillId: 'b' }, { skillId: 'b', requiresSkillId: 'c' }], false],
    [[{ skillId: 'a', requiresSkillId: 'b' }, { skillId: 'b', requiresSkillId: 'c' }, { skillId: 'c', requiresSkillId: 'a' }], true],
    // شكل «ماسة» ليس حلقة
    [[{ skillId: 'd', requiresSkillId: 'b' }, { skillId: 'd', requiresSkillId: 'c' }, { skillId: 'b', requiresSkillId: 'a' }, { skillId: 'c', requiresSkillId: 'a' }], false],
  ])('%j ⇒ %s', (edges, expected) => {
    expect(hasPrerequisiteCycle(edges)).toBe(expected);
  });
});
