import { describe, expect, it } from 'vitest';
import {
  evaluateBootcamp,
  isSessionJoinable,
  isSessionLive,
  redactCourseMeetingUrl,
  type BootcampTiming,
} from './bootcamp-status';

const DEC_08 = new Date('2026-12-08T17:00:00Z');
const DEC_18 = new Date('2026-12-18T20:00:00Z');

const scheduled: BootcampTiming = {
  startsAt: DEC_08,
  endsAt: DEC_18,
  enrollmentClosesAt: null,
  seats: 40,
};

const at = (iso: string) => new Date(iso);

describe('حالة المعسكر', () => {
  it('قادم قبل البدء، جارٍ بينهما، منتهٍ بعد النهاية', () => {
    expect(evaluateBootcamp(scheduled, 0, at('2026-12-01T00:00:00Z')).state).toBe(
      'UPCOMING',
    );
    expect(evaluateBootcamp(scheduled, 0, at('2026-12-12T00:00:00Z')).state).toBe(
      'RUNNING',
    );
    expect(evaluateBootcamp(scheduled, 0, at('2026-12-20T00:00:00Z')).state).toBe(
      'ENDED',
    );
  });

  it('بلا تاريخ بدء يكون غير مجدول', () => {
    const draft = { ...scheduled, startsAt: null, endsAt: null };

    expect(evaluateBootcamp(draft, 0).state).toBe('UNSCHEDULED');
  });

  it('يبقى جارياً بلا تاريخ نهاية بدل ادّعاء انتهائه', () => {
    const openEnded = { ...scheduled, endsAt: null };

    expect(evaluateBootcamp(openEnded, 0, at('2027-05-01T00:00:00Z')).state).toBe(
      'RUNNING',
    );
  });

  it('المسجّل بلا تواريخ متاح لا غير مجدول — والاسترداد متاح', () => {
    // «التواريخ قريباً» على معسكر لا مواعيد له انتظارٌ لا ينتهي أبداً
    const recorded = {
      ...scheduled,
      startsAt: null,
      endsAt: null,
      deliveryMode: 'RECORDED' as const,
    };

    expect(evaluateBootcamp(recorded, 0)).toMatchObject({
      state: 'AVAILABLE',
      enrollmentOpen: true,
      refundable: true,
    });
  });

  it('المسجّل بتواريخ يُعامل كالمباشر — النافذة قرار الأدمن', () => {
    const recorded = {
      ...scheduled,
      deliveryMode: 'RECORDED' as const,
    };

    expect(evaluateBootcamp(recorded, 0, at('2026-12-01T00:00:00Z')).state).toBe(
      'UPCOMING',
    );
  });

  it('«قريباً» يمنع الشراء ويسبق كل أسباب إغلاق أخرى', () => {
    // مع مقاعد مفتوحة وتواريخ لم تُقفل — الإغلاق الوحيد قرار الأدمن
    expect(evaluateBootcamp({ ...scheduled, comingSoon: true }, 0)).toMatchObject({
      enrollmentOpen: false,
      closedReason: 'COMING_SOON',
    });

    // حتى مع مقاعد اكتملت: «قريباً» تسبق «اكتملت المقاعد»
    expect(evaluateBootcamp({ ...scheduled, comingSoon: true }, 40)).toMatchObject({
      closedReason: 'COMING_SOON',
    });
  });
});

describe('التسجيل والمقاعد', () => {
  it('يبقى مفتوحاً بعد انتهاء المعسكر — المشتري يحصل على التسجيلات', () => {
    const after = evaluateBootcamp(scheduled, 10, at('2026-12-25T00:00:00Z'));

    expect(after.state).toBe('ENDED');
    expect(after.enrollmentOpen).toBe(true);
  });

  it('يُغلق عند اكتمال المقاعد ويحسب المتبقّي', () => {
    expect(evaluateBootcamp(scheduled, 39, at('2026-12-01T00:00:00Z'))).toMatchObject(
      { seatsLeft: 1, enrollmentOpen: true },
    );

    const full = evaluateBootcamp(scheduled, 40, at('2026-12-01T00:00:00Z'));
    expect(full).toMatchObject({
      seatsLeft: 0,
      enrollmentOpen: false,
      closedReason: 'SOLD_OUT',
    });
  });

  it('لا يعطي مقاعد سالبة لو تجاوز المسجّلون السعة', () => {
    // يحدث بتغيير الأدمن السعة بعد البيع — لا يجوز أن يظهر «-٥ مقاعد»
    expect(evaluateBootcamp(scheduled, 45, at('2026-12-01T00:00:00Z')).seatsLeft).toBe(0);
  });

  it('بلا سعة لا حدّ ولا نفاد', () => {
    const unlimited = { ...scheduled, seats: null };

    expect(evaluateBootcamp(unlimited, 5_000)).toMatchObject({
      seatsLeft: null,
      enrollmentOpen: true,
    });
  });

  it('يُغلق بموعد الإقفال، ويقدّم «اكتملت المقاعد» حين يصدق الاثنان', () => {
    const closing = { ...scheduled, enrollmentClosesAt: at('2026-12-07T00:00:00Z') };
    const afterClose = at('2026-12-07T12:00:00Z');

    expect(evaluateBootcamp(closing, 0, afterClose).closedReason).toBe(
      'ENROLLMENT_CLOSED',
    );
    // الأدقّ للزائر أن يعرف أن غيره سبقه لا أن التوقيت فاته
    expect(evaluateBootcamp(closing, 40, afterClose).closedReason).toBe('SOLD_OUT');
  });
});

describe('الاسترداد', () => {
  it('متاح قبل البدء ومرفوض بعده', () => {
    expect(evaluateBootcamp(scheduled, 0, at('2026-12-07T23:59:00Z')).refundable).toBe(
      true,
    );
    // بدأ المعسكر: المقعد حُجز وحُرم منه غيره
    expect(evaluateBootcamp(scheduled, 0, at('2026-12-08T17:00:01Z')).refundable).toBe(
      false,
    );
  });
});

describe('الدخول للجلسة', () => {
  const session = {
    startAt: at('2026-12-08T17:00:00Z'),
    endAt: at('2026-12-08T20:00:00Z'),
  };

  it('يفتح قبل الموعد بربع ساعة ويبقى حتى النهاية', () => {
    expect(isSessionJoinable(session, at('2026-12-08T16:44:00Z'))).toBe(false);
    expect(isSessionJoinable(session, at('2026-12-08T16:46:00Z'))).toBe(true);
    expect(isSessionJoinable(session, at('2026-12-08T19:59:00Z'))).toBe(true);
    expect(isSessionJoinable(session, at('2026-12-08T20:01:00Z'))).toBe(false);
  });

  it('«مباشر الآن» لا تسبق الموعد بخلاف فتح الرابط', () => {
    // الرابط يُفتح مبكراً حتى لا يظنّ الطالب أنه فاته الموعد،
    // لكن الشارة لا تكذب: لا تقول «مباشر» قبل أن يبدأ فعلاً.
    expect(isSessionJoinable(session, at('2026-12-08T16:50:00Z'))).toBe(true);
    expect(isSessionLive(session, at('2026-12-08T16:50:00Z'))).toBe(false);
    expect(isSessionLive(session, at('2026-12-08T18:00:00Z'))).toBe(true);
  });
});

describe('قفل رابط جلسة المعسكر', () => {
  const session = {
    courseId: 'course-1',
    startAt: at('2026-12-08T17:00:00Z'),
    endAt: at('2026-12-08T19:00:00Z'),
    meetingUrl: 'https://discord.gg/session-3',
  };

  it('يحجب الرابط قبل النافذة ويخبر أن رابطاً ينتظر', () => {
    const early = redactCourseMeetingUrl(session, at('2026-12-07T17:00:00Z'));
    expect(early.meetingUrl).toBeNull();
    expect(early.hasMeetingLink).toBe(true);
  });

  it('يكشفه داخل النافذة ويحجبه بعد النهاية', () => {
    expect(redactCourseMeetingUrl(session, at('2026-12-08T16:46:00Z')).meetingUrl).toBe(session.meetingUrl);
    expect(redactCourseMeetingUrl(session, at('2026-12-08T18:30:00Z')).meetingUrl).toBe(session.meetingUrl);
    expect(redactCourseMeetingUrl(session, at('2026-12-08T19:01:00Z')).meetingUrl).toBeNull();
  });

  it('لا يمسّ جلسة غير مرتبطة بمعسكر ولا يدّعي رابطاً غائباً', () => {
    const personal = { ...session, courseId: null };
    expect(redactCourseMeetingUrl(personal, at('2026-12-01T00:00:00Z')).meetingUrl).toBe(session.meetingUrl);
    const noLink = redactCourseMeetingUrl({ ...session, meetingUrl: null }, at('2026-12-01T00:00:00Z'));
    expect(noLink.hasMeetingLink).toBe(false);
  });
});
