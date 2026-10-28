import { describe, expect, it } from 'vitest';
import {
  afterMentorMessage,
  afterStudentMessage,
  clockView,
  escalationDue,
  escalationThreshold,
  packageInquiries,
  type InquiryClock,
} from './inquiry-rules';

/** 2026-10-04 أحد. */
const riyadh = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);
const none = new Set<string>();
const clock = (patch: Partial<InquiryClock> = {}): InquiryClock => ({
  status: 'WAITING_MENTOR',
  slaMinutes: 8 * 60,
  cycleStartedAt: riyadh('2026-10-04', '09:00'),
  cycleElapsedMinutes: 0,
  firstReplyAt: null,
  firstResponseMinutes: null,
  escalatedAt: null,
  breachedAt: null,
  ...patch,
});

describe('packageInquiries', () => {
  it('المهلة من الباقة، والمراسلة المباشرة علَم — وبلا مهلة لا أسئلة', () => {
    expect(packageInquiries([{ key: 'mentor.response_business_hours', value: 48 }])).toEqual({ included: true, slaHours: 48, direct: false });
    expect(
      packageInquiries([
        { key: 'mentor.response_business_hours', value: 8 },
        { key: 'mentor.direct_messaging', value: 1 },
      ]),
    ).toEqual({ included: true, slaHours: 8, direct: true });
    expect(packageInquiries([{ key: 'mentor.sessions.total', value: 2 }])).toEqual({ included: false, slaHours: null, direct: false });
    expect(packageInquiries(null)).toEqual({ included: false, slaHours: null, direct: false });
  });
});

describe('العدّاد — §32', () => {
  it('يحافظ على تقويم السؤال وإجازاته بعد تغيير إعدادات المنصة', () => {
    const frozen = clock({
      slaMinutes: 120,
      cycleStartedAt: riyadh('2026-10-08', '20:00'),
      businessCalendar: { timeZone: 'Asia/Riyadh', days: [5, 6], startHour: 18, endHour: 22, holidays: ['2026-10-09'] },
    });
    const changedHolidays = new Set(['2026-10-10']);
    const view = clockView(frozen, riyadh('2026-10-10', '19:00'), changedHolidays)!;
    expect(view.dueAt).toEqual(riyadh('2026-10-10', '20:00'));
    expect(view.elapsedMinutes).toBe(60);
    expect(view.remainingMinutes).toBe(60);
    expect(afterMentorMessage(frozen, 'INFO_REQUEST', riyadh('2026-10-10', '19:00'), changedHolidays)?.cycleElapsedMinutes).toBe(60);
  });
  it('يحتسب ساعات العمل وحدها، وموعده بعد المهلة', () => {
    const view = clockView(clock(), riyadh('2026-10-04', '12:00'), none)!;
    expect(view).toMatchObject({ elapsedMinutes: 180, remainingMinutes: 300, overdue: false });
    expect(view.dueAt).toEqual(riyadh('2026-10-04', '17:00'));
    // عطلة الأسبوع لا تحرق المهلة.
    expect(clockView(clock({ cycleStartedAt: riyadh('2026-10-08', '16:00') }), riyadh('2026-10-10', '12:00'), none)).toMatchObject({ elapsedMinutes: 60 });
    expect(clockView(clock({ status: 'ANSWERED', cycleStartedAt: null }), riyadh('2026-10-04', '12:00'), none)).toBeNull();
  });

  it('التجاوز بمرور لحظة الموعد: موعد عند نهاية الدوام متجاوز بعدها مباشرة لا في الصباح التالي', () => {
    const atDue = clockView(clock(), riyadh('2026-10-04', '17:00'), none)!;
    expect(atDue).toMatchObject({ remainingMinutes: 0, overdue: false });
    const justAfter = clockView(clock(), riyadh('2026-10-04', '17:02'), none)!;
    // دقائق العمل لم تزد (خارج الدوام) لكن الموعد مرّ.
    expect(justAfter).toMatchObject({ remainingMinutes: 0, overdue: true });
    expect(escalationDue(clock({ escalatedAt: new Date() }), riyadh('2026-10-04', '17:02'), none)).toBe('BREACH');
    expect(afterMentorMessage(clock(), 'REPLY', riyadh('2026-10-04', '17:00'), none)!.breachedAt).toBeNull();
    expect(afterMentorMessage(clock(), 'REPLY', riyadh('2026-10-04', '19:30'), none)!.breachedAt).toEqual(riyadh('2026-10-04', '19:30'));
  });

  it('طلب المعلومة يوقف العدّاد ويحفظ ما مضى، وردّ الطالب يستأنفه', () => {
    const asked = afterMentorMessage(clock(), 'INFO_REQUEST', riyadh('2026-10-04', '11:00'), none)!;
    expect(asked).toEqual({ status: 'WAITING_STUDENT', cycleStartedAt: null, cycleElapsedMinutes: 120 });
    const paused = clock(asked);
    // يومان عند الطالب لا يُحتسبان على المرشد.
    const resumed = afterStudentMessage(paused, riyadh('2026-10-06', '09:00'))!;
    expect(resumed).toEqual({ status: 'WAITING_MENTOR', cycleStartedAt: riyadh('2026-10-06', '09:00') });
    const view = clockView(clock({ ...asked, ...resumed }), riyadh('2026-10-06', '10:00'), none)!;
    expect(view).toMatchObject({ elapsedMinutes: 180, remainingMinutes: 300 });
    expect(view.dueAt).toEqual(riyadh('2026-10-06', '15:00'));
  });

  it('الردّ المفيد ينهي الدورة ويسجّل زمن أول ردّ؛ وطلب المعلومة ليس إجابة', () => {
    const replied = afterMentorMessage(clock(), 'REPLY', riyadh('2026-10-04', '13:30'), none)!;
    expect(replied).toMatchObject({ status: 'ANSWERED', cycleStartedAt: null, cycleElapsedMinutes: 0, firstResponseMinutes: 270, breachedAt: null });
    expect(replied.firstReplyAt).toEqual(riyadh('2026-10-04', '13:30'));
    expect(afterMentorMessage(clock(), 'INFO_REQUEST', riyadh('2026-10-04', '11:00'), none)).not.toHaveProperty('firstReplyAt');
    // ردّ بعد المهلة يسجّل التجاوز.
    const late = afterMentorMessage(clock(), 'REPLY', riyadh('2026-10-05', '10:00'), none)!;
    expect(late.breachedAt).toEqual(riyadh('2026-10-05', '10:00'));
    expect(late.firstResponseMinutes).toBe(540);
  });

  it('متابعة الطالب بعد الإجابة دورة جديدة لا تمسّ زمن أول ردّ', () => {
    const answered = clock({ status: 'ANSWERED', cycleStartedAt: null, firstReplyAt: riyadh('2026-10-04', '10:00'), firstResponseMinutes: 60 });
    const again = afterStudentMessage(answered, riyadh('2026-10-05', '09:00'))!;
    expect(again).toEqual({ status: 'WAITING_MENTOR', cycleStartedAt: riyadh('2026-10-05', '09:00'), cycleElapsedMinutes: 0, escalatedAt: null });
    const second = afterMentorMessage(clock({ ...answered, ...again }), 'REPLY', riyadh('2026-10-05', '11:00'), none)!;
    expect(second).toMatchObject({ firstResponseMinutes: 60, firstReplyAt: riyadh('2026-10-04', '10:00') });
  });

  it('المغلق لا يقبل رسائل، وطلب المعلومة للسؤال الذي عند المرشد وحده', () => {
    expect(afterStudentMessage(clock({ status: 'CLOSED', cycleStartedAt: null }), new Date())).toBeNull();
    expect(afterMentorMessage(clock({ status: 'CLOSED', cycleStartedAt: null }), 'REPLY', new Date(), none)).toBeNull();
    expect(afterMentorMessage(clock({ status: 'WAITING_STUDENT', cycleStartedAt: null }), 'INFO_REQUEST', new Date(), none)).toBeNull();
    expect(afterMentorMessage(clock({ status: 'WAITING_STUDENT', cycleStartedAt: null }), 'REPLY', new Date(), none)).toBeNull();
    expect(afterMentorMessage(clock({ status: 'ANSWERED', cycleStartedAt: null }), 'REPLY', new Date(), none)).toEqual({});
    expect(afterStudentMessage(clock(), new Date())).toEqual({});
  });
});

describe('التصعيد قبل تجاوز الحدّ', () => {
  it('حين يبقى ربع المهلة (وساعة على الأقل) — مرة واحدة، ثم تسجيل التجاوز مرة', () => {
    expect(escalationThreshold(8 * 60)).toBe(120);
    expect(escalationThreshold(48 * 60)).toBe(720);
    expect(escalationThreshold(60)).toBe(60);
    expect(escalationDue(clock(), riyadh('2026-10-04', '14:00'), none)).toBeNull();
    expect(escalationDue(clock(), riyadh('2026-10-04', '15:00'), none)).toBe('ESCALATE');
    expect(escalationDue(clock({ escalatedAt: new Date() }), riyadh('2026-10-04', '16:00'), none)).toBeNull();
    expect(escalationDue(clock({ escalatedAt: new Date() }), riyadh('2026-10-05', '09:30'), none)).toBe('BREACH');
    expect(escalationDue(clock({ escalatedAt: new Date(), breachedAt: new Date() }), riyadh('2026-10-05', '12:00'), none)).toBeNull();
    expect(escalationDue(clock({ status: 'WAITING_STUDENT', cycleStartedAt: null }), riyadh('2026-10-06', '12:00'), none)).toBeNull();
  });
});
