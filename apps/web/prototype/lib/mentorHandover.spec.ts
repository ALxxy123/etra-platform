import { describe, expect, it } from 'vitest'
import { handoverLines, handoverPreviewPath, type MentorHandoverPreview } from './mentorHandover'

const base: MentorHandoverPreview = {
  changes: true,
  from: { id: 'm1', fullName: 'أحمد' },
  to: { id: 'm2', fullName: 'سارة' },
  enrollments: { moving: 5, keptWithOtherMentor: 1 },
  sessions: { futureMoving: 3, pastStaying: 2 },
}

describe('معاينة نقل المرشد', () => {
  it('يبني مسار المعاينة، وغياب المرشد = إلغاء الإسناد', () => {
    expect(handoverPreviewPath('c-1', 'm2')).toBe('/courses/c-1/mentor-handover/preview?mentorId=m2')
    expect(handoverPreviewPath('c-1', null)).toBe('/courses/c-1/mentor-handover/preview')
  })

  it('يذكر ما ينتقل وما يبقى وأثر المحادثات بالأسماء والأعداد العربية', () => {
    const text = handoverLines(base).map((line) => line.text)
    expect(text).toEqual([
      'ينتقل ٥ طلاب إلى سارة — في «طلابي» والمحادثة ومراجعة الواجبات.',
      'يبقى طالب واحد على إسناد فردي لمرشد آخر كما هو.',
      'تنتقل إلى سارة إدارة الجلسات القادمة (٣ جلسات).',
      'تبقى الجلسات المنتهية (جلستان) باسم من قدّمها — أحمد، ليرفع تسجيلها وملخّصها.',
      'محادثات أحمد مع طلاب هذا المعسكر تصير للقراءة فقط ما لم تجمعهم علاقة إرشاد أخرى.',
    ])
  })

  it('الصيغة العربية تصحّ لكل عدد: مفرد ومثنّى وجمع وتمييز', () => {
    const moving = (n: number) =>
      handoverLines({ ...base, enrollments: { moving: n, keptWithOtherMentor: 0 } })[0]!.text
    expect(moving(1)).toMatch(/^ينتقل طالب واحد /)
    expect(moving(2)).toMatch(/^ينتقل طالبان /)
    expect(moving(11)).toMatch(/^ينتقل ١١ طالباً /)
  })

  it('إلغاء الإسناد: الجلسات لا تنتقل إلى أحد', () => {
    const lines = handoverLines({
      ...base,
      to: null,
      sessions: { futureMoving: 0, pastStaying: 2 },
    })
    expect(lines[0]).toEqual({ tone: 'move', text: 'يصير ٥ طلاب بلا مرشد مسنَد.' })
    expect(lines.map((l) => l.text)).toContain(
      'تبقى الجلسات عند مرشدها الحالي حتى تُسند المعسكر لمرشد جديد.',
    )
  })

  it('معسكر بلا مسجّلين ولا جلسات: سطر مطمئن لا أصفار', () => {
    const lines = handoverLines({
      ...base,
      from: null,
      enrollments: { moving: 0, keptWithOtherMentor: 0 },
      sessions: { futureMoving: 0, pastStaying: 0 },
    })
    expect(lines.map((l) => l.text)).toEqual([
      'لا ينتقل أي طالب بتسجيل نشط.',
      'لا جلسات قادمة لتنتقل.',
    ])
  })
})
