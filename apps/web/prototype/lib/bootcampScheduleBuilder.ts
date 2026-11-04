/**
 * «منشئ جدول المعسكر» عند المرشد — منطق نقي بلا واجهة، فيُختبر وحده.
 *
 * المرشد يختار أيام الأسبوع وساعة البدء والمدة وعدد الجلسات، فتتولّد الجلسات
 * بتواريخها. **الوقت بتوقيت الرياض صراحةً** لا بتوقيت الجهاز: مرشد مسافر أو
 * جهاز مضبوط خطأً كان سيجعل «٨ مساءً» تصل الطلاب ٧ أو ٩.
 */

import { formatArNumber } from "./formatAr";

/** توقيت الرياض ثابت بلا توقيت صيفي. */
const RIYADH_OFFSET = "+03:00";

export const WEEKDAYS = [
  { value: 0, label: "الأحد" },
  { value: 1, label: "الإثنين" },
  { value: 2, label: "الثلاثاء" },
  { value: 3, label: "الأربعاء" },
  { value: 4, label: "الخميس" },
  { value: 5, label: "الجمعة" },
  { value: 6, label: "السبت" },
] as const;

export const MAX_BATCH = 60;

export type ScheduleDraft = {
  /** YYYY-MM-DD بتوقيت الرياض */
  startDate: string;
  /** 0 = الأحد … 6 = السبت */
  weekdays: number[];
  /** HH:mm بتوقيت الرياض */
  time: string;
  durationMinutes: number;
  count: number;
  /** `{n}` يُستبدل برقم الجلسة */
  titlePattern: string;
  meetingUrl: string;
  /** Built-in ETRA classroom (no link needed) or an external link. */
  delivery: SessionDelivery;
};

export type SessionDelivery = "ETRA_LIVE" | "EXTERNAL";

export type DraftSession = {
  key: string;
  title: string;
  startAt: string;
  endAt: string;
  meetingUrl: string;
  delivery: SessionDelivery;
};

/** «2026-09-12» + «20:00» ⇒ لحظة ISO لتلك الساعة في الرياض. */
export function riyadhIso(date: string, time: string): string {
  return new Date(`${date}T${time}:00${RIYADH_OFFSET}`).toISOString();
}

/** العكس: لحظة ISO ⇒ تاريخ وساعة بتوقيت الرياض، لتعبئة نموذج التعديل. */
export function riyadhParts(iso: string): { date: string; time: string } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Riyadh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** اليوم بتوقيت الرياض — القيمة الافتراضية لتاريخ بداية الجدول. */
export function riyadhToday(now: Date = new Date()): string {
  return riyadhParts(now.toISOString()).date;
}

/** يوم الأسبوع لتاريخ تقويمي — لا يتأثّر بمنطقة الجهاز. */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

export function applyTitlePattern(pattern: string, n: number): string {
  const base = pattern.trim() || "الجلسة {n}";
  return base.includes("{n}")
    ? base.replaceAll("{n}", formatArNumber(n))
    : `${base} ${formatArNumber(n)}`;
}

/**
 * الجلسات المتولّدة، مرتّبة زمنياً. تبدأ من `startDate` نفسه إن وافق يوماً
 * مختاراً. سقف الأمان سنة: أيام بلا اختيار لا تُدخل حلقة لا تنتهي.
 */
export function generateSessions(draft: ScheduleDraft): DraftSession[] {
  const days = new Set(draft.weekdays);
  const count = Math.min(Math.max(0, Math.floor(draft.count)), MAX_BATCH);
  if (!days.size || !count || !/^\d{4}-\d{2}-\d{2}$/.test(draft.startDate) || !/^\d{2}:\d{2}$/.test(draft.time)) {
    return [];
  }
  const rows: DraftSession[] = [];
  for (let offset = 0; offset < 366 && rows.length < count; offset += 1) {
    const date = addDays(draft.startDate, offset);
    if (!days.has(weekdayOf(date))) continue;
    const startAt = riyadhIso(date, draft.time);
    const n = rows.length + 1;
    rows.push({
      key: `${date}-${n}`,
      title: applyTitlePattern(draft.titlePattern, n),
      startAt,
      endAt: new Date(new Date(startAt).getTime() + draft.durationMinutes * 60_000).toISOString(),
      meetingUrl: draft.delivery === "ETRA_LIVE" ? "" : draft.meetingUrl.trim(),
      delivery: draft.delivery,
    });
  }
  return rows;
}

type Window = { startAt: string; endAt: string };

/** أزواج الجلسات المتداخلة (بالفهارس) — للتنبيه قبل النشر. */
export function findOverlaps(sessions: Window[], existing: Window[] = []): Set<number> {
  const clash = new Set<number>();
  const overlaps = (a: Window, b: Window) =>
    new Date(a.startAt) < new Date(b.endAt) && new Date(b.startAt) < new Date(a.endAt);
  sessions.forEach((row, i) => {
    if (existing.some((other) => overlaps(row, other))) clash.add(i);
    sessions.forEach((other, j) => {
      if (i !== j && overlaps(row, other)) clash.add(i);
    });
  });
  return clash;
}
