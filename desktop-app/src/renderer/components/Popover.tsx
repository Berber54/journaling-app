import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Check } from './Icons';
import { useReturnFocus } from '../hooks/useReturnFocus';
import '../styles/menu.css';

export interface AnchorRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function rectOf(el: Element): AnchorRect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

export function pointRect(x: number, y: number): AnchorRect {
  return { left: x, top: y, right: x, bottom: y };
}

type Placement = 'bottom-start' | 'bottom-end' | 'bottom-center';

interface PopoverProps {
  anchor: AnchorRect;
  placement?: Placement;
  onClose: () => void;
  /** The control that opened it: a press there toggles rather than reopens. */
  ignore?: Element | null;
  className?: string;
  role?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}

/**
 * A floating panel anchored to a rect, kept inside the window, dismissed by a
 * press outside it, Escape, the journal locking, or the window losing focus.
 */
export function Popover({ anchor, placement = 'bottom-start', onClose, ignore, className = '', role, ariaLabel, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  useReturnFocus();
  const [pos, setPos] = useState<{ left: number; top: number; above: boolean } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const place = () => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const margin = 8;
      const gap = 6;
      let left =
        placement === 'bottom-end'
          ? anchor.right - w
          : placement === 'bottom-center'
            ? (anchor.left + anchor.right) / 2 - w / 2
            : anchor.left;
      let top = anchor.bottom + gap;
      let above = false;
      if (top + h > window.innerHeight - margin && anchor.top - gap - h >= margin) {
        top = anchor.top - gap - h;
        above = true;
      }
      left = Math.min(Math.max(margin, left), window.innerWidth - w - margin);
      top = Math.min(Math.max(margin, top), window.innerHeight - h - margin);
      setPos({ left, top, above });
    };
    place();
    // And again when it grows or shrinks, as the list of towns does while one is typed.
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [anchor, placement]);

  // What's marked data-autofocus takes the focus once the panel is showing;
  // an invisible element can't, so this waits for the placement.
  const placed = pos !== null;
  useEffect(() => {
    if (placed) ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true });
  }, [placed]);

  // Keep the newest onClose without re-binding the listeners every render.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (ignore && ignore.contains(target)) {
        // The opener toggles; swallow its click so it doesn't reopen us. (Only
        // this one: a press that never becomes a click mustn't cost the next.)
        e.stopPropagation();
        const swallow = (ev: MouseEvent) => { ev.stopPropagation(); ev.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        window.addEventListener('pointerdown', () => window.removeEventListener('click', swallow, true), { capture: true, once: true });
      }
      closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) { // typing Chinese, say, it drops a half-typed character
        e.stopPropagation();
        e.preventDefault();
        closeRef.current();
      }
    };
    // At once, so that the lock screen finds the focus where it was before.
    const onBlur = () => flushSync(() => closeRef.current());
    const stopListeningForLock = window.electronAPI.onLockTriggered(onBlur);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onBlur);
    return () => {
      stopListeningForLock();
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onBlur);
    };
  }, [ignore]);

  return (
    <div
      ref={ref}
      className={`popover ${pos?.above ? 'is-above' : ''} ${className}`}
      role={role}
      aria-label={ariaLabel}
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        // Hidden only while being measured; afterwards it inherits, so a
        // hidden (locked) app shell hides any popover inside it too.
        visibility: pos ? undefined : 'hidden',
      }}
    >
      {children}
    </div>
  );
}

interface MenuItem {
  kind?: undefined;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
  checked?: boolean;
  shortcut?: string;
}
export type MenuEntry = MenuItem | { kind: 'separator' } | { kind: 'header'; label: string };

interface MenuProps {
  anchor: AnchorRect;
  placement?: Placement;
  items: MenuEntry[];
  onClose: () => void;
  ignore?: Element | null;
  ariaLabel?: string;
}

/** An iPad-style menu: label on the left, symbol on the right, ✓ in the margin. */
export function Menu({ anchor, placement, items, onClose, ignore, ariaLabel }: MenuProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const hasChecks = items.some((it) => !it.kind && it.checked !== undefined);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('.menu-item:not(:disabled)') ?? []);
    // -1 while none is chosen. Then ↓ goes to the first, and ↑ to the last (which is at(-1)).
    const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % buttons.length : Math.max(i, 0) - 1;
    buttons.at(next)?.focus();
  };

  return (
    <Popover anchor={anchor} placement={placement} onClose={onClose} ignore={ignore} className="menu" role="menu" ariaLabel={ariaLabel}>
      <div ref={listRef} tabIndex={-1} data-autofocus onKeyDown={onKeyDown}>
        {items.map((item, i) => {
          if (item.kind === 'separator') return <div key={i} className="menu-separator" role="separator" />;
          if (item.kind === 'header') return <div key={i} className="menu-header">{item.label}</div>;
          return (
            <button
              key={i}
              type="button"
              role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={item.checked}
              className={`menu-item ${item.destructive ? 'is-destructive' : ''} ${hasChecks ? 'has-check' : ''}`}
              disabled={item.disabled}
              onClick={() => {
                flushSync(onClose); // at once, so that a sheet it opens finds the focus where it was before
                item.onSelect();
              }}
            >
              {hasChecks && <span className="menu-check">{item.checked ? <Check size={15} strokeWidth={2.3} /> : null}</span>}
              <span className="menu-label">{item.label}</span>
              {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
              {item.icon && <span className="menu-icon">{item.icon}</span>}
            </button>
          );
        })}
      </div>
    </Popover>
  );
}
