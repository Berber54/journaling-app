import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { JournalEntry, JournalMedia } from '../../shared/types';
import {
  dailyStreaks,
  formatCount,
  headlineStreak,
  journaledCounts,
  periodStats,
  runDates,
  weeklyStreaks,
  yearsWithEntries,
  type ChartBar,
  type Period,
  type Run,
} from '../lib/insights';
import { digestEntry } from '../lib/entryDigest';
import { WEEKDAY_SHORT, dayKey, longDate, mediumDate, monthGrid, monthYear, shortDayParts, timeOf } from '../lib/dates';
import { ChevronLeft, ChevronRight, Clock, Quote } from './Icons';
import '../styles/insights.css';

interface InsightsViewProps {
  entries: JournalEntry[];
  mediaByEntry: Map<string, JournalMedia[]>;
  leading?: React.ReactNode;
  onOpen: (id: string) => void;
}

type Tone = 'red' | 'purple' | 'gray';

// ─── Streaks ──────────────────────────────────────────────────

/** The line of dots under a streak; the last, larger dot is where it ended. */
function StreakDots({ length, tone }: { length: number; tone: Tone }) {
  const count = Math.min(Math.max(length, 0), 18);
  const dots = Math.max(count, 2);
  return (
    <div className={`streak-dots tone-${tone} ${count === 0 ? 'is-empty' : ''}`} aria-hidden="true">
      <span className="streak-dots-line" />
      {count === 0 ? (
        <span className="streak-dot is-hollow" />
      ) : (
        Array.from({ length: dots }, (_, i) => (
          <span key={i} className={`streak-dot ${i === dots - 1 ? 'is-end' : ''} ${i === 0 ? 'is-start' : ''}`} />
        ))
      )}
    </div>
  );
}

function StreakBlock({ title, kind, run, unit, tone }: { title: string; kind: string; run: Run | null; unit: 'day' | 'week'; tone: Tone }) {
  const length = run?.length ?? 0;
  const dates = run ? runDates(run) : null;
  const unitLabel = unit === 'day' ? (length === 1 ? 'Day' : 'Days') : length === 1 ? 'Week' : 'Weeks';
  const start = dates ? shortDayParts(dates.start) : null;
  const end = dates ? shortDayParts(dates.end) : null;
  const [kindA, kindB] = kind.split(' ');

  return (
    <div className={`streak-block tone-${tone}`}>
      <div className="streak-block-head">
        <div className="streak-block-name">
          <strong>{title}</strong>
          <span>{kindA}</span>
          <span>{kindB}</span>
        </div>
        <div className="streak-block-value">
          <span className="streak-block-number">{length}</span>
          <span className="streak-block-unit">{unitLabel}</span>
        </div>
      </div>
      <StreakDots length={length} tone={tone} />
      <div className="streak-block-dates">
        {start && end ? (
          <>
            <span>{start.day}<br />{start.year}</span>
            <span className="is-end">{end.day}<br />{end.year}</span>
          </>
        ) : (
          <span>No streak yet</span>
        )}
      </div>
    </div>
  );
}

/** Loose paper ribbons behind the current-streak number. Decoration only. */
function Ribbons() {
  return (
    <svg className="current-streak-ribbons" viewBox="0 0 400 320" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="rb-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff8a8a" />
          <stop offset="1" stopColor="#b8406a" />
        </linearGradient>
        <linearGradient id="rb-blue" x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9aa2ff" />
          <stop offset="1" stopColor="#4b4fc9" />
        </linearGradient>
        <linearGradient id="rb-peach" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#f3a47f" />
          <stop offset="1" stopColor="#d9617c" />
        </linearGradient>
        <filter id="rb-soft" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.2" />
        </filter>
      </defs>
      <g filter="url(#rb-soft)">
        <path d="M70 250 C 95 170, 140 120, 190 128 C 228 134, 232 176, 205 205 C 180 232, 150 238, 150 238" fill="none" stroke="url(#rb-red)" strokeWidth="44" strokeLinecap="round" opacity=".78" />
        <path d="M232 92 C 290 70, 345 100, 338 160 C 333 205, 300 232, 262 240" fill="none" stroke="url(#rb-blue)" strokeWidth="40" strokeLinecap="round" opacity=".72" />
        <path d="M118 96 C 150 78, 182 80, 204 98" fill="none" stroke="url(#rb-peach)" strokeWidth="18" strokeLinecap="round" opacity=".5" />
      </g>
      {[
        [40, 60, 14, -20], [356, 52, 10, 30], [330, 268, 13, -40], [52, 176, 9, 50],
        [300, 30, 7, 10], [206, 286, 8, -10], [380, 200, 6, 60], [20, 284, 8, 20],
      ].map(([x, y, r, rot], i) => (
        <ellipse
          key={i}
          cx={x}
          cy={y}
          rx={r}
          ry={r * 0.42}
          transform={`rotate(${rot} ${x} ${y})`}
          fill={i % 2 ? '#8f93ff' : '#ff8f9c'}
          opacity=".35"
        />
      ))}
    </svg>
  );
}

function CurrentStreak({ entries }: { entries: JournalEntry[] }) {
  const streak = useMemo(() => headlineStreak(entries), [entries]);
  const unit = streak.unit === 'week' ? (streak.value === 1 ? 'Week' : 'Weeks') : streak.value === 1 ? 'Day' : 'Days';
  const period = streak.unit === 'week' ? 'weekly' : 'daily';

  let message: React.ReactNode;
  if (streak.value === 0) {
    message = 'Write an entry today to start a new streak.';
  } else if (streak.extended && streak.since && streak.value >= 2) {
    message = (
      <>
        Congratulations! You’ve successfully extended your {period} streak from <strong>{mediumDate(streak.since)}</strong>.
      </>
    );
  } else if (streak.extended) {
    message = streak.unit === 'week' ? 'You’ve journaled this week. Write again next week to grow your streak.' : 'You’ve journaled today. Come back tomorrow to keep it going.';
  } else {
    message = streak.unit === 'week' ? 'Write an entry this week to keep your streak going.' : 'Write an entry today to keep your streak going.';
  }

  return (
    <div className="current-streak">
      <Ribbons />
      <span className="current-streak-label">Current Streak</span>
      <span className="current-streak-number">{streak.value}</span>
      <span className="current-streak-unit">{unit}</span>
      <p className="current-streak-message">{message}</p>
    </div>
  );
}

// ─── Stats ────────────────────────────────────────────────────

/** Round the axis top up to a number whose half is a whole number too. */
function niceTop(max: number): number {
  const steps = [2, 4, 6, 10, 20, 30, 40, 50, 100, 200, 300, 400, 500, 1000];
  return steps.find((s) => s >= max) ?? Math.ceil(max / 1000) * 1000;
}

/**
 * Entries per month (or per year, all-time). One series in white on the tile:
 * hairline solid grid, thin bars rounded only at the data end, every value
 * reachable by hover or keyboard focus and in a table for screen readers.
 */
function BarChart({ bars, caption }: { bars: ChartBar[]; caption: string }) {
  const [active, setActive] = useState<number | null>(null);
  const top = niceTop(Math.max(1, ...bars.map((b) => b.value)));
  const ticks = [top, top / 2, 0];

  return (
    <figure className="bar-chart" aria-label={caption}>
      <div className="bar-plot">
        {ticks.map((t) => (
          <div key={t} className="bar-grid" style={{ bottom: `${(t / top) * 100}%` }}>
            <span className="bar-tick">{t}</span>
          </div>
        ))}
        <div className="bar-columns" onMouseLeave={() => setActive(null)}>
          {bars.map((b, i) => (
            <div
              key={b.full}
              className={`bar-col ${b.future ? 'is-future' : ''} ${active === i ? 'is-active' : ''}`}
              tabIndex={0}
              role="img"
              aria-label={`${b.full}: ${b.value} ${b.value === 1 ? 'entry' : 'entries'}`}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
            >
              {b.value > 0 && <span className="bar" style={{ height: `${(b.value / top) * 100}%` }} />}
              {active === i && (
                <span className={`bar-tip ${i > bars.length / 2 ? 'is-left' : ''}`} aria-hidden="true">
                  <strong>{b.value}</strong> {b.value === 1 ? 'entry' : 'entries'}
                  <small>{b.full}</small>
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="bar-axis" aria-hidden="true">
        {bars.map((b) => (
          <span key={b.full} className={b.future ? 'is-future' : ''}>{b.label}</span>
        ))}
      </div>
      <table className="visually-hidden">
        <caption>{caption}</caption>
        <thead>
          <tr><th scope="col">Period</th><th scope="col">Entries</th></tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.full}><th scope="row">{b.full}</th><td>{b.value}</td></tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

// ─── Calendar ─────────────────────────────────────────────────

function firstPhoto(entry: JournalEntry, mediaByEntry: Map<string, JournalMedia[]>): JournalMedia | null {
  const media = mediaByEntry.get(entry.id) ?? [];
  const byId = new Map(media.map((m) => [m.id, m]));
  for (const id of digestEntry(entry).figureIds) {
    const m = byId.get(id);
    if (m && m.available && m.kind === 'image') return m;
  }
  return media.find((m) => m.available && m.kind === 'image') ?? null;
}

function CalendarCard({ entries, mediaByEntry, onOpen }: { entries: JournalEntry[]; mediaByEntry: Map<string, JournalMedia[]>; onOpen: (id: string) => void }) {
  const byDay = useMemo(() => {
    const map = new Map<string, JournalEntry[]>();
    for (const e of entries) {
      if (e.deleted) continue;
      const key = dayKey(new Date(e.journal_date));
      const list = map.get(key);
      if (list) list.push(e);
      else map.set(key, [e]);
    }
    for (const list of map.values()) {
      list.sort((a, b) => new Date(b.journal_date).getTime() - new Date(a.journal_date).getTime());
    }
    return map;
  }, [entries]);

  // Start on today if it has entries, otherwise on the latest day that does.
  const initial = useMemo(() => {
    const today = new Date();
    if (byDay.has(dayKey(today)) || byDay.size === 0) return today;
    let latest: Date | null = null;
    for (const e of entries) {
      if (e.deleted) continue;
      const d = new Date(e.journal_date);
      if (!latest || d > latest) latest = d;
    }
    return latest ?? today;
    // Only for the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [selected, setSelected] = useState<Date>(initial);
  const [view, setView] = useState({ year: initial.getFullYear(), month: initial.getMonth() });
  const weeks = useMemo(() => monthGrid(view.year, view.month), [view]);
  const todayKey = dayKey(new Date());
  const selectedKey = dayKey(selected);
  const dayEntries = byDay.get(selectedKey) ?? [];
  const cover = dayEntries.map((e) => ({ e, photo: firstPhoto(e, mediaByEntry) })).find((x) => x.photo);

  const step = (delta: number) => {
    const d = new Date(view.year, view.month + delta, 1);
    setView({ year: d.getFullYear(), month: d.getMonth() });
  };

  return (
    <div className="calendar-card">
      <div className="calendar-month">
        <div className="calendar-head">
          <span className="calendar-title">{monthYear(new Date(view.year, view.month, 1))}</span>
          <div className="calendar-nav">
            <button type="button" onClick={() => step(-1)} aria-label="Previous month"><ChevronLeft size={19} strokeWidth={2.3} /></button>
            <button type="button" onClick={() => step(1)} aria-label="Next month"><ChevronRight size={19} strokeWidth={2.3} /></button>
          </div>
        </div>
        <div className="calendar-grid" role="grid" aria-label={monthYear(new Date(view.year, view.month, 1))}>
          {WEEKDAY_SHORT.map((w) => (
            <span key={w} className="calendar-weekday" aria-hidden="true">{w}</span>
          ))}
          {weeks.flat().map((day, i) => {
            if (!day) return <span key={i} />;
            const key = dayKey(day);
            const count = byDay.get(key)?.length ?? 0;
            return (
              <button
                key={i}
                type="button"
                className={[
                  'calendar-day',
                  key === todayKey ? 'is-today' : '',
                  key === selectedKey ? 'is-selected' : '',
                  count ? 'has-entries' : '',
                  day > new Date() ? 'is-future' : '',
                ].join(' ')}
                onClick={() => setSelected(day)}
                aria-label={`${day.toDateString()}${count ? `, ${count} ${plural(count, 'entry', 'entries')}` : ''}`}
                aria-pressed={key === selectedKey}
              >
                <span className="calendar-day-number">{day.getDate()}</span>
                <span className="calendar-day-dot" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>

      <div className="calendar-day-panel">
        {dayEntries.length === 0 ? (
          <div className="calendar-none">
            <span className="calendar-none-date">{longDate(selected.toISOString())}</span>
            <span>No entries on this day.</span>
          </div>
        ) : cover && cover.photo ? (
          <button type="button" className="calendar-cover" onClick={() => onOpen(cover.e.id)}>
            <img src={cover.photo.url} alt="" draggable={false} />
            <span className="calendar-cover-scrim" />
            <span className="calendar-cover-text">
              <strong>{cover.e.title || digestEntry(cover.e).text.split('\n')[0] || 'Untitled'}</strong>
              <small>{longDate(cover.e.journal_date)} · {timeOf(cover.e.journal_date)}</small>
            </span>
            {dayEntries.length > 1 && <span className="calendar-cover-more">+{dayEntries.length - 1} more</span>}
          </button>
        ) : (
          <div className="calendar-list">
            <span className="calendar-list-date">{longDate(selected.toISOString())}</span>
            {dayEntries.map((e) => {
              const d = digestEntry(e);
              return (
                <button key={e.id} type="button" className="calendar-entry" onClick={() => onOpen(e.id)}>
                  <strong>{e.title || d.text.split('\n')[0] || 'Untitled'}</strong>
                  {d.text && <span>{d.text}</span>}
                  <small>{timeOf(e.journal_date)}</small>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── View ─────────────────────────────────────────────────────

export default function InsightsView({ entries, mediaByEntry, leading, onOpen }: InsightsViewProps) {
  const live = useMemo(() => entries.filter((e) => !e.deleted), [entries]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [scrolled, setScrolled] = useState(false);

  const years = useMemo(() => yearsWithEntries(live).slice(0, 3), [live]);
  const thisYear = new Date().getFullYear();
  const [period, setPeriod] = useState<Period>(() => (years.includes(thisYear) ? thisYear : 'all'));
  useEffect(() => {
    if (period !== 'all' && !years.includes(period)) setPeriod(years.includes(thisYear) ? thisYear : 'all');
  }, [years, period, thisYear]);

  const daily = useMemo(() => dailyStreaks(live), [live]);
  const weekly = useMemo(() => weeklyStreaks(live), [live]);
  // As in Journal, the period control lives in the Entries tile and filters
  // only that tile; the tiles around it always cover the whole journal.
  const stats = useMemo(() => periodStats(live, mediaByEntry, period), [live, mediaByEntry, period]);
  const allTime = useMemo(() => periodStats(live, mediaByEntry, 'all'), [live, mediaByEntry]);
  const journaled = useMemo(() => journaledCounts(live), [live]);

  const avgWords = stats.entries ? Math.round(stats.words / stats.entries) : 0;
  const rhythmTotal = allTime.rhythm.reduce((sum, r) => sum + r.value, 0);

  return (
    <div className="pane insights-pane">
      <div ref={scrollRef} className="pane-scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 2)}>
        <header className={`pane-toolbar titlebar-drag ${scrolled ? 'is-scrolled' : ''}`}>
          <div className="toolbar-start">{leading}</div>
          <div className="toolbar-center"><span className="toolbar-title">Insights</span></div>
          <div className="toolbar-end" />
        </header>

        <div className="insights-column">
          <h1 className="large-title insights-title">Insights</h1>

          <section className="ins-section" aria-labelledby="ins-streaks">
            <h2 id="ins-streaks" className="ins-section-title">Streaks</h2>
            <div className="ins-grid ins-grid-streaks">
              <CurrentStreak entries={live} />
              <div className="ins-card streak-pair">
                <StreakBlock title="Longest" kind="Daily Streak" run={daily.longest} unit="day" tone="red" />
                <div className="streak-divider" />
                <StreakBlock title="Recent" kind="Daily Streak" run={daily.recent} unit="day" tone="gray" />
              </div>
              <div className="ins-card streak-pair">
                <StreakBlock title="Longest" kind="Weekly Streak" run={weekly.longest} unit="week" tone="purple" />
                <div className="streak-divider" />
                <StreakBlock
                  title="Previous"
                  kind="Weekly Streak"
                  run={weekly.current ? weekly.previous : weekly.recent}
                  unit="week"
                  tone="gray"
                />
              </div>
            </div>
          </section>

          <section className="ins-section" aria-labelledby="ins-stats">
            <h2 id="ins-stats" className="ins-section-title">Stats</h2>

            <div className="ins-grid ins-grid-stats">
              <div className="stat-tile stat-entries">
                <div className="stat-entries-top">
                  <div className="stat-hero">
                    <span className="stat-hero-number">{formatCount(stats.entries)}</span>
                    <span className="stat-hero-label">{plural(stats.entries, 'Entry', 'Entries')}</span>
                  </div>
                  <BarChart
                    bars={stats.bars}
                    caption={period === 'all' ? 'Entries per year' : `Entries per month in ${period}`}
                  />
                </div>
                <div className="stat-entries-row">
                  <div className="stat-mini">
                    <span className="stat-mini-number">{formatCount(stats.photos)}</span>
                    <span className="stat-mini-label">{plural(stats.photos, 'Photo', 'Photos')}</span>
                  </div>
                  <div className="stat-mini">
                    <span className="stat-mini-number">{formatCount(stats.videos)}</span>
                    <span className="stat-mini-label">{plural(stats.videos, 'Video', 'Videos')}</span>
                  </div>
                  <div className="stat-mini">
                    <span className="stat-mini-number">{formatCount(avgWords)}</span>
                    <span className="stat-mini-label">Words per Entry</span>
                  </div>
                </div>
                <div className="stat-period" role="radiogroup" aria-label="Entries for">
                  {(['all', ...years] as Period[]).map((p) => (
                    <button
                      key={String(p)}
                      type="button"
                      role="radio"
                      aria-checked={period === p}
                      className={period === p ? 'is-selected' : ''}
                      onClick={() => setPeriod(p)}
                    >
                      {p === 'all' ? 'All Time' : p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="ins-stack">
                <div className="stat-tile stat-rhythm">
                  <span className="stat-tile-label">When You Write</span>
                  {rhythmTotal === 0 ? (
                    <span className="stat-rhythm-empty">No entries yet</span>
                  ) : (
                    <div className="stat-chips">
                      {allTime.rhythm.map((r) => (
                        <span key={r.label} className="stat-chip">
                          <Clock size={14} strokeWidth={2.2} />
                          {r.label}
                          <b>{r.value}</b>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="stat-tile stat-written">
                  <span className="stat-tile-label">Written</span>
                  <span className="stat-written-number">{formatCount(allTime.words)}</span>
                  <span className="stat-tile-sub">
                    <Quote size={13} /> {plural(allTime.words, 'Word', 'Words')}
                  </span>
                </div>
              </div>

              <div className="stat-tile stat-journaled">
                <span className="stat-tile-label">Journaled</span>
                <span className="stat-journaled-number">{formatCount(allTime.days)}</span>
                <span className="stat-journaled-unit">{plural(allTime.days, 'Day', 'Days')}</span>
                <div className="stat-journaled-row">
                  <div className="stat-mini">
                    <span className="stat-mini-number">{journaled.thisMonth}</span>
                    <span className="stat-mini-label">This Month</span>
                  </div>
                  <div className="stat-mini">
                    <span className="stat-mini-number">{journaled.thisYear}</span>
                    <span className="stat-mini-label">This Year</span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="ins-section" aria-labelledby="ins-calendar">
            <h2 id="ins-calendar" className="ins-section-title">Calendar</h2>
            <CalendarCard entries={live} mediaByEntry={mediaByEntry} onOpen={onOpen} />
          </section>
        </div>
      </div>
    </div>
  );
}
