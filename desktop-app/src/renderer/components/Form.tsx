import type { ComponentProps, ReactNode } from 'react';

/** The grouped-list form pieces used by Settings and the export sheet. */

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="form-section">
      <h3 className="form-section-title">{title}</h3>
      {children}
    </section>
  );
}

/** A row with a label on the left and a control or value on the right. */
export function Row({ label, detail, children }: { label: ReactNode; detail?: string; children: ReactNode }) {
  return (
    <div className="form-row">
      <span className="form-row-label">
        {label}
        {detail && <small>{detail}</small>}
      </span>
      {children}
    </div>
  );
}

/** A row that is a text box. */
export function Field({ label, ...input }: { label: string } & ComponentProps<'input'>) {
  return (
    <label className="form-row">
      <span className="form-row-label">{label}</span>
      <input className="form-row-input" {...input} />
    </label>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`switch ${on ? 'is-on' : ''}`}
      onClick={() => onChange(!on)}
    />
  );
}
