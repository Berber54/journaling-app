/**
 * Date wording, matched to Apple's Journal:
 *   card footer   "Wed, Apr 1 at 5:29 PM"        (", 2025" added for other years)
 *   month header  "March"                        ("March 2025" for other years)
 *   entry header  "Wednesday, April 1, 2026"
 */

const LOCALE = 'en-US';

const sameYear = (a: Date, b: Date) => a.getFullYear() === b.getFullYear();

export function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' });
}

export function cardDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(LOCALE, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear(d, now) ? {} : { year: 'numeric' }),
  });
  return `${day} at ${timeOf(iso)}`;
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString(LOCALE, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function monthHeader(d: Date, now = new Date()): string {
  return d.toLocaleDateString(LOCALE, {
    month: 'long',
    ...(sameYear(d, now) ? {} : { year: 'numeric' }),
  });
}

export function monthYear(d: Date): string {
  return d.toLocaleDateString(LOCALE, { month: 'long', year: 'numeric' });
}

/** "May 24" over "2024", as the streak tiles print their endpoints. */
export function shortDayParts(d: Date): { day: string; year: string } {
  return {
    day: d.toLocaleDateString(LOCALE, { month: 'long', day: 'numeric' }),
    year: String(d.getFullYear()),
  };
}

export function mediumDate(d: Date): string {
  return d.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Local calendar day as YYYY-MM-DD — the unit streaks and the calendar count in. */
export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Whole days since 1970-01-01 for a local calendar date (DST-proof). */
export function dayNumber(d: Date): number {
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

export function dateFromDayNumber(n: number): Date {
  const utc = new Date(n * 86_400_000);
  return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

/** Weeks start on Sunday. 1970-01-01 was a Thursday, hence the +4. */
export function weekNumber(dayNum: number): number {
  return Math.floor((dayNum + 4) / 7);
}

/** The six-row grid of a month, Sunday first; days outside the month are null. */
export function monthGrid(year: number, month: number): (Date | null)[][] {
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(new Date(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (Date | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export const WEEKDAY_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
export const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
export const MONTH_LETTER = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
