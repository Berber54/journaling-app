import { useEffect, useMemo, useState } from 'react';
import { pickPrompts } from '../lib/prompts';
import { Popover, type AnchorRect } from './Popover';
import { ChevronLeft, ChevronRight, Shuffle } from './Icons';
import { THIS_DEVICE } from '../lib/platform';

interface PromptsPopoverProps {
  anchor: AnchorRect;
  hasPhotos: boolean;
  hasPlace: boolean;
  onPick: (prompt: string) => void;
  onClose: () => void;
  ignore?: Element | null;
}

/**
 * Journal's writing prompts: one suggestion at a time in a bubble, page dots
 * underneath. Choosing one writes it into the entry in the accent colour, and
 * you carry on underneath it.
 */
export default function PromptsPopover({ anchor, hasPhotos, hasPlace, onPick, onClose, ignore }: PromptsPopoverProps) {
  const [round, setRound] = useState(0);
  const [index, setIndex] = useState(0);
  const prompts = useMemo(() => pickPrompts({ hasPhotos, hasPlace, round }, 5), [hasPhotos, hasPlace, round]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return; // typing Chinese, say, these keys choose a character
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIndex((i) => Math.min(prompts.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && !(e.target as Element).closest('.prompts-popover')) { // its own buttons take Enter themselves
        e.preventDefault();
        onPick(prompts[index]);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [prompts, index, onPick]);

  return (
    <Popover anchor={anchor} placement="bottom-end" onClose={onClose} ignore={ignore} className="prompts-popover" ariaLabel="Writing prompts">
      <div className="prompts-stage">
        <button
          type="button"
          className="prompts-nav"
          onClick={() => setIndex((i) => Math.max(0, i - 1))}
          disabled={index === 0}
          aria-label="Previous prompt"
        >
          <ChevronLeft size={16} strokeWidth={2.4} />
        </button>
        <button type="button" className="prompt-bubble" onClick={() => onPick(prompts[index])} title="Add this prompt to the entry">
          {prompts[index]}
        </button>
        <button
          type="button"
          className="prompts-nav"
          onClick={() => setIndex((i) => Math.min(prompts.length - 1, i + 1))}
          disabled={index === prompts.length - 1}
          aria-label="Next prompt"
        >
          <ChevronRight size={16} strokeWidth={2.4} />
        </button>
      </div>
      <div className="prompts-dots" aria-hidden="true">
        {prompts.map((_, i) => (
          <span key={i} className={i === index ? 'is-current' : ''} />
        ))}
      </div>
      <div className="prompts-footer">
        <span>Prompts are chosen on {THIS_DEVICE} — nothing you write is read to make them.</span>
        <button
          type="button"
          className="glass-btn prompts-shuffle"
          onClick={() => {
            setRound((r) => r + 1);
            setIndex(0);
          }}
          aria-label="Show other prompts"
          title="Show other prompts"
        >
          <Shuffle size={16} />
        </button>
      </div>
    </Popover>
  );
}
