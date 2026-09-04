import { describe, expect, it } from 'vitest'
import {
  attendanceText,
  enrollmentClosed,
  filterParticipants,
  participantCsvRows,
  PARTICIPANT_CSV_HEADERS,
  rateTone,
  riskLabel,
  worstSession,
  type BootcampParticipant,
  type CurvePoint,
} from './bootcampPerformance'

function row(over: Partial<BootcampParticipant> = {}): BootcampParticipant {
  return {
    enrollmentId: 'e-1',
    student: { id: 's-1', fullName: 'أحمد الغامدي', email: 'a@b.co' },
    attended: 8,
    totalSessions: 10,
    attendanceRate: 80,
    hasPaid: true,
    hasAccess: true,
    enrollmentStatus: 'ACTIVE',
    enrolledAt: '2026-08-01T00:00:00.000Z',
    progressPercent: 40,
    lastLoginAt: '2026-09-01T00:00:00.000Z',
    certificate: null,
    riskFlags: [],
    ...over,
  }
}

describe('attendanceText', () => {
  it('يصوغ الحضور بالأرقام العربية', () => {
    expect(attendanceText(7, 10, 70)).toContain('٪')
  })

  it('يقول «لا جلسات بعد» بدل صفر مضلّل', () => {
    expect(attendanceText(0, 0, 0)).toBe('لا جلسات بعد')
  })
})

describe('rateTone', () => {
  it('يلوّن حسب العتبات', () => {
    expect(rateTone(90)).toBe('success')
    expect(rateTone(75)).toBe('success')
    expect(rateTone(60)).toBe('warning')
    expect(rateTone(49)).toBe('error')
  })
})

describe('filterParticipants', () => {
  const rows = [
    row(),
    row({ enrollmentId: 'e-2', hasAccess: false, enrollmentStatus: 'CANCELLED' }),
    row({
      enrollmentId: 'e-3',
      riskFlags: ['LOW_ATTENDANCE'],
      student: { id: 's-3', fullName: 'سارة', email: 'c@d.co' },
    }),
  ]

  it('يرشّح بحالة الوصول', () => {
    expect(filterParticipants(rows, 'ACTIVE', '')).toHaveLength(2)
    expect(filterParticipants(rows, 'REVOKED', '')).toHaveLength(1)
  })

  it('يرشّح بأعلام الخطر', () => {
    const atRisk = filterParticipants(rows, 'AT_RISK', '')
    expect(atRisk.map((r) => r.enrollmentId)).toEqual(['e-3'])
  })

  it('يبحث بالاسم والبريد معاً', () => {
    expect(filterParticipants(rows, 'ALL', 'سارة')).toHaveLength(1)
    expect(filterParticipants(rows, 'ALL', 'c@d.co')).toHaveLength(1)
  })

  it('يتجاهل اختلاف الألف في البحث', () => {
    // `normalizeArabic` هي نفسها المستعملة في بقية اللوحات: «احمد» بلا همزة
    // يطابق «أحمد» بها — وهما صفّان هنا يحملان الاسم نفسه.
    expect(filterParticipants(rows, 'ALL', 'احمد')).toHaveLength(2)
    expect(filterParticipants(rows, 'ALL', 'أحمد')).toHaveLength(2)
  })

  it('يجمع الترشيح والبحث', () => {
    expect(filterParticipants(rows, 'AT_RISK', 'أحمد')).toHaveLength(0)
  })
})

describe('participantCsvRows', () => {
  it('يطابق عدد الأعمدة ترويسته', () => {
    const [line] = participantCsvRows([row()])
    expect(line).toHaveLength(PARTICIPANT_CSV_HEADERS.length)
  })

  it('يكتب حالة الوصول والشهادة والأعلام نصّاً', () => {
    const [line] = participantCsvRows([
      row({
        hasAccess: false,
        hasPaid: false,
        certificate: { id: 'c-1', status: 'ISSUED' },
        riskFlags: ['UNPAID', 'DORMANT'],
      }),
    ])
    expect(line).toContain('مسحوب')
    expect(line).toContain('لا')
    expect(line).toContain('صادرة')
    expect(line?.[line.length - 1]).toBe('بلا دفعة · خامل')
  })
})

describe('worstSession', () => {
  const point = (over: Partial<CurvePoint>): CurvePoint => ({
    id: 'x',
    title: 'جلسة',
    startAt: '2026-08-01T00:00:00.000Z',
    status: 'COMPLETED',
    expected: 10,
    attended: 8,
    ...over,
  })

  it('يجد أقل الجلسات نسبةً لا أقلّها عدداً', () => {
    const worst = worstSession([
      point({ id: 'a', expected: 100, attended: 60 }),
      point({ id: 'b', expected: 10, attended: 3 }),
    ])
    expect(worst?.id).toBe('b')
  })

  it('يتجاهل الجلسات بلا مشاركين', () => {
    const worst = worstSession([
      point({ id: 'a', expected: 0, attended: 0 }),
      point({ id: 'b', expected: 10, attended: 9 }),
    ])
    expect(worst?.id).toBe('b')
  })

  it('يعيد null حين لا جلسة محسوبة', () => {
    expect(worstSession([])).toBeNull()
    expect(worstSession([point({ expected: 0, attended: 0 })])).toBeNull()
  })
})

describe('enrollmentClosed', () => {
  const now = new Date('2026-09-04T12:00:00.000Z')

  it('يعدّ غياب الموعد فتحاً', () => {
    expect(enrollmentClosed(null, now)).toBe(false)
    expect(enrollmentClosed(undefined, now)).toBe(false)
  })

  it('يقفل عند بلوغ الموعد لا قبله', () => {
    expect(enrollmentClosed('2026-09-04T11:00:00.000Z', now)).toBe(true)
    expect(enrollmentClosed('2026-09-05T00:00:00.000Z', now)).toBe(false)
  })

  it('يتجاهل تاريخاً فاسداً بدل اعتباره قفلاً', () => {
    expect(enrollmentClosed('ليس تاريخاً', now)).toBe(false)
  })
})

describe('riskLabel', () => {
  it('يعرّب كل عَلَم', () => {
    expect(riskLabel('NO_ATTENDANCE')).toBe('لم يحضر شيئاً')
    expect(riskLabel('UNPAID')).toBe('بلا دفعة')
  })
})
