import { describe, expect, it } from 'vitest';
import {
  canReschedule,
  classifyStudentCancel,
  isSlotBookable,
  outcomeTooEarly,
  overlapsWithin,
  purposeFor,
  sessionMinutesLimit,
} from './session-rules';

const HOUR = 3_600_000;
const now = new Date('2026-10-04T10:00:00Z');
const at = (hours: number) => new Date(now.getTime() + hours * HOUR);

describe('sessionMinutesLimit', () => {
  it('من لقطة الباقة، و٣٠ دقيقة حين تغيب', () => {
    expect(sessionMinutesLimit([{ key: 'mentor.session_minutes', value: 45 }])).toBe(45);
    expect(sessionMinutesLimit([{ key: 'mentor.sessions.total', value: 2 }])).toBe(30);
    expect(sessionMinutesLimit({ broken: true })).toBe(30);
  });
});

describe('purposeFor', () => {
  it('التشخيص أولاً ثم المتابعة', () => {
    expect(purposeFor('DIAGNOSIS', false)).toBe('DIAGNOSIS');
    expect(purposeFor('DIAGNOSIS', true)).toBe('FOLLOW_UP');
    expect(purposeFor('ACTIVE', false)).toBe('FOLLOW_UP');
  });
});

describe('الإلغاء وإعادة الجدولة', () => {
  it.each([
    [48, 'CANCELLED'],
    [24, 'CANCELLED'],
    [23.9, 'LATE_CANCELLED'],
    [-1, 'LATE_CANCELLED'],
  ] as const)('قبل الموعد بـ%s ساعة ⇒ %s', (hours, result) => {
    expect(classifyStudentCancel(at(hours), now, 24)).toBe(result);
  });

  it('إعادة الجدولة قبل المهلة وحدها', () => {
    expect(canReschedule(at(30), now, 24)).toBe(true);
    expect(canReschedule(at(5), now, 24)).toBe(false);
  });
});

describe('isSlotBookable', () => {
  it('مستقبل بعد المهلة وغير ملغى', () => {
    expect(isSlotBookable({ startAt: at(13), cancelledAt: null }, now, 12)).toBe(true);
    expect(isSlotBookable({ startAt: at(11), cancelledAt: null }, now, 12)).toBe(false);
    expect(isSlotBookable({ startAt: at(40), cancelledAt: now }, now, 12)).toBe(false);
  });
});

describe('outcomeTooEarly', () => {
  const start = at(-0.1); // بدأت قبل ٦ دقائق
  it('الاكتمال بعد البدء، وغياب الطالب بعد مهلة الحضور', () => {
    expect(outcomeTooEarly('COMPLETED', start, now, 10)).toBe(false);
    expect(outcomeTooEarly('STUDENT_NO_SHOW', start, now, 10)).toBe(true);
    expect(outcomeTooEarly('STUDENT_NO_SHOW', at(-0.2), now, 10)).toBe(false);
    expect(outcomeTooEarly('COMPLETED', at(1), now, 10)).toBe(true);
  });
});

describe('overlapsWithin', () => {
  it('بدايتان أقرب من مدة الموعد تتداخلان', () => {
    expect(overlapsWithin([at(1), at(1.25)], 30)).toBe(true);
    expect(overlapsWithin([at(1), at(1.5), at(2)], 30)).toBe(false);
  });
});
