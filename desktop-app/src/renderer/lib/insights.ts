import type { JournalEntry, JournalMedia } from '../../shared/types';
import { digestEntry } from './entryDigest';
import { dateFromDayNumber, dayNumber, weekNumber } from './dates';

/**
 * Everything on the Insights screen and the sidebar's Insights card, computed
 * from the entries on this device. Pure functions of their inputs, so they are
 * memoised by the views and recomputed only when entries change.
 */

export interface Run {
  /** First and last unit (day number or week number) of the run, inclusive. */
  start: number;
  end: number;
  length: number;
  /** Day numbers of the run's first and last entries — what its dates show. */
  firstDay: number;
  lastDay: number;
}

export interface StreakInfo {
  unit: 'day' | 'week';
  current: Run | null;
  longest: Run | null;
  /** The most recent run, current or not. */
  recent: Run | null;
  /** The run before the most recent one. */
  previous: Run | null;
}

/** One entry's day, and the unit (that day, or its week) it counts toward. */
interface StreakPoint {
  unit: number;
  day: number;
}

function runsOf(points: StreakPoint[]): Run[] {
  // A unit only ever grows with the day, so day order is also unit order.
  const sorted = [...points].sort((a, b) => a.day - b.day);
  const runs: Run[] = [];
  for (const { unit, day } of sorted) {
    const last = runs[runs.length - 1];
    if (last && unit === last.end) {
      last.lastDay = day;
    } else if (last && unit === last.end + 1) {
      last.end = unit;
      last.length += 1;
      last.lastDay = day;
    } else {
      runs.push({ start: unit, end: unit, length: 1, firstDay: day, lastDay: day });
    }
  }
  return runs;
}

function streakFrom(points: StreakPoint[], nowUnit: number, unit: 'day' | 'week'): StreakInfo {
  const runs = runsOf(points);
  const recent = runs[runs.length - 1] ?? null;
  const previous = runs[runs.length - 2] ?? null;
  // A streak is still alive through the unit after its last entry: yesterday's
  // entry keeps a daily streak going until today is over.
  const current = recent && nowUnit - recent.end <= 1 ? recent : null;
  let longest: Run | null = null;
  for (const r of runs) {
    if (!longest || r.length >= longest.length) longest = r;
  }
  return { unit, current, longest, recent, previous };
}

const live = (entries: JournalEntry[]) => entries.filter((e) => !e.deleted);

const entryDays = (entries: JournalEntry[]) => live(entries).map((e) => dayNumber(new Date(e.journal_date)));

export function dailyStreaks(entries: JournalEntry[], now = new Date()): StreakInfo {
  const points = entryDays(entries).map((day) => ({ unit: day, day }));
  return streakFrom(points, dayNumber(now), 'day');
}

export function weeklyStreaks(entries: JournalEntry[], now = new Date()): StreakInfo {
  const points = entryDays(entries).map((day) => ({ unit: weekNumber(day), day }));
  return streakFrom(points, weekNumber(dayNumber(now)), 'week');
}

export interface HeadlineStreak {
  value: number;
  unit: 'day' | 'week';
  /** Day of the streak's first entry, for "…from Dec 17, 2025". */
  since: Date | null;
  /** The streak already includes today (daily) or this week (weekly). */
  extended: boolean;
}

/**
 * The single streak Journal puts up front: a daily streak once it's at least
 * two days long, otherwise the weekly streak — which is how an every-few-days
 * writer still sees a number that means something.
 */
export function headlineStreak(entries: JournalEntry[], now = new Date()): HeadlineStreak {
  const today = dayNumber(now);
  const daily = dailyStreaks(entries, now);
  if (daily.current && daily.current.length >= 2) {
    return {
      value: daily.current.length,
      unit: 'day',
      since: dateFromDayNumber(daily.current.start),
      extended: daily.current.end === today,
    };
  }
  const weekly = weeklyStreaks(entries, now);
  if (weekly.current) {
    return {
      value: weekly.current.length,
      unit: 'week',
      since: dateFromDayNumber(weekly.current.firstDay),
      extended: weekly.current.end === weekNumber(today),
    };
  }
  return {
    value: daily.current ? 1 : 0,
    unit: 'day',
    since: daily.current ? dateFromDayNumber(daily.current.start) : null,
    extended: !!daily.current && daily.current.end === today,
  };
}

/** The days of a run's first and last entries (for a weekly run, not its week boundaries). */
export function runDates(run: Run): { start: Date; end: Date } {
  return { start: dateFromDayNumber(run.firstDay), end: dateFromDayNumber(run.lastDay) };
}

// ─── Stats ────────────────────────────────────────────────────

export type Period = 'all' | number; // a calendar year

export interface ChartBar {
  /** Axis label: a month's initial, or a year. */
  label: string;
  /** Spelled out, for the tooltip and the table view. */
  full: string;
  value: number;
  /** A month that hasn't happened yet — drawn dimmer. */
  future: boolean;
}

export interface PeriodStats {
  entries: number;
  words: number;
  photos: number;
  videos: number;
  days: number;
  /** Bars for the chart: months of the year, or years for all-time. */
  bars: ChartBar[];
  /** Entries by time of day, largest first, zeros dropped. */
  rhythm: { label: string; value: number }[];
}

function inPeriod(e: JournalEntry, period: Period): boolean {
  return period === 'all' || new Date(e.journal_date).getFullYear() === period;
}

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

function partOfDay(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Morning';
  if (hour >= 12 && hour < 17) return 'Afternoon';
  if (hour >= 17 && hour < 21) return 'Evening';
  return 'Night';
}

export function periodStats(
  entries: JournalEntry[],
  mediaByEntry: Map<string, JournalMedia[]>,
  period: Period
): PeriodStats {
  const list = live(entries).filter((e) => inPeriod(e, period));
  let words = 0;
  let photos = 0;
  let videos = 0;
  const days = new Set<number>();
  const rhythm = new Map<string, number>();

  for (const e of list) {
    const d = new Date(e.journal_date);
    words += digestEntry(e).words;
    days.add(dayNumber(d));
    const part = partOfDay(d.getHours());
    rhythm.set(part, (rhythm.get(part) ?? 0) + 1);
    for (const m of mediaByEntry.get(e.id) ?? []) {
      if (m.kind === 'video') videos += 1;
      else photos += 1;
    }
  }

  let bars: ChartBar[];
  const now = new Date();
  if (period === 'all') {
    const byYear = new Map<number, number>();
    for (const e of list) {
      const y = new Date(e.journal_date).getFullYear();
      byYear.set(y, (byYear.get(y) ?? 0) + 1);
    }
    const years = [...byYear.keys()].sort((a, b) => a - b);
    // Every year from the first entry to now, so a gap year shows as a gap.
    const first = years[0] ?? now.getFullYear();
    const last = Math.max(years[years.length - 1] ?? first, now.getFullYear());
    bars = [];
    for (let y = Math.max(first, last - 11); y <= last; y++) {
      bars.push({ label: `’${String(y).slice(2)}`, full: String(y), value: byYear.get(y) ?? 0, future: false });
    }
  } else {
    const byMonth = new Array(12).fill(0);
    for (const e of list) byMonth[new Date(e.journal_date).getMonth()] += 1;
    bars = byMonth.map((value, i) => ({
      label: MONTHS[i],
      full: new Date(period, i, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      value,
      future: period > now.getFullYear() || (period === now.getFullYear() && i > now.getMonth()),
    }));
  }

  return {
    entries: list.length,
    words,
    photos,
    videos,
    days: days.size,
    bars,
    rhythm: [...rhythm.entries()]
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value),
  };
}

/** Calendar years that have at least one entry, newest first. */
export function yearsWithEntries(entries: JournalEntry[]): number[] {
  const years = new Set(live(entries).map((e) => new Date(e.journal_date).getFullYear()));
  return [...years].sort((a, b) => b - a);
}

export interface SidebarInsights {
  streak: HeadlineStreak;
  entriesThisYear: number;
  daysJournaled: number;
  wordsThisYear: number;
}

export function sidebarInsights(entries: JournalEntry[], now = new Date()): SidebarInsights {
  const year = now.getFullYear();
  const list = live(entries);
  const days = new Set<number>();
  let entriesThisYear = 0;
  let wordsThisYear = 0;
  for (const e of list) {
    const d = new Date(e.journal_date);
    days.add(dayNumber(d));
    if (d.getFullYear() === year) {
      entriesThisYear += 1;
      wordsThisYear += digestEntry(e).words;
    }
  }
  return { streak: headlineStreak(entries, now), entriesThisYear, daysJournaled: days.size, wordsThisYear };
}

export function journaledCounts(entries: JournalEntry[], now = new Date()): { thisMonth: number; thisYear: number } {
  const month = new Set<number>();
  const year = new Set<number>();
  for (const e of live(entries)) {
    const d = new Date(e.journal_date);
    if (d.getFullYear() !== now.getFullYear()) continue;
    year.add(dayNumber(d));
    if (d.getMonth() === now.getMonth()) month.add(dayNumber(d));
  }
  return { thisMonth: month.size, thisYear: year.size };
}

export const formatCount = (n: number) => n.toLocaleString('en-US');
