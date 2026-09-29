import { describe, expect, it } from 'vitest'
import {
  GUIDANCE_CONTENT_STATUSES,
  guidanceVersionContentSchema,
  type GuidanceVersionContent,
} from '@etra/validators'
import {
  canCreateNextVersion,
  contentPayload,
  emptyMilestone,
  moveItem,
  nextKey,
  removeLevelFromContent,
  removeRubricFromContent,
  removeSkillFromContent,
  rubricWeightTotal,
  slugify,
  versionActions,
  type GuidanceTrackRow,
} from './guidanceCatalogAdmin'

const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'

function content(): GuidanceVersionContent {
  return guidanceVersionContentSchema.parse({
    levels: [{ key: 'L1', title: 'مستوى' }],
    skills: [
      { skillId: A, levelKey: 'L1', targetLevel: 3 },
      { skillId: B, targetLevel: 2 },
    ],
    prerequisites: [{ skillId: B, requiresSkillId: A }],
    rubrics: [{ key: 'r', title: 'Rubric', passingScore: 70, criteria: [{ title: 'الصحة', weight: 60 }, { title: 'الوضوح', weight: 40 }] }],
    milestones: [
      {
        ...emptyMilestone('m1'),
        title: 'مرحلة',
        problem: 'مشكلة طويلة كفاية',
        expectedOutput: 'مخرج واضح',
        acceptanceCriteria: 'شرط القبول',
        levelKey: 'L1',
        rubricKey: 'r',
        skillIds: [A, B],
        challenges: [{ key: 'c1', title: 'تحدٍّ', prompt: 'نص التحدي الطويل', evidenceTypes: ['GIT_COMMIT'], rubricKey: 'r' }],
      },
    ],
  })
}

describe('أزرار الانتقال — مرآة دورة الخادم', () => {
  it('كل حالة تعرض أفعالها فقط', () => {
    expect(versionActions('DRAFT').map((a) => a.action)).toEqual(['SUBMIT'])
    expect(versionActions('IN_REVIEW').map((a) => a.action)).toEqual(['APPROVE', 'REQUEST_CHANGES'])
    expect(versionActions('APPROVED').map((a) => a.action)).toEqual(['PUBLISH'])
    expect(versionActions('DEPRECATED')).toEqual([])
  })

  it('طلب التعديل والإيقاف وحدهما يطلبان سبباً', () => {
    const withReason = GUIDANCE_CONTENT_STATUSES.flatMap(versionActions)
      .filter((a) => a.needsReason)
      .map((a) => a.action)
    expect(new Set(withReason)).toEqual(new Set(['REQUEST_CHANGES', 'DEPRECATE']))
  })
})

describe('إصدار جديد', () => {
  const track = (statuses: GuidanceTrackRow['versions'][number]['status'][]): GuidanceTrackRow => ({
    id: 't', slug: 's', title: 't', family: 'PROGRAMMING', summary: null, createdAt: '', updatedAt: '',
    versions: statuses.map((status, i) => ({ id: `v${i}`, version: i + 1, status, publishedAt: null, updatedAt: '' })),
  })

  it('متاح حين لا إصدار مفتوحاً', () => {
    expect(canCreateNextVersion(track(['PUBLISHED']))).toBe(true)
    expect(canCreateNextVersion(track(['DEPRECATED', 'PUBLISHED']))).toBe(true)
    expect(canCreateNextVersion(track(['PUBLISHED', 'DRAFT']))).toBe(false)
    expect(canCreateNextVersion(track(['PUBLISHED', 'APPROVED']))).toBe(false)
  })
})

describe('أدوات المحرّر', () => {
  it('مجموع أوزان الـRubric', () => {
    expect(rubricWeightTotal(content().rubrics[0]!)).toBe(100)
  })

  it('nextKey لا يتصادم', () => {
    expect(nextKey('m', ['m1', 'm2', 'm4'])).toBe('m3')
    expect(nextKey('m', [])).toBe('m1')
  })

  it('moveItem يحرّك ولا يخرج عن الحدود', () => {
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1])
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  })

  it('slugify يسقط العربية ويصوغ kebab', () => {
    expect(slugify('Backend Web  API!')).toBe('backend-web-api')
    expect(slugify('تطوير')).toBe('')
  })

  it('إزالة مهارة تزيل كل مراجعها فيبقى المستند سليماً', () => {
    const next = removeSkillFromContent(content(), A)
    expect(next.skills.map((s) => s.skillId)).toEqual([B])
    expect(next.prerequisites).toEqual([])
    expect(next.milestones[0]!.skillIds).toEqual([B])
  })

  it('إزالة مستوى أو Rubric تفكّ الربط ولا تترك مرجعاً معلّقاً', () => {
    const noLevel = removeLevelFromContent(content(), 'L1')
    expect(noLevel.skills[0]!.levelKey).toBeUndefined()
    expect(noLevel.milestones[0]!.levelKey).toBeUndefined()
    const noRubric = removeRubricFromContent(content(), 'r')
    expect(noRubric.milestones[0]!.rubricKey).toBeUndefined()
    expect(noRubric.milestones[0]!.challenges[0]!.rubricKey).toBeUndefined()
  })

  it('الحمولة تحذف النصوص الاختيارية الفارغة وتحوّل الأرقام — ويقبلها مخطط الخادم', () => {
    const draft = content()
    draft.milestones[0]!.levelKey = ''
    draft.milestones[0]!.concept = '   '
    draft.requirements = ['  حاسوب  ', '', '   ']
    ;(draft.milestones[0] as { estimatedHours: unknown }).estimatedHours = '5'
    const payload = contentPayload(draft)
    expect(payload.milestones[0]!.levelKey).toBeUndefined()
    expect(payload.milestones[0]!.concept).toBeUndefined()
    expect(payload.milestones[0]!.estimatedHours).toBe(5)
    expect(payload.requirements).toEqual(['حاسوب'])
    expect(guidanceVersionContentSchema.safeParse(payload).success).toBe(true)
  })
})
