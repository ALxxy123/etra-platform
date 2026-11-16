const DAY_MS = 86_400_000;
const riyadh = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Riyadh',
});

export function riyadhDate(now: Date) {
  const parts = riyadh.formatToParts(now);
  return ['year', 'month', 'day'].map((key) => parts.find((part) => part.type === key)!.value).join('-');
}

export function shiftDate(day: string, offset: number) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * DAY_MS).toISOString().slice(0, 10);
}

export function streakSummary(days: string[], today: string) {
  const sorted = [...new Set(days.filter((day) => day <= today))].sort();
  const active = new Set(sorted);
  let longest = 0;
  let run = 0;
  let previous: string | undefined;
  for (const day of sorted) {
    run = previous && shiftDate(previous, 1) === day ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  let cursor = active.has(today) ? today : shiftDate(today, -1);
  let current = 0;
  while (active.has(cursor)) {
    current++;
    cursor = shiftDate(cursor, -1);
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(today, i - 6);
    return { date, active: active.has(date) };
  });
  return { current, longest, week };
}
