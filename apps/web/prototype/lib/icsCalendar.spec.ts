import { describe, expect, it } from "vitest";
import { buildIcs } from "./icsCalendar";

describe("ملف التقويم", () => {
  const ics = buildIcs(
    [
      {
        uid: "s-1",
        title: "الجلسة ١: أساسيات React, و JSX; مقدمة",
        startAt: "2026-09-13T17:00:00.000Z",
        endAt: "2026-09-13T19:00:00.000Z",
        description: "سطر أول\nسطر ثانٍ",
        url: "https://etra.sa/student/bootcamps/c1",
      },
    ],
    "معسكر تطوير الويب",
    new Date("2026-09-10T12:00:00Z"),
  );
  const unfolded = ics.replace(/\r\n /g, "");

  it("يكتب الموعد بصيغة UTC المعيارية مع تنبيه قبل ربع ساعة", () => {
    expect(unfolded).toContain("DTSTART:20260913T170000Z");
    expect(unfolded).toContain("DTEND:20260913T190000Z");
    expect(unfolded).toContain("DTSTAMP:20260910T120000Z");
    expect(unfolded).toContain("TRIGGER:-PT15M");
    expect(unfolded).toContain("UID:s-1@etra.sa");
  });

  it("يهرّب الفواصل والأسطر ويطوي الطويل منها بفواصل CRLF", () => {
    expect(unfolded).toContain("SUMMARY:الجلسة ١: أساسيات React\\, و JSX\\; مقدمة");
    expect(unfolded).toContain("DESCRIPTION:سطر أول\\nسطر ثانٍ");
    expect(ics.split("\r\n").every((line) => [...line].length <= 36)).toBe(true);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
