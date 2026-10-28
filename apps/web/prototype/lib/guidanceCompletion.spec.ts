import { describe, expect, it } from 'vitest'
import {
  assessmentNeeds,
  graduated,
  groupedCode,
  levelText,
  nextRequirement,
  skillChange,
  verifyUrl,
  type GraduationCheck,
} from './guidanceCompletion'

const check = (key: GraduationCheck['key'], met: boolean): GraduationCheck => ({ key, label: key, met, hint: met ? null : 'ناقص' })

describe('المهارات قبل وبعد', () => {
  it('«غير مقاس» لا صفر، والمستوى بوصفه', () => {
    expect(levelText(null)).toBe('غير مقاس')
    expect(levelText(3)).toBe('٣ — تنفيذ مستقل')
  })

  it('لا يُدَّعى تقدّم بلا قياس قبله أو دليل بعده', () => {
    expect(skillChange({ before: null, after: null })).toBe('لم تُقَس بعد')
    expect(skillChange({ before: 2, after: null })).toBe('لا دليل مراجَع بعد')
    expect(skillChange({ before: null, after: 3 })).toBe('أُثبتت بدليل')
    expect(skillChange({ before: 2, after: 4 })).toBe('ارتفعت ٢')
    expect(skillChange({ before: 3, after: 3 })).toBe('ثبتت بدليل')
  })
})

describe('الشهادة', () => {
  it('رابط التحقق العام، والرمز في مجموعات رباعية', () => {
    expect(verifyUrl('https://etra.sa/', 'ABCDEFGHJKMNPQRS')).toBe('https://etra.sa/guidance/verify/ABCDEFGHJKMNPQRS')
    expect(groupedCode('ABCDEFGHJKMNPQRS')).toBe('ABCD-EFGH-JKMN-PQRS')
  })

  it('التخرج = اشتراك مكتمل بشهادة', () => {
    expect(graduated({ status: 'COMPLETED', certificate: null })).toBe(false)
    expect(graduated({ status: 'ACTIVE', certificate: null })).toBe(false)
  })
})

describe('شروط التخرج', () => {
  it('خطوة الاستكمال أول شرط لم يتحقق', () => {
    expect(nextRequirement([check('milestones', true), check('project', false), check('assessment', false)])?.key).toBe('project')
    expect(nextRequirement([check('milestones', true)])).toBeNull()
  })

  it('أسئلة التحقق حين لا دفاع، والاستعداد المهني لباقة تشمله', () => {
    const project = { title: 'م', status: 'PASSED' as const, passedAt: null, review: null }
    expect(assessmentNeeds({ sections: { rubricDetail: true, career: false }, project: { ...project, defenseNotes: null } })).toEqual({ verification: true, career: false })
    expect(assessmentNeeds({ sections: { rubricDetail: true, career: true }, project: { ...project, defenseNotes: 'ناقشنا' } })).toEqual({ verification: false, career: true })
  })
})
