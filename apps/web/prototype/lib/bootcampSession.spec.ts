import { describe, expect, it } from "vitest";
import {
  canJoin,
  completedCount,
  formatCountdown,
  nextBoundary,
  nextSession,
  roadmapState,
  sessionState,
  sessionWeek,
  type BootcampSession,
} from "./bootcampSession";

describe("خريطة المعسكر", () => {
  const s: BootcampSession = {
    id: "s1",
    title: "الجلسة الأولى",
    startAt: "2026-09-12T17:00:00.000Z", // ٨:٠٠ م بتوقيت الرياض
    endAt: "2026-09-12T19:00:00.000Z",
  };

  it("مقفلة قبل يومها، «اليوم» في يومها، ثم قريباً فمباشر فانتهت", () => {
    expect(roadmapState(s, new Date("2026-09-10T12:00:00Z"))).toBe("LOCKED");
    // ٢:٠٠ ظهراً بتوقيت الرياض يوم الجلسة
    expect(roadmapState(s, new Date("2026-09-12T11:00:00Z"))).toBe("TODAY");
    expect(roadmapState(s, new Date("2026-09-12T16:50:00Z"))).toBe("SOON");
    expect(roadmapState(s, new Date("2026-09-12T17:30:00Z"))).toBe("LIVE");
    expect(roadmapState(s, new Date("2026-09-12T19:30:00Z"))).toBe("ENDED");
    expect(roadmapState({ ...s, status: "CANCELLED" }, new Date("2026-09-10T12:00:00Z"))).toBe("CANCELLED");
  });

  it("«اليوم» يُقاس بيوم الرياض لا بـUTC", () => {
    // ١١:٣٠ م ليلة ١١ سبتمبر في UTC = ٢:٣٠ ص يوم ١٢ في الرياض
    expect(roadmapState(s, new Date("2026-09-11T23:30:00Z"))).toBe("TODAY");
    // ٨:٥٩ م يوم ١١ في UTC = ١١:٥٩ م يوم ١١ في الرياض — قبل يومها بدقيقة
    expect(roadmapState(s, new Date("2026-09-11T20:59:00Z"))).toBe("LOCKED");
  });

  it("يكتب الوقت الباقي بصيغ العدد العربية ووحدتين على الأكثر", () => {
    const min = 60_000;
    const hour = 60 * min;
    const day = 24 * hour;
    expect(formatCountdown(30_000)).toBe("أقل من دقيقة");
    expect(formatCountdown(1 * min)).toBe("دقيقة");
    expect(formatCountdown(2 * min)).toBe("دقيقتان");
    expect(formatCountdown(12 * min)).toBe("١٢ دقيقة");
    expect(formatCountdown(5 * min)).toBe("٥ دقائق");
    expect(formatCountdown(5 * hour + 12 * min)).toBe("٥ ساعات و١٢ دقيقة");
    expect(formatCountdown(2 * hour)).toBe("ساعتان");
    expect(formatCountdown(1 * day + 3 * hour)).toBe("يوم و٣ ساعات");
    expect(formatCountdown(2 * day)).toBe("يومان");
    expect(formatCountdown(4 * day + 5 * hour)).toBe("٤ أيام");
    expect(formatCountdown(14 * day)).toBe("١٤ يوماً");
  });

  it("يعرف أقرب لحظة تتبدّل فيها حالة جلسة", () => {
    const now = new Date("2026-09-12T16:00:00Z");
    expect(nextBoundary([s], now)).toBe(new Date("2026-09-12T16:45:00Z").getTime());
    expect(nextBoundary([s], new Date("2026-09-12T17:10:00Z"))).toBe(new Date("2026-09-12T19:00:00Z").getTime());
    expect(nextBoundary([s], new Date("2026-09-12T20:00:00Z"))).toBeNull();
    expect(nextBoundary([{ ...s, status: "CANCELLED" }], now)).toBeNull();
  });

  it("يرقّم الأسابيع من يوم أول جلسة بتوقيت الرياض", () => {
    const first = "2026-09-12T17:00:00.000Z";
    expect(sessionWeek({ ...s, startAt: first }, first)).toBe(1);
    expect(sessionWeek({ ...s, startAt: "2026-09-18T17:00:00.000Z" }, first)).toBe(1);
    expect(sessionWeek({ ...s, startAt: "2026-09-19T17:00:00.000Z" }, first)).toBe(2);
    expect(sessionWeek({ ...s, startAt: "2026-10-03T17:00:00.000Z" }, first)).toBe(4);
  });
});

const at = (iso: string) => new Date(iso);

function session(overrides: Partial<BootcampSession> = {}): BootcampSession {
  return {
    id: "s1",
    title: "الجلسة الأولى",
    startAt: "2026-09-07T17:00:00.000Z",
    endAt: "2026-09-07T19:00:00.000Z",
    ...overrides,
  };
}

describe("sessionState", () => {
  it("walks a session through its whole life", () => {
    const s = session();

    expect(sessionState(s, at("2026-09-07T10:00:00Z"))).toBe("UPCOMING");
    expect(sessionState(s, at("2026-09-07T16:50:00Z"))).toBe("SOON");
    expect(sessionState(s, at("2026-09-07T17:00:00Z"))).toBe("RUNNING");
    expect(sessionState(s, at("2026-09-07T18:59:00Z"))).toBe("RUNNING");
    expect(sessionState(s, at("2026-09-07T19:00:00Z"))).toBe("ENDED");
  });

  it("opens the join link a quarter hour early", () => {
    // الطالب يصل مبكّراً ليطمئنّ أن الصوت يعمل؛ رابط يظهر في الثانية الأولى
    // يجعل كل جلسة تبدأ بارتباك.
    const s = session();

    expect(canJoin(sessionState(s, at("2026-09-07T16:44:00Z")))).toBe(false);
    expect(canJoin(sessionState(s, at("2026-09-07T16:46:00Z")))).toBe(true);
    expect(canJoin(sessionState(s, at("2026-09-07T18:00:00Z")))).toBe(true);
    expect(canJoin(sessionState(s, at("2026-09-07T20:00:00Z")))).toBe(false);
  });

  it("assumes two hours when the mentor left the end open", () => {
    const s = session({ endAt: null });

    expect(sessionState(s, at("2026-09-07T18:30:00Z"))).toBe("RUNNING");
    expect(sessionState(s, at("2026-09-07T19:30:00Z"))).toBe("ENDED");
  });

  it("treats a missing or unreadable date as unscheduled, never as running", () => {
    for (const startAt of [null, undefined, "", "ليس تاريخاً"]) {
      expect(
        sessionState(session({ startAt }), at("2026-09-07T18:00:00Z")),
      ).toBe("UNSCHEDULED");
    }
  });

  it("survives an end saved before the start", () => {
    // خطأ إدخال يقع حين يضبط المرشد التاريخين ثم يعدّل أحدهما. وبلا حارس
    // تُقرأ الجلسة «انتهت» أبداً وإن لم تبدأ، فيُحرم الطالب من الرابط.
    const s = session({
      startAt: "2026-09-14T17:00:00.000Z",
      endAt: "2026-09-07T19:00:00.000Z",
    });

    expect(sessionState(s, at("2026-09-08T00:00:00Z"))).toBe("UPCOMING");
    expect(sessionState(s, at("2026-09-14T18:00:00Z"))).toBe("RUNNING");
  });

  it("lets a cancellation win over the clock", () => {
    const s = session({ status: "CANCELLED" });
    // جلسة ملغاة وقت انعقادها ليست «جارية الآن».
    expect(sessionState(s, at("2026-09-07T18:00:00Z"))).toBe("CANCELLED");
  });
});

describe("nextSession", () => {
  const week = (id: string, day: string) =>
    session({
      id,
      startAt: `${day}T17:00:00.000Z`,
      endAt: `${day}T19:00:00.000Z`,
    });
  const first = week("a", "2026-09-07");
  const second = week("b", "2026-09-14");
  const third = week("c", "2026-09-21");

  it("prefers the one running right now", () => {
    expect(
      nextSession([third, first, second], at("2026-09-07T18:00:00Z"))?.id,
    ).toBe("a");
  });

  it("otherwise picks the soonest ahead, whatever the array order", () => {
    expect(
      nextSession([third, second, first], at("2026-09-08T00:00:00Z"))?.id,
    ).toBe("b");
  });

  it("never points backwards once everything has ended", () => {
    // الطالب يريد أن يعرف إلى أين يذهب لا أين كان.
    expect(
      nextSession([first, second, third], at("2026-10-01T00:00:00Z")),
    ).toBe(null);
  });
});

describe("completedCount", () => {
  it("counts only what genuinely finished", () => {
    const rows = [
      session({
        id: "a",
        startAt: "2026-09-07T17:00:00.000Z",
        endAt: "2026-09-07T19:00:00.000Z",
      }),
      session({
        id: "b",
        startAt: "2026-09-14T17:00:00.000Z",
        endAt: "2026-09-14T19:00:00.000Z",
      }),
      session({ id: "c", startAt: null, endAt: null }),
    ];

    expect(completedCount(rows, at("2026-09-08T00:00:00Z"))).toBe(1);
    expect(completedCount(rows, at("2026-09-15T00:00:00Z"))).toBe(2);
    // بلا موعد ليست منتهية مهما مرّ الوقت.
    expect(completedCount(rows, at("2027-01-01T00:00:00Z"))).toBe(2);
  });
});
