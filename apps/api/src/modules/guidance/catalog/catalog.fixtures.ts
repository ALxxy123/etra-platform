import {
  guidanceVersionContentSchema,
  type GuidanceVersionContent,
  type GuidanceVersionContentInput,
} from '@etra/validators';

/** معرّفات مهارات ثابتة للاختبارات. */
export const SKILL = {
  http: '00000000-0000-4000-8000-000000000001',
  api: '00000000-0000-4000-8000-000000000002',
  db: '00000000-0000-4000-8000-000000000003',
} as const;

/** مستند محتوى مكتمل صالح للمراجعة — كل اختبار يكسر شرطاً واحداً منه. */
export function completeContent(
  override: Partial<GuidanceVersionContentInput> = {},
): GuidanceVersionContent {
  return guidanceVersionContentSchema.parse({
    levels: [{ key: 'L1', title: 'المستوى الأول' }],
    skills: [
      { skillId: SKILL.http, levelKey: 'L1', targetLevel: 3 },
      { skillId: SKILL.api, levelKey: 'L1', targetLevel: 3 },
    ],
    prerequisites: [{ skillId: SKILL.api, requiresSkillId: SKILL.http }],
    rubrics: [
      {
        key: 'code',
        title: 'Rubric المشروع البرمجي',
        passingScore: 70,
        criteria: [
          { title: 'صحة الوظائف', weight: 35, isCritical: true },
          { title: 'التصميم', weight: 20 },
          { title: 'الاختبارات', weight: 20 },
          { title: 'الأمان', weight: 15 },
          { title: 'التوثيق والعرض', weight: 10 },
        ],
      },
    ],
    milestones: [
      {
        key: 'booking-api',
        levelKey: 'L1',
        title: 'بناء API حجز',
        problem: 'منع الحجز المزدوج لمورد واحد',
        expectedOutput: 'API موثّق',
        acceptanceCriteria: 'لا يُنشأ حجزان للمورد نفسه',
        estimatedHours: 6,
        evidenceTypes: ['GIT_COMMIT'],
        rubricKey: 'code',
        skillIds: [SKILL.http, SKILL.api],
        challenges: [
          {
            key: 'baseline',
            title: 'التحدي الأساسي',
            prompt: 'ابنِ مساراً يعيد قائمة الحجوزات مع اختبار واحد',
            evidenceTypes: ['GIT_COMMIT'],
            rubricKey: 'code',
            isBaseline: true,
          },
        ],
      },
    ],
    ...override,
  });
}
