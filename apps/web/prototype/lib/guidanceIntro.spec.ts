import { describe, expect, it } from 'vitest'
import {
  activeBooking,
  cancellationNote,
  eligibilityText,
  groupSlotsByDay,
  hasStarted,
  parseSlotTimes,
  type StaffSlot,
} from './guidanceIntro'

describe('أوقات المواعيد بالرياض', () => {
  it('التجميع بيوم الرياض لا بيوم UTC', () => {
    const groups = groupSlotsByDay([
      { startAt: '2026-10-05T21:30:00.000Z' }, // ٠٠:٣٠ يوم ٦ بالرياض
      { startAt: '2026-10-05T07:00:00.000Z' }, // ١٠:٠٠ يوم ٥
      { startAt: '2026-10-05T08:00:00.000Z' },
    ])
    expect(groups.map((g) => [g.day, g.slots.length])).toEqual([
      ['2026-10-05', 2],
      ['2026-10-06', 1],
    ])
  })

  it('إدخال الأوقات يُحوَّل إلى ISO بتوقيت الرياض', () => {
    expect(parseSlotTimes('2026-10-07', '10:00، 10:30')).toEqual({
      ok: true,
      startsAt: ['2026-10-07T07:00:00.000Z', '2026-10-07T07:30:00.000Z'],
    })
  })

  it('يرفض الصيغة الخاطئة والمكرر والفراغ', () => {
    expect(parseSlotTimes('', '10:00')).toEqual({ ok: false, error: 'اختر التاريخ' })
    expect(parseSlotTimes('2026-10-07', '  ')).toMatchObject({ ok: false })
    expect(parseSlotTimes('2026-10-07', '25:00')).toEqual({ ok: false, error: 'وقت غير صالح: 25:00 (الصيغة 14:30)' })
    expect(parseSlotTimes('2026-10-07', '10:00 10:00')).toEqual({ ok: false, error: 'يوجد وقت مكرّر' })
  })
})

describe('نصوص الطالب', () => {
  it('سبب عدم الأهلية مفهوم، والحجز المفتوح بلا رسالة', () => {
    expect(eligibilityText({ ok: true })).toBeNull()
    expect(eligibilityText({ ok: false, reason: 'OPEN_BOOKING' })).toBeNull()
    expect(eligibilityText({ ok: false, reason: 'ALREADY_COMPLETED' })).toMatch(/ضمن باقات الإرشاد/)
    expect(eligibilityText({ ok: false, reason: 'COOLDOWN', until: '2026-11-04T09:00:00.000Z' })).toMatch(/بعد/)
  })

  it('أثر الإلغاء يُقال قبل الضغط', () => {
    expect(cancellationNote({ freeCancellation: true }, 24, 30)).toMatch(/مجاني/)
    expect(cancellationNote({ freeCancellation: false }, 24, 30)).toMatch(/متأخراً.*٣٠/)
  })
})

describe('المضيف', () => {
  it('الموعد بدأ أم لا', () => {
    const now = Date.parse('2026-10-05T10:00:00Z')
    expect(hasStarted({ startAt: '2026-10-05T09:59:00Z' }, now)).toBe(true)
    expect(hasStarted({ startAt: '2026-10-05T10:01:00Z' }, now)).toBe(false)
  })

  it('الحجز الشاغل يتجاهل الملغى', () => {
    const slot = {
      bookings: [
        { id: 'x', status: 'CANCELLED' },
        { id: 'y', status: 'BOOKED' },
      ],
    } as unknown as StaffSlot
    expect(activeBooking(slot)?.id).toBe('y')
  })
})
