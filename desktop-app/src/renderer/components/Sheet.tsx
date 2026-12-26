import React, { useEffect, useRef } from 'react';
import { AppIconTile, Xmark } from './Icons';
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
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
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
      <div className={`sheet ${className}`} style={{ width }} role="dialog" aria-modal="true" aria-label={title}>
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
  confirmLabel: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** A small alert in Apple's style: app icon, bold title, message, two buttons. */
export function ConfirmDialog({ title, message, confirmLabel, destructive = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const cancelCb = useRef(onCancel);
  cancelCb.current = onCancel;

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
            Cancel
          </button>
          <button type="button" className={`btn ${destructive ? 'btn-destructive' : 'btn-primary'}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
