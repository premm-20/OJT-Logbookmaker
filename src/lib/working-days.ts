/**
 * Working days for a logbook: Monday–Saturday, Sundays skipped, plus any
 * dates the student chose to skip (holidays, leave). The logbook
 * has a fixed number of day pages, so when a range has more working days
 * than pages, just enough Saturdays are left out (spread evenly across the
 * range) for the logbook to still end on the chosen end date.
 */

/** Day pages the logbook holds. */
export const MAX_LOGBOOK_DAYS = 75;

/** A date as YYYY-MM-DD in local time. */
export function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Mon–Sat dates from start to end (inclusive), without the `skip` dates
 * (YYYY-MM-DD), trimmed to fit `maxDays` by skipping Saturdays.
 */
export function getWorkingDays(start: Date, end: Date, maxDays = MAX_LOGBOOK_DAYS, skip: Iterable<string> = []): Date[] {
  const skipped = new Set(skip);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return [];
  const cur = new Date(start <= end ? start : end);
  const last = new Date(start <= end ? end : start);
  cur.setHours(0, 0, 0, 0);
  last.setHours(0, 0, 0, 0);

  const days: Date[] = [];
  while (cur <= last && days.length < 2000) {
    if (cur.getDay() !== 0 && !skipped.has(toYmd(cur))) days.push(new Date(cur));
    cur.setDate(cur.getDate() + 1);
  }

  const excess = days.length - maxDays;
  if (excess <= 0) return days;

  const saturdays = days.filter((d) => d.getDay() === 6);
  // Even with every Saturday off it won't fit: return all, the caller reports it.
  if (excess > saturdays.length) return days;

  // Pick `excess` Saturdays evenly spaced through the range.
  const dropped = new Set<number>();
  for (let k = 0; k < excess; k++) {
    const idx = Math.min(saturdays.length - 1, Math.floor(((k + 0.5) * saturdays.length) / excess));
    dropped.add(saturdays[idx].getTime());
  }
  return days.filter((d) => !dropped.has(d.getTime()));
}

/** Same as getWorkingDays, from YYYY-MM-DD strings. */
export function getWorkingDaysYmd(start: string, end: string, maxDays = MAX_LOGBOOK_DAYS, skip: Iterable<string> = []): Date[] {
  const [y1, m1, d1] = start.split("-").map(Number);
  const [y2, m2, d2] = end.split("-").map(Number);
  return getWorkingDays(new Date(y1, (m1 || 1) - 1, d1 || 1), new Date(y2, (m2 || 1) - 1, d2 || 1), maxDays, skip);
}
