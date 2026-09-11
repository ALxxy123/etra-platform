import { describe, expect, it } from 'vitest';
import {
  DAY,
  HOUR,
  LIFECYCLE_KINDS,
  assignmentStage,
  categoryOf,
  expiryStage,
  inactivityStage,
  isDailyAlertTime,
  isLifecycleKind,
  isWeeklyDigestTime,
  preferenceKeyFor,
  retryDelay,
  riyadhDayKey,
  riyadhWeekKey,
  sessionReminderDue,
} from './lifecycle.rules';

const NOW = new Date('2026-09-10T09:00:00.000Z');
const at = (ms: number) => new Date(NOW.getTime() + ms);

describe('سجلّ القواعد', () => {
  it('كل نوع له فئة ووصف عربي', () => {
    for (const [kind, rule] of Object.entries(LIFECYCLE_KINDS)) {
      expect(isLifecycleKind(kind)).toBe(true);
      expect(['SERVICE', 'REMINDER', 'MOTIVATION']).toContain(rule.category);
      expect(rule.label).toMatch(/[؀-ۿ]/);
    }
    expect(isLifecycleKind('toString')).toBe(false);
    expect(isLifecycleKind('announcement')).toBe(false);
  });

  it('رسائل الخدمة لا تُلغى بالتفضيلات', () => {
    expect(preferenceKeyFor(categoryOf('expired'))).toBeNull();
    expect(preferenceKeyFor(categoryOf('welcome'))).toBeNull();
    expect(preferenceKeyFor(categoryOf('session_reminder'))).toBe('reminders');
    expect(preferenceKeyFor(categoryOf('inactive_5'))).toBe('motivation');
  });

  it('إعادة المحاولة بتباعد أُسّي بسقف يوم', () => {
    expect(retryDelay(1)).toBe(60_000);
    expect(retryDelay(2)).toBe(120_000);
    expect(retryDelay(30)).toBe(DAY);
  });
});

describe('expiryStage — نطاقات متصلة', () => {
  it.each([
    [15 * DAY, null],
    [14 * DAY, 'expiry_14'],
    [7 * DAY + 1, 'expiry_14'],
    [7 * DAY, 'expiry_7'],
    [DAY + 1, 'expiry_7'],
    [DAY, 'expiry_1'],
    [1, 'expiry_1'],
    [0, 'expired'],
    [-2 * DAY, 'expired'],
    [-3 * DAY, null],
  ])('قبل الانتهاء بـ%sms ← %s', (left, stage) => {
    expect(expiryStage(NOW, at(left))).toBe(stage);
  });
});

describe('inactivityStage', () => {
  const available = at(-30 * DAY);

  it('من لم يبدأ: تذكير بعد يومين، ثم صمت، ثم عرض مساعدة', () => {
    expect(inactivityStage(NOW, at(-DAY), null)).toBeNull();
    expect(inactivityStage(NOW, at(-2 * DAY), null)).toBe('no_start');
    expect(inactivityStage(NOW, at(-6 * DAY), null)).toBeNull();
    expect(inactivityStage(NOW, at(-10 * DAY), null)).toBe('inactive_10');
    expect(inactivityStage(NOW, at(-20 * DAY), null)).toBeNull();
  });

  it('من توقف: ٥ أيام ثم ١٠ ثم تتوقف السلسلة', () => {
    expect(inactivityStage(NOW, available, at(-4 * DAY))).toBeNull();
    expect(inactivityStage(NOW, available, at(-5 * DAY))).toBe('inactive_5');
    expect(inactivityStage(NOW, available, at(-10 * DAY))).toBe('inactive_10');
    expect(inactivityStage(NOW, available, at(-14 * DAY))).toBeNull();
  });
});

describe('assignmentStage', () => {
  it('قبل الموعد بيومين حتى حلوله', () => {
    expect(assignmentStage(NOW, at(3 * DAY), true)).toBeNull();
    expect(assignmentStage(NOW, at(2 * DAY), false)).toBe('assignment_due');
    expect(assignmentStage(NOW, at(1), true)).toBe('assignment_due');
  });

  it('«ما زالت بانتظارك» للمطلوبة وحدها بعد يوم من الموعد', () => {
    expect(assignmentStage(NOW, at(-HOUR), true)).toBeNull();
    expect(assignmentStage(NOW, at(-DAY), true)).toBe('assignment_overdue');
    expect(assignmentStage(NOW, at(-DAY), false)).toBeNull();
    expect(assignmentStage(NOW, at(-3 * DAY), true)).toBeNull();
  });
});

describe('sessionReminderDue', () => {
  it('خلال ٢٤ ساعة وحتى ساعة قبل البدء', () => {
    expect(sessionReminderDue(NOW, at(DAY + 1))).toBe(false);
    expect(sessionReminderDue(NOW, at(DAY))).toBe(true);
    expect(sessionReminderDue(NOW, at(HOUR + 1))).toBe(true);
    expect(sessionReminderDue(NOW, at(HOUR))).toBe(false);
  });
});

describe('التوقيت المحلي للرياض', () => {
  it('اليوم يتبع الرياض لا UTC', () => {
    // ٢١:٣٠ UTC = ٠٠:٣٠ الرياض من اليوم التالي
    expect(riyadhDayKey(new Date('2026-09-10T21:30:00Z'))).toBe('2026-09-11');
  });

  it('الأسبوع يبدأ الأحد بتوقيت الرياض', () => {
    // الأحد ١٣ سبتمبر ٢٠٢٦
    expect(riyadhWeekKey(new Date('2026-09-13T06:00:00Z'))).toBe('2026-09-13');
    expect(riyadhWeekKey(new Date('2026-09-19T20:00:00Z'))).toBe('2026-09-13');
    // السبت ٢١:٠٠ UTC = الأحد ٠٠:٠٠ الرياض — أسبوع جديد
    expect(riyadhWeekKey(new Date('2026-09-19T21:00:00Z'))).toBe('2026-09-20');
  });

  it('الملخص الأسبوعي صباح الأحد بعد التاسعة، والتنبيه اليومي بعد التاسعة', () => {
    expect(isWeeklyDigestTime(new Date('2026-09-13T05:59:00Z'))).toBe(false);
    expect(isWeeklyDigestTime(new Date('2026-09-13T06:00:00Z'))).toBe(true);
    expect(isWeeklyDigestTime(new Date('2026-09-14T06:00:00Z'))).toBe(false);
    expect(isDailyAlertTime(new Date('2026-09-14T06:00:00Z'))).toBe(true);
    expect(isDailyAlertTime(new Date('2026-09-14T05:00:00Z'))).toBe(false);
  });
});
