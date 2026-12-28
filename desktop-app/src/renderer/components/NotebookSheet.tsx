import { useEffect, useRef, useState } from 'react';
import type { Notebook, NotebookInput } from '../../shared/types';
import { NOTEBOOK_COLORS, notebookColor } from '../lib/notebooks';
import { JOURNAL_ICON_KEYS, JournalGlyph } from './JournalIcons';
import { Check, Xmark } from './Icons';
import { useReturnFocus } from '../hooks/useReturnFocus';
import '../styles/journals.css';

interface NotebookSheetProps {
  /** The journal being edited, or null for a new one. */
  notebook: Notebook | null;
  onSave: (input: NotebookInput) => void;
  onClose: () => void;
}

/** Journal's "New Journal" sheet: icon preview, name, colour and icon pickers. */
export default function NotebookSheet({ notebook, onSave, onClose }: NotebookSheetProps) {
  const [name, setName] = useState(notebook?.name ?? '');
  const [color, setColor] = useState(notebook?.color ?? 'periwinkle');
  const [icon, setIcon] = useState(notebook?.icon ?? 'book');
  const nameRef = useRef<HTMLInputElement | null>(null);
  const trimmed = name.trim();

  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useReturnFocus();

  // Once, on opening — not on every render, or typing would keep re-selecting.
  useEffect(() => {
    nameRef.current?.focus();
    nameRef.current?.select();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  const submit = () => {
    if (!trimmed) {
      nameRef.current?.focus();
      return;
    }
    onSave({ name: trimmed, color, icon });
  };

  const tint = notebookColor(color);

  return (
    <div className="sheet-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet journal-sheet" role="dialog" aria-modal="true" aria-label={notebook ? 'Edit Journal' : 'New Journal'}>
        <header className="journal-sheet-header">
          <button type="button" className="glass-btn" onClick={onClose} aria-label="Cancel" title="Cancel">
            <Xmark size={17} strokeWidth={2.2} />
          </button>
          <h2 className="sheet-title">{notebook ? 'Edit Journal' : 'New Journal'}</h2>
          <button
            type="button"
            className="accent-round-btn"
            onClick={submit}
            disabled={!trimmed}
            aria-label={notebook ? 'Save' : 'Create journal'}
            title={notebook ? 'Save' : 'Create'}
          >
            <Check size={19} strokeWidth={2.6} />
          </button>
        </header>

        <div className="journal-sheet-body">
          <div className="journal-preview" style={{ color: tint, background: `color-mix(in srgb, ${tint} 16%, transparent)` }}>
            <JournalGlyph icon={icon} size={56} />
          </div>

          <input
            ref={nameRef}
            className="journal-name-input"
            value={name}
            maxLength={80}
            placeholder="Journal Name"
            aria-label="Journal name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />

          <div className="journal-swatches" role="radiogroup" aria-label="Colour">
            {NOTEBOOK_COLORS.map((c) => (
              <button
                key={c.key}
                type="button"
                role="radio"
                aria-checked={color === c.key}
                aria-label={c.label}
                title={c.label}
                className={`journal-swatch ${color === c.key ? 'is-selected' : ''}`}
                style={{ background: c.color, color: c.color }}
                onClick={() => setColor(c.key)}
              />
            ))}
          </div>

          <div className="journal-icons" role="radiogroup" aria-label="Icon">
            {JOURNAL_ICON_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={icon === key}
                aria-label={key}
                title={key}
                className={`journal-icon-choice ${icon === key ? 'is-selected' : ''}`}
                style={icon === key ? { color: tint, borderColor: tint } : undefined}
                onClick={() => setIcon(key)}
              >
                <JournalGlyph icon={key} size={20} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
