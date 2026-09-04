import { describe, expect, it } from 'vitest';
import {
  DORMANT_DAYS,
  LOW_ATTENDANCE_THRESHOLD,
  averageAttendance,
  mentorDiscipline,
  occupancyRate,
  percent,
  riskFlags,
  type ParticipantMetrics,
} from './bootcamp-performance';

const NOW = new Date('2026-09-04T12:00:00Z');

function participant(over: Partial<ParticipantMetrics> = {}): ParticipantMetrics {
  return {
    attended: 8,
    totalSessions: 10,
    attendanceRate: 80,
    hasPaid: true,
    hasAccess: true,
    lastLoginAt: new Date('2026-09-03T12:00:00Z'),
    ...over,
  };
}

describe('riskFlags', () => {
  it('لا يسم الطالب المنتظم بشيء', () => {
    expect(riskFlags(participant(), true, NOW)).toEqual([]);
  });

  it('يسم من لم يحضر أي جلسة منقضية', () => {
    const flags = riskFlags(
      participant({ attended: 0, attendanceRate: 0 }),
      true,
      NOW,
    );
    expect(flags).toContain('NO_ATTENDANCE');
    // لا يُوسم بالاثنين: «لم يحضر» تُغني عن «حضوره منخفض».
    expect(flags).not.toContain('LOW_ATTENDANCE');
  });

  it('يسم من حضوره دون العتبة ولا يسم من بلغها', () => {
    const below = participant({
      attended: 4,
      attendanceRate: LOW_ATTENDANCE_THRESHOLD - 1,
    });
    const at = participant({
      attended: 5,
      attendanceRate: LOW_ATTENDANCE_THRESHOLD,
    });
    expect(riskFlags(below, true, NOW)).toContain('LOW_ATTENDANCE');
    expect(riskFlags(at, true, NOW)).not.toContain('LOW_ATTENDANCE');
  });

  it('لا يحكم على الحضور قبل انقضاء أي جلسة', () => {
    const flags = riskFlags(
      participant({ attended: 0, totalSessions: 0, attendanceRate: 0 }),
      true,
      NOW,
    );
    expect(flags).toEqual([]);
  });

  it('يسم المسجّل بلا دفعة', () => {
    expect(riskFlags(participant({ hasPaid: false }), true, NOW)).toContain(
      'UNPAID',
    );
  });

  it('يسم الخامل بعد العتبة لا قبلها', () => {
    const day = 24 * 60 * 60 * 1000;
    const stale = new Date(NOW.getTime() - (DORMANT_DAYS + 1) * day);
    const fresh = new Date(NOW.getTime() - (DORMANT_DAYS - 1) * day);
    expect(riskFlags(participant({ lastLoginAt: stale }), true, NOW)).toContain(
      'DORMANT',
    );
    expect(
      riskFlags(participant({ lastLoginAt: fresh }), true, NOW),
    ).not.toContain('DORMANT');
  });

  it('يعدّ من لم يدخل قط خاملاً', () => {
    expect(riskFlags(participant({ lastLoginAt: null }), true, NOW)).toContain(
      'DORMANT',
    );
  });

  it('لا يقيس الخمول في معسكر غير جارٍ', () => {
    expect(
      riskFlags(participant({ lastLoginAt: null }), false, NOW),
    ).not.toContain('DORMANT');
  });

  it('لا يسم من سُحب وصوله بشيء', () => {
    const revoked = participant({
      hasAccess: false,
      attended: 0,
      attendanceRate: 0,
      hasPaid: false,
      lastLoginAt: null,
    });
    expect(riskFlags(revoked, true, NOW)).toEqual([]);
  });
});

describe('percent', () => {
  it('يقرّب لأقرب صحيح', () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(2, 3)).toBe(67);
  });

  it('يعيد صفراً بلا مقام بدل NaN', () => {
    expect(percent(0, 0)).toBe(0);
  });
});

describe('occupancyRate', () => {
  it('يحسب النسبة بمقاعد محدودة', () => {
    expect(occupancyRate(15, 20)).toBe(75);
  });

  it('يعيد null بلا حدّ للمقاعد', () => {
    expect(occupancyRate(15, null)).toBeNull();
  });
});

describe('mentorDiscipline', () => {
  const past = new Date('2026-09-01T10:00:00Z');
  const future = new Date('2026-09-20T10:00:00Z');

  it('يحسب المقام من الجلسات المنقضية وحدها', () => {
    const result = mentorDiscipline(
      [
        { status: 'COMPLETED', endAt: past, recordingUrl: 'r', summary: 's' },
        { status: 'SCHEDULED', endAt: past, recordingUrl: null, summary: null },
        { status: 'SCHEDULED', endAt: future, recordingUrl: null, summary: null },
        { status: 'CANCELLED', endAt: past, recordingUrl: null, summary: null },
      ],
      NOW,
    );
    // المنقضية: المكتملة + المجدولة التي مضى وقتها. الملغاة والقادمة خارجها.
    expect(result.elapsedSessions).toBe(2);
    expect(result.closedRate).toBe(50);
    expect(result.recordedRate).toBe(50);
    expect(result.summarizedRate).toBe(50);
  });

  it('يعيد أصفاراً بلا جلسات منقضية', () => {
    const result = mentorDiscipline(
      [{ status: 'SCHEDULED', endAt: future, recordingUrl: null, summary: null }],
      NOW,
    );
    expect(result).toEqual({
      elapsedSessions: 0,
      closedRate: 0,
      recordedRate: 0,
      summarizedRate: 0,
    });
  });
});

describe('averageAttendance', () => {
  it('يتوسّط ويقرّب', () => {
    expect(averageAttendance([100, 50, 25])).toBe(58);
  });

  it('يعيد صفراً لقائمة فارغة', () => {
    expect(averageAttendance([])).toBe(0);
  });
});
