import { describe, expect, it } from "vitest";
import {
  applyTitlePattern,
  findOverlaps,
  generateSessions,
  riyadhIso,
  riyadhParts,
  type ScheduleDraft,
} from "./bootcampScheduleBuilder";

const draft = (over: Partial<ScheduleDraft> = {}): ScheduleDraft => ({
  startDate: "2026-09-13", // الأحد
  weekdays: [0, 2, 4], // أحد، ثلاثاء، خميس
  time: "20:00",
  durationMinutes: 120,
  count: 6,
  titlePattern: "الجلسة {n}",
  meetingUrl: " https://discord.gg/camp ",
  delivery: "EXTERNAL",
  ...over,
});

describe("منشئ جدول المعسكر", () => {
  it("الساعة بتوقيت الرياض مهما كانت منطقة الجهاز", () => {
    expect(riyadhIso("2026-09-13", "20:00")).toBe("2026-09-13T17:00:00.000Z");
    expect(riyadhParts("2026-09-13T17:00:00.000Z")).toEqual({ date: "2026-09-13", time: "20:00" });
    // منتصف الليل في الرياض يعود لليوم التالي لا لـUTC
    expect(riyadhParts("2026-09-13T21:30:00.000Z")).toEqual({ date: "2026-09-14", time: "00:30" });
  });

  it("أسبوعان × ثلاثة أيام = ست جلسات بتواريخها وأرقامها", () => {
    const rows = generateSessions(draft());
    expect(rows.map((row) => row.startAt)).toEqual([
      "2026-09-13T17:00:00.000Z",
      "2026-09-15T17:00:00.000Z",
      "2026-09-17T17:00:00.000Z",
      "2026-09-20T17:00:00.000Z",
      "2026-09-22T17:00:00.000Z",
      "2026-09-24T17:00:00.000Z",
    ]);
    expect(rows[0]!.endAt).toBe("2026-09-13T19:00:00.000Z");
    expect(rows.map((row) => row.title)).toEqual([
      "الجلسة ١", "الجلسة ٢", "الجلسة ٣", "الجلسة ٤", "الجلسة ٥", "الجلسة ٦",
    ]);
    expect(rows[0]!.meetingUrl).toBe("https://discord.gg/camp");
  });

  it("يعبر نهاية الشهر ويبدأ من أول يوم مختار بعد تاريخ البداية", () => {
    const rows = generateSessions(draft({ startDate: "2026-09-29", weekdays: [4], count: 2 }));
    expect(rows.map((row) => row.startAt.slice(0, 10))).toEqual(["2026-10-01", "2026-10-08"]);
  });

  it("لا جلسات بلا أيام أو بعدد صفر، وسقفه ٦٠", () => {
    expect(generateSessions(draft({ weekdays: [] }))).toEqual([]);
    expect(generateSessions(draft({ count: 0 }))).toEqual([]);
    expect(generateSessions(draft({ weekdays: [0, 1, 2, 3, 4, 5, 6], count: 500 }))).toHaveLength(60);
  });

  it("يرقّم العنوان حتى بلا {n}", () => {
    expect(applyTitlePattern("أساسيات React — الجلسة {n}", 3)).toBe("أساسيات React — الجلسة ٣");
    expect(applyTitlePattern("ورشة", 2)).toBe("ورشة ٢");
    expect(applyTitlePattern("  ", 1)).toBe("الجلسة ١");
  });

  it("يلتقط التداخل داخل الجدول ومع الجلسات القائمة", () => {
    const rows = [
      { startAt: "2026-09-13T17:00:00Z", endAt: "2026-09-13T19:00:00Z" },
      { startAt: "2026-09-13T18:00:00Z", endAt: "2026-09-13T20:00:00Z" },
      { startAt: "2026-09-15T17:00:00Z", endAt: "2026-09-15T19:00:00Z" },
    ];
    expect([...findOverlaps(rows)]).toEqual([0, 1]);
    expect([...findOverlaps([rows[2]!], [{ startAt: "2026-09-15T18:30:00Z", endAt: "2026-09-15T19:30:00Z" }])]).toEqual([0]);
    // متلاصقتان لا متداخلتان
    expect(findOverlaps([rows[0]!, { startAt: "2026-09-13T19:00:00Z", endAt: "2026-09-13T20:00:00Z" }]).size).toBe(0);
  });
});
