import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { JournalEntry, ExportFormat, ExportLayout, ExportResult } from '../../shared/types';
import { Sheet } from './Sheet';
import { Check } from './Icons';
import { digestEntry } from '../lib/entryDigest';
import '../styles/export.css';
import { THIS_DEVICE } from '../lib/platform';

interface ExportPanelProps {
  entries: JournalEntry[];
  /** Entries ticked when the panel opens — all of them, or just the open one. */
  initialSelection: string[];
  onClose: () => void;
}

const FORMATS: { id: ExportFormat; label: string; hint: string }[] = [
  {
    id: 'markdown',
    label: 'Markdown (.md)',
    hint: 'Titles, dates and your text as headed Markdown. The easiest thing to drop into a chat window.',
  },
  {
    id: 'text',
    label: 'Plain Text (.txt)',
    hint: 'No markup at all — just the words, with a title and date above each entry.',
  },
  {
    id: 'json',
    label: 'JSON (.json)',
    hint: 'Every field per entry: plain text, the original HTML, dates and attachment details. For scripts and tooling.',
  },
];

const LAYOUTS: { id: ExportLayout; label: string }[] = [
  { id: 'single', label: 'One file' },
  { id: 'per-entry', label: 'One file per entry' },
];

function monthLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function ExportPanel({ entries, initialSelection, onClose }: ExportPanelProps) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialSelection));
  const [format, setFormat] = useState<ExportFormat>('markdown');
  const [layout, setLayout] = useState<ExportLayout>('single');
  const [includeMedia, setIncludeMedia] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ExportResult | null>(null);

  // Remember the last-used options, the same way the rest of Settings persists.
  useEffect(() => {
    (async () => {
      const [savedFormat, savedLayout, savedMedia] = await Promise.all([
        window.electronAPI.settingsGet('export_format'),
        window.electronAPI.settingsGet('export_layout'),
        window.electronAPI.settingsGet('export_media'),
      ]);
      if (savedFormat === 'markdown' || savedFormat === 'text' || savedFormat === 'json') {
        setFormat(savedFormat);
      }
      if (savedLayout === 'single' || savedLayout === 'per-entry') setLayout(savedLayout);
      if (savedMedia === 'true') setIncludeMedia(true);
    })();
  }, []);

  const visible = useMemo(
    () =>
      [...entries]
        .filter((e) => !e.deleted)
        .sort((a, b) => new Date(b.journal_date).getTime() - new Date(a.journal_date).getTime()),
    [entries]
  );

  const grouped = useMemo(() => {
    const groups = new Map<string, JournalEntry[]>();
    for (const entry of visible) {
      const key = monthLabel(entry.journal_date);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(entry);
    }
    return groups;
  }, [visible]);

  const toggle = (id: string) => {
    setResult(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const run = useCallback(async () => {
    if (selected.size === 0 || busy) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      // `null` means "everything" to the main process — send it when the whole
      // journal is ticked so the export can't miss an entry written since the
      // panel opened.
      const ids = selected.size === visible.length ? null : [...selected];
      const outcome = await window.electronAPI.exportRun({ ids, format, layout, includeMedia });
      if (!outcome.canceled) {
        setResult(outcome);
        await Promise.all([
          window.electronAPI.settingsSet('export_format', format),
          window.electronAPI.settingsSet('export_layout', layout),
          window.electronAPI.settingsSet('export_media', includeMedia ? 'true' : 'false'),
        ]);
      }
    } catch (err: any) {
      setError(err?.message || 'The export failed.');
    } finally {
      setBusy(false);
    }
  }, [selected, busy, visible.length, format, layout, includeMedia]);

  const formatHint = FORMATS.find((f) => f.id === format)?.hint ?? '';

  const footer = (
    <>
      <span className="export-count">
        {selected.size} of {visible.length} selected
      </span>
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        {result ? 'Done' : 'Cancel'}
      </button>
      <button type="button" className="btn btn-primary" onClick={run} disabled={busy || selected.size === 0}>
        {busy ? 'Exporting…' : `Export ${selected.size} ${selected.size === 1 ? 'Entry' : 'Entries'}`}
      </button>
    </>
  );

  return (
    <Sheet title="Export Entries" onClose={onClose} width={620} footer={footer} className="export-sheet">
      <p className="export-intro">
        Write entries out as files you can read anywhere, or hand to an AI tool of your choosing. Nothing leaves {THIS_DEVICE}.
      </p>

      {result && (
        <div className="export-done" role="status">
          <strong>
            Exported {result.entryCount} {result.entryCount === 1 ? 'entry' : 'entries'} to {result.fileCount}{' '}
            {result.fileCount === 1 ? 'file' : 'files'}.
          </strong>
          <span className="export-done-path">{result.path}</span>
          {result.missingMediaCount > 0 && (
            <span className="export-done-warn">
              {result.missingMediaCount} {result.missingMediaCount === 1 ? 'attachment hasn’t' : 'attachments haven’t'} synced to{' '}
              {THIS_DEVICE} yet and couldn’t be included.
            </span>
          )}
          <button type="button" className="btn btn-plain" onClick={() => window.electronAPI.exportReveal(result.path)}>
            Show in Folder
          </button>
        </div>
      )}
      {error && <div className="export-error" role="alert">{error}</div>}

      <section className="form-section">
        <h3 className="form-section-title">Options</h3>
        <div className="form-group">
          <div className="form-row">
            <span className="form-row-label">Format</span>
            <select
              className="form-select"
              value={format}
              onChange={(e) => { setResult(null); setFormat(e.target.value as ExportFormat); }}
              aria-label="Format"
            >
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>{f.label}</option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <span className="form-row-label">Files</span>
            <select
              className="form-select"
              value={layout}
              onChange={(e) => { setResult(null); setLayout(e.target.value as ExportLayout); }}
              aria-label="Files"
            >
              {LAYOUTS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </div>
          <div className="form-row">
            <span className="form-row-label">
              Include Photos and Videos
              <small>{includeMedia ? 'Copied into a media folder beside the text' : 'Each becomes a short placeholder in the text'}</small>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={includeMedia}
              aria-label="Include photos and videos"
              className={`switch ${includeMedia ? 'is-on' : ''}`}
              onClick={() => { setResult(null); setIncludeMedia((v) => !v); }}
            />
          </div>
        </div>
        <p className="form-footnote">{formatHint}</p>
      </section>

      <section className="form-section">
        <div className="export-select-head">
          <h3 className="form-section-title">Entries</h3>
          <div className="export-select-actions">
            <button
              type="button"
              className="btn btn-plain"
              onClick={() => { setResult(null); setSelected(new Set(visible.map((e) => e.id))); }}
              disabled={selected.size === visible.length}
            >
              Select All
            </button>
            <button
              type="button"
              className="btn btn-plain"
              onClick={() => { setResult(null); setSelected(new Set()); }}
              disabled={selected.size === 0}
            >
              Deselect All
            </button>
          </div>
        </div>

        {visible.length === 0 && <div className="export-empty">No entries to export yet.</div>}

        {[...grouped.entries()].map(([month, monthEntries]) => (
          <div key={month} className="export-month">
            <div className="export-month-label">{month}</div>
            <div className="form-group">
              {monthEntries.map((entry) => {
                const on = selected.has(entry.id);
                const label = entry.title || digestEntry(entry).text.split('\n')[0] || 'Untitled';
                return (
                  <button
                    key={entry.id}
                    type="button"
                    className={`form-row export-entry ${on ? 'is-selected' : ''}`}
                    onClick={() => toggle(entry.id)}
                    role="checkbox"
                    aria-checked={on}
                  >
                    <span className="export-check" aria-hidden="true">
                      {on && <Check size={13} strokeWidth={3} />}
                    </span>
                    <span className="export-entry-title">{label}</span>
                    <span className="export-entry-date">{shortDate(entry.journal_date)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>
    </Sheet>
  );
}
