import React from 'react';
import { Popover, type AnchorRect } from './Popover';
import { ListBullet, ListNumber, Plus } from './Icons';
import { DEFAULT_COLOR } from '../lib/docImages';
import { keys } from '../lib/platform';

export interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  unorderedList: boolean;
  orderedList: boolean;
}

export const NO_FORMATS: ActiveFormats = {
  bold: false,
  italic: false,
  underline: false,
  strikeThrough: false,
  unorderedList: false,
  orderedList: false,
};

/** Text colours offered in the format popover, after "default". */
const TEXT_COLORS: { value: string; label: string }[] = [
  { value: '#7a6ff0', label: 'Purple' },
  { value: '#3478f6', label: 'Blue' },
  { value: '#30b158', label: 'Green' },
  { value: '#f2a33a', label: 'Orange' },
  { value: '#ec5b5b', label: 'Red' },
  { value: '#e35fa6', label: 'Pink' },
  { value: '#8e8e93', label: 'Gray' },
];

interface FormatPopoverProps {
  anchor: AnchorRect;
  active: ActiveFormats;
  onCommand: (command: string, value?: string) => void;
  /**
   * Opens the system colour dialog. Its input lives in the editor, not here:
   * the dialog takes focus from the window, which closes this popover.
   */
  onPickCustomColor: () => void;
  onClose: () => void;
  ignore?: Element | null;
}

const keepSelection = (e: React.MouseEvent) => e.preventDefault();

/** "Aa" — Journal's text formatting panel. */
export default function FormatPopover({
  anchor,
  active,
  onCommand,
  onPickCustomColor,
  onClose,
  ignore,
}: FormatPopoverProps) {
  const styleButton = (command: keyof ActiveFormats, label: string, glyph: React.ReactNode, shortcut?: string) => (
    <button
      type="button"
      className={`fmt-style ${active[command] ? 'is-active' : ''}`}
      onMouseDown={keepSelection}
      onClick={() => onCommand(command)}
      aria-label={label}
      aria-pressed={active[command]}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      {glyph}
    </button>
  );

  return (
    <Popover anchor={anchor} placement="bottom-end" onClose={onClose} ignore={ignore} className="format-popover" ariaLabel="Format">
      <div className="fmt-title">Format</div>

      <div className="fmt-row fmt-styles">
        {styleButton('bold', 'Bold', <span style={{ fontWeight: 750 }}>B</span>, keys('B'))}
        {styleButton('italic', 'Italic', <span style={{ fontStyle: 'italic', fontFamily: 'Georgia, serif' }}>I</span>, keys('I'))}
        {styleButton('underline', 'Underline', <span style={{ textDecoration: 'underline', textUnderlineOffset: 3 }}>U</span>, keys('U'))}
        {styleButton('strikeThrough', 'Strikethrough', <span style={{ textDecoration: 'line-through' }}>S</span>)}
      </div>

      <div className="fmt-row fmt-lists">
        <button
          type="button"
          className={`fmt-list ${active.unorderedList ? 'is-active' : ''}`}
          onMouseDown={keepSelection}
          onClick={() => onCommand('insertUnorderedList')}
          aria-pressed={active.unorderedList}
        >
          <ListBullet size={19} />
          <span>Bulleted List</span>
        </button>
        <button
          type="button"
          className={`fmt-list ${active.orderedList ? 'is-active' : ''}`}
          onMouseDown={keepSelection}
          onClick={() => onCommand('insertOrderedList')}
          aria-pressed={active.orderedList}
        >
          <ListNumber size={19} />
          <span>Numbered List</span>
        </button>
      </div>

      <div className="fmt-row fmt-colors" role="group" aria-label="Text colour">
        <button
          type="button"
          className="fmt-swatch fmt-swatch-default"
          onMouseDown={keepSelection}
          onClick={() => onCommand('foreColor', DEFAULT_COLOR)}
          aria-label="Default colour"
          title="Default colour"
        />
        {TEXT_COLORS.map((c) => (
          <button
            key={c.value}
            type="button"
            className="fmt-swatch"
            style={{ background: c.value }}
            onMouseDown={keepSelection}
            onClick={() => onCommand('foreColor', c.value)}
            aria-label={c.label}
            title={c.label}
          />
        ))}
        <button
          type="button"
          className="fmt-swatch fmt-swatch-custom"
          onMouseDown={keepSelection}
          onClick={onPickCustomColor}
          aria-label="Custom colour"
          title="Custom colour"
        >
          <Plus size={14} strokeWidth={2.4} />
        </button>
      </div>
    </Popover>
  );
}
