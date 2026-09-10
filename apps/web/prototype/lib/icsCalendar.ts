/**
 * ملف تقويم (.ics) لجلسات المعسكر — يُفتح في قوقل وآبل وأوتلوك.
 *
 * نقي يعيد نصّاً، والتنزيل في `downloadIcs`. الرابط لا يُكتب في الملف: رابط
 * الجلسة مقفل حتى نافذة الدخول، وملفٌّ يحمله يعيد فتح ما أُقفل. بدله رابط صفحة
 * المعسكر حيث يُفتح الرابط في وقته.
 */

export type CalendarEvent = {
  uid: string;
  title: string;
  startAt: string;
  endAt: string;
  description?: string;
  url?: string;
};

/** 2026-09-13T17:00:00.000Z ⇒ 20260913T170000Z */
function icsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

/** RFC 5545: الفاصلة والفاصلة المنقوطة والشرطة المائلة والسطر الجديد تُهرَّب. */
function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * طيّ الأسطر الطويلة. المعيار ٧٥ «ثُمانية»، والحرف العربي ثُمانيتان في UTF-8،
 * فالطيّ عند ٣٥ حرفاً آمن للعربية والإنجليزية معاً.
 */
function fold(line: string): string {
  const chars = [...line];
  if (chars.length <= 35) return line;
  const parts: string[] = [];
  for (let i = 0; i < chars.length; i += 35) parts.push(chars.slice(i, i + 35).join(""));
  return parts.join("\r\n ");
}

export function buildIcs(events: CalendarEvent[], calendarName: string, now: Date = new Date()): string {
  const stamp = icsDate(now.toISOString());
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ETRA//Bootcamp Schedule//AR",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(calendarName)}`,
    "X-WR-TIMEZONE:Asia/Riyadh",
  ];
  for (const event of events) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:${event.uid}@etra.sa`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icsDate(event.startAt)}`,
      `DTEND:${icsDate(event.endAt)}`,
      `SUMMARY:${escapeText(event.title)}`,
      ...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
      ...(event.url ? [`URL:${event.url}`] : []),
      // تنبيه قبل ربع ساعة — لحظة فتح رابط الدخول.
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "TRIGGER:-PT15M",
      `DESCRIPTION:${escapeText(event.title)}`,
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** يُنزّل الملف في المتصفّح. */
export function downloadIcs(content: string, fileName: string): void {
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
