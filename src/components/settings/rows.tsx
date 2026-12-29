/** The rows of the settings card: a name, and what it is set to at the end of
 *  the line, or below it where the two do not fit. */

import type { ReactNode } from 'react';

export function Part({ id, title, children }: { id?: string; title?: string; children: ReactNode }) {
  return (
    <section data-part={id} aria-label={title}>
      {title && <h3 dir="auto">{title}</h3>}
      {children}
    </section>
  );
}

export function Choice<T extends string | number | boolean>({
  label,
  hint,
  value,
  options,
  onChange,
  children,
}: {
  label: string;
  hint?: string;
  value: T | null;
  options: { value: T; label: string }[];
  /** Also for what is chosen already. */
  onChange: (v: T) => void;
  /** After the choices, in the same line. */
  children?: ReactNode;
}) {
  return (
    <div className="ln" title={hint}>
      <span>{label}</span>
      <div role="group" aria-label={label}>
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
        {children}
      </div>
    </div>
  );
}

export function Switch({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} title={hint} onClick={() => onChange(!on)} className="ln">
      <span>{label}</span>
      <span aria-hidden className="ole-tg" />
    </button>
  );
}

export function Link({ onClick, off, danger, children }: { onClick: (e: React.MouseEvent<HTMLElement>) => void; off?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button type="button" className={danger ? 'lk red' : 'lk'} disabled={off} onClick={onClick}>
      {children}
    </button>
  );
}
