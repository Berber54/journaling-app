import { useMemo, useState } from 'react';
import { Popover, type AnchorRect } from './Popover';
import { ChevronLeft, ChevronRight } from './Icons';
import { WEEKDAY_LETTER, dayKey, monthGrid, monthYear } from '../lib/dates';

interface DateTimePickerProps {
  anchor: AnchorRect;
  value: string;
  /** Called on every change; the entry's date updates live, as in Journal. */
  onChange: (iso: string) => void;
  onClose: () => void;
  ignore?: Element | null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar popover behind an entry's date line. */
export default function DateTimePicker({ anchor, value, onChange, onClose, ignore }: DateTimePickerProps) {
  const current = new Date(value);
  const [viewYear, setViewYear] = useState(current.getFullYear());
  const [viewMonth, setViewMonth] = useState(current.getMonth());

  const weeks = useMemo(() => monthGrid(viewYear, viewMonth), [viewYear, viewMonth]);
  const todayKey = dayKey(new Date());
  const selectedKey = dayKey(current);

  const step = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const pickDay = (day: Date) => {
    const next = new Date(current);
    next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    onChange(next.toISOString());
  };

  const pickTime = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;
    const next = new Date(current);
    next.setHours(h, m, 0, 0);
    onChange(next.toISOString());
  };

  const setNow = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    onChange(now.toISOString());
  };

  return (
    <Popover anchor={anchor} placement="bottom-start" onClose={onClose} ignore={ignore} className="date-picker" ariaLabel="Entry date">
      <div className="dp-header">
        <span className="dp-month">{monthYear(new Date(viewYear, viewMonth, 1))}</span>
        <div className="dp-nav">
          <button type="button" className="dp-nav-btn" onClick={() => step(-1)} aria-label="Previous month">
            <ChevronLeft size={17} strokeWidth={2.3} />
          </button>
          <button type="button" className="dp-nav-btn" onClick={() => step(1)} aria-label="Next month">
            <ChevronRight size={17} strokeWidth={2.3} />
          </button>
        </div>
      </div>

      <div className="dp-grid" role="grid">
        {WEEKDAY_LETTER.map((w, i) => (
          <span key={`w${i}`} className="dp-weekday" aria-hidden="true">{w}</span>
        ))}
        {weeks.flat().map((day, i) =>
          day ? (
            <button
              key={i}
              type="button"
              className={[
                'dp-day',
                dayKey(day) === selectedKey ? 'is-selected' : '',
                dayKey(day) === todayKey ? 'is-today' : '',
              ].join(' ')}
              data-autofocus={dayKey(day) === selectedKey || undefined}
              onClick={() => pickDay(day)}
              aria-label={day.toDateString()}
              aria-pressed={dayKey(day) === selectedKey}
            >
              {day.getDate()}
            </button>
          ) : (
            <span key={i} />
          )
        )}
      </div>

      <div className="dp-footer">
        <label className="dp-time-label">
          Time
          <input
            type="time"
            className="dp-time"
            value={`${pad(current.getHours())}:${pad(current.getMinutes())}`}
            onChange={(e) => pickTime(e.target.value)}
          />
        </label>
        <button type="button" className="btn btn-secondary dp-now" onClick={setNow}>
          Now
        </button>
      </div>
    </Popover>
  );
}
