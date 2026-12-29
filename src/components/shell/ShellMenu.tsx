/**
 * The menu of a bar: opens away from the bar it hangs off (up from the
 * toolbar, down from the bars at the top), in line with its button, and never
 * leaves the window. While open it carries `ole-upward-popover`, so a host can
 * move its own floating chrome out of the way (`body:has(.ole-upward-popover)`).
 */

import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { cn } from '../../lib/utils';
import { Ti } from './icons';

const PAD = 8;
/** From the bar to its menu. */
const GAP_UP = 10;
const GAP_DOWN = 11;
/** What the arrow keys go through. */
const ROWS = 'button:not(:disabled)';

export function ShellMenu({
  anchor,
  onClose,
  className,
  label,
  role = 'menu',
  beside = false,
  children,
}: {
  /** The button it belongs to. */
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  className?: string;
  label?: string;
  /** Fields to fill in rather than rows to pick from. */
  role?: 'menu' | 'dialog';
  /** At the side of the column its button is in, not over or under it. */
  beside?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      const btn = anchor.current;
      if (!el || !btn) return;
      el.style.maxHeight = '';
      const b = btn.getBoundingClientRect();
      const bar = (btn.closest('.ole-tbar') ?? btn).getBoundingClientRect();
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const rtl = getComputedStyle(el).direction === 'rtl';
      if (beside) {
        const c = (btn.closest('.ole-sheets') ?? btn).getBoundingClientRect();
        const most = window.innerHeight - 2 * PAD;
        el.style.maxHeight = `${most}px`;
        el.style.left = `${Math.round(Math.max(PAD, Math.min(window.innerWidth - w - PAD, rtl ? c.right + PAD : c.left - PAD - w)))}px`;
        el.style.top = `${Math.round(Math.max(PAD, Math.min(b.top, window.innerHeight - PAD - Math.min(h, most))))}px`;
        el.style.visibility = '';
        return;
      }
      const left = rtl ? b.right + 5 - w : b.left - 5;
      el.style.left = `${Math.round(Math.max(PAD, Math.min(window.innerWidth - w - PAD, left)))}px`;
      if (b.top > window.innerHeight / 2) {
        const room = bar.top - GAP_UP - PAD;
        el.style.maxHeight = `${room}px`;
        el.style.top = `${Math.round(bar.top - GAP_UP - Math.min(h, room))}px`;
      } else {
        el.style.maxHeight = `${window.innerHeight - b.bottom - GAP_DOWN - PAD}px`;
        el.style.top = `${Math.round(b.bottom + GAP_DOWN)}px`;
      }
      el.style.visibility = '';
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  });

  // Opened by keyboard: its first row has the focus, the arrows go from row to
  // row, and closing gives it back to the button.
  useEffect(() => {
    const btn = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (role !== 'menu' || !btn || !anchor.current?.contains(btn) || !btn.matches(':focus-visible')) return;
    el?.querySelector<HTMLElement>(ROWS)?.focus();
    return () => {
      if (!document.activeElement || document.activeElement === document.body || el?.contains(document.activeElement)) btn.focus();
    };
  }, [anchor, role]);

  useEffect(() => {
    const onDown = (e: Event) => {
      const at = e.target as Node;
      if (!ref.current?.contains(at) && !anchor.current?.contains(at)) close.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && role === 'menu' && ref.current?.contains(document.activeElement)) {
        const rows = [...ref.current.querySelectorAll<HTMLElement>(ROWS)];
        const at = rows.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : -1);
        rows[(at + rows.length) % rows.length]?.focus();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key !== 'Escape') return;
      // This Esc closes the menu; the tool and the selection stay.
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, role]);

  return (
    <div
      ref={ref}
      role={role}
      aria-label={label}
      className={cn('ole-glass ole-f ole-menu ole-upward-popover', className)}
      style={{ visibility: 'hidden' }}
    >
      {children}
    </div>
  );
}

export function MenuItem({
  icon,
  keys,
  small,
  on,
  disabled,
  title,
  red,
  onClick,
  children,
}: {
  icon?: string;
  /** Its shortcut, on a grey key. */
  keys?: string;
  /** Said quietly at the end of the row. */
  small?: ReactNode;
  /** The current choice. */
  on?: boolean;
  disabled?: boolean;
  title?: string;
  /** It takes something away. */
  red?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-current={on ? 'true' : undefined}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn('it', on && 'on', red && 'red')}
    >
      {icon && <Ti name={icon} />}
      <span className="tx">{children}</span>
      {small != null && <small>{small}</small>}
      {keys && (
        <kbd dir="ltr" className="pointer-coarse:hidden">
          {keys}
        </kbd>
      )}
    </button>
  );
}

/** A choice of a few, side by side. */
export function MenuSeg<T extends string | number | boolean>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T | null;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="st" title={hint}>
      <span>{label}</span>
      <div role="group" aria-label={label} className="sg">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={value === o.value}
            onClick={() => value !== o.value && onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function MenuSwitch({
  on,
  keys,
  title,
  onChange,
  children,
}: {
  on: boolean;
  keys?: string;
  title?: string;
  onChange: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      title={title}
      onClick={() => onChange(!on)}
      className="it"
    >
      <span className="tx">{children}</span>
      {keys && (
        <kbd dir="ltr" className="pointer-coarse:hidden">
          {keys}
        </kbd>
      )}
      <span aria-hidden className="ole-tg" />
    </button>
  );
}
