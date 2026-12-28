import React, { useEffect, useRef } from 'react';
import { AppIconTile, Xmark } from './Icons';
import { useReturnFocus } from '../hooks/useReturnFocus';
import '../styles/sheet.css';

interface SheetProps {
  title: string;
  onClose: () => void;
  width?: number;
  className?: string;
  /** Pinned under the scrolling body — primary actions live here. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/** A centred modal sheet, like an iPad form sheet or a macOS settings pane. */
export function Sheet({ title, onClose, width = 560, className = '', footer, children }: SheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useReturnFocus();

  useEffect(() => {
    // Keys are for the sheet now, not for the entry behind it.
    if (!sheetRef.current?.contains(document.activeElement)) sheetRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented) {
        e.preventDefault();
        closeRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div
      className="sheet-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={sheetRef} tabIndex={-1} className={`sheet ${className}`} style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
        <header className="sheet-header">
          <button type="button" className="glass-btn sheet-close" onClick={onClose} aria-label="Close" title="Close">
            <Xmark size={17} strokeWidth={2.2} />
          </button>
          <h2 className="sheet-title">{title}</h2>
          <span className="sheet-header-spacer" />
        </header>
        <div className="sheet-body">{children}</div>
        {footer && <footer className="sheet-footer">{footer}</footer>}
      </div>
    </div>
  );
}

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  /** Left out when there's nothing to decide: then there's only the one button. */
  onConfirm?: () => void;
  onCancel: () => void;
}

/** A small alert in Apple's style: app icon, bold title, message, one or two buttons. */
export function ConfirmDialog({ title, message, confirmLabel, cancelLabel = 'Cancel', destructive = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const cancelCb = useRef(onCancel);
  cancelCb.current = onCancel;
  useReturnFocus();

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelCb.current();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <div className="alert-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="alert" role="alertdialog" aria-modal="true" aria-label={title}>
        <AppIconTile size={52} className="alert-icon" />
        <h3 className="alert-title">{title}</h3>
        <p className="alert-message">{message}</p>
        <div className="alert-actions">
          <button ref={cancelRef} type="button" className="btn btn-secondary" onClick={onCancel}>
            {cancelLabel}
          </button>
          {onConfirm && (
            <button type="button" className={`btn ${destructive ? 'btn-destructive' : 'btn-primary'}`} onClick={onConfirm}>
              {confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
