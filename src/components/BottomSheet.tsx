/**
 * The phone's one kind of panel: opaque, along the bottom edge, with a title
 * and a way out. It opens at no more than half the height and follows the
 * finger on its header: up to most of the screen, down and away.
 *
 * A phone on its side has no height for that; there the same panel stands at
 * the end edge, from top to bottom.
 */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { flushSync } from 'react-dom';
import { X } from 'lucide-react';
import { usePhoneLandscape } from '../hooks/use-media-query';
import { useT } from '../i18n';
import { noFling } from '../lib/no-fling';
import { cn } from '../lib/utils';

type Detent = 'half' | 'tall';

const HALF = 'calc(50% + var(--ole-safe-bottom, 0px))';
/** Clear of the bar a host keeps along the top. */
const TALL = 'calc(100% - max(68px, 16px + var(--ole-top-inset, 0px)) - var(--ole-safe-top, 0px))';
/** Px per ms: let go faster than this, the sheet goes on the way it went. */
const FLICK = 0.5;
/** A press that moves less is a tap. */
const TAP_PX = 6;
const SETTLE_MS = 200;

interface HeaderDrag {
  id: number;
  y: number;
  /** The sheet when it was taken hold of. */
  height: number;
  max: number;
  lastY: number;
  lastT: number;
  speed: number;
  moved: boolean;
}

export function BottomSheet({
  title,
  count,
  leading,
  actions,
  className,
  occludes = true,
  keyboard,
  onDismiss,
  onClose,
  children,
  sheetRef,
}: {
  title: string;
  /** "3 selected". */
  count?: string | null;
  /** Before the title (a way back). */
  leading?: ReactNode;
  /** Before the close button. */
  actions?: ReactNode;
  className?: string;
  occludes?: boolean;
  /** Px the on-screen keyboard covers at the bottom, and what it leaves. */
  keyboard?: { bottom: number; visible: number };
  /** Pulled down, or its handle tapped. */
  onDismiss: () => void;
  onClose: () => void;
  children: ReactNode;
  sheetRef?: Ref<HTMLElement>;
}) {
  const t = useT();
  const side = usePhoneLandscape();
  const ref = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [detent, setDetent] = useState<Detent>('half');
  const drag = useRef<HeaderDrag | null>(null);
  const kb = keyboard?.bottom ?? 0;
  const headRef = useRef<HTMLDivElement>(null);
  useEffect(() => (side || !headRef.current ? undefined : noFling(headRef.current)), [side]);

  useLayoutEffect(() => {
    if (typeof sheetRef === 'function') sheetRef(ref.current);
    else if (sheetRef) sheetRef.current = ref.current;
  }, [sheetRef]);

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (side || !el || (e.target as Element).closest('button')) return;
    const body = bodyRef.current;
    const height = el.offsetHeight;
    const parent = el.offsetParent?.clientHeight ?? window.innerHeight;
    // No taller than what is in it.
    const all = body ? height - body.offsetHeight + body.scrollHeight : height;
    drag.current = {
      id: e.pointerId,
      y: e.clientY,
      height,
      max: Math.max(height, Math.min(all, parent - 76)),
      lastY: e.clientY,
      lastT: e.timeStamp,
      speed: 0,
      moved: false,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el || d.id !== e.pointerId) return;
    if (!d.moved && Math.abs(e.clientY - d.y) < TAP_PX) return;
    d.moved = true;
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.speed = 0.6 * ((e.clientY - d.lastY) / dt) + 0.4 * d.speed;
    [d.lastY, d.lastT] = [e.clientY, e.timeStamp];
    const height = Math.min(d.max, d.height + d.y - e.clientY);
    // Below its own height it slides out rather than being squeezed.
    const down = Math.max(0, d.height - height);
    el.style.maxHeight = 'none';
    el.style.height = `${Math.max(height, d.height)}px`;
    el.style.transform = down ? `translateY(${down}px)` : '';
  };
  const letGo = (e: React.PointerEvent, cancelled: boolean) => {
    const d = drag.current;
    const el = ref.current;
    drag.current = null;
    if (!d || !el || d.id !== e.pointerId) return;
    if (!d.moved) {
      if (!cancelled) onDismiss();
      return;
    }
    // Held still before letting go: no flick.
    const speed = e.timeStamp - d.lastT > 80 ? 0 : d.speed;
    const height = d.height + d.y - d.lastY;
    if (!cancelled && detent === 'half' && (speed > FLICK || height < d.height * 0.6)) return onDismiss();
    let next: Detent = detent;
    if (cancelled) next = detent;
    else if (Math.abs(speed) > FLICK) next = speed < 0 ? 'tall' : 'half';
    else if (Math.abs(height - d.height) > 40) next = height > d.height ? 'tall' : 'half';
    if (!cancelled && detent === 'tall' && height < d.height * 0.4) return onDismiss();
    // From where the finger left it to where it stays.
    const from = { height: `${el.offsetHeight}px`, transform: el.style.transform || 'none' };
    flushSync(() => setDetent(next));
    el.style.maxHeight = detentHeight(next, keyboard);
    el.style.height = '';
    el.style.transform = '';
    el.animate?.([{ ...from, maxHeight: 'none' }, { height: `${el.offsetHeight}px`, maxHeight: 'none', transform: 'none' }], {
      duration: SETTLE_MS,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    });
  };

  return (
    <aside
      ref={ref}
      aria-label={title}
      {...(occludes ? (side ? { 'data-ole-occludes': '' } : { 'data-ole-bottom-chrome': 'sheet' }) : {})}
      className={cn(
        'ole-glass ole-bottom-sheet absolute flex flex-col overflow-hidden border border-border',
        side
          ? 'w-60 rounded-2xl shadow-sm'
          : 'inset-x-0 mx-auto max-w-[36rem] rounded-t-2xl border-b-0 shadow-[0_-4px_16px_rgb(0_0_0/0.08)]',
        className,
      )}
      style={
        side
          ? {
              top: 'calc(0.75rem + var(--ole-top-inset, 0px) + var(--ole-safe-top, 0px))',
              bottom: kb > 0 ? kb : 'calc(0.5rem + var(--ole-bottom-inset, 0px) + var(--ole-safe-bottom, 0px))',
              insetInlineEnd: 'calc(0.75rem + var(--ole-edge-end))',
            }
          : {
              bottom: kb,
              maxHeight: detentHeight(detent, keyboard),
              paddingBottom: kb > 0 ? undefined : 'var(--ole-safe-bottom, 0px)',
              paddingLeft: 'var(--ole-safe-left, 0px)',
              paddingRight: 'var(--ole-safe-right, 0px)',
            }
      }
    >
      <div
        ref={headRef}
        className={cn('shrink-0 border-b border-border/40', !side && 'touch-none')}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={(e) => letGo(e, false)}
        onPointerCancel={(e) => letGo(e, true)}
      >
        {!side && (
          <div aria-hidden className="ole-sheet-grip flex h-4 items-end justify-center">
            <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
          </div>
        )}
        <div className={cn('flex items-center gap-1 pe-1', leading ? 'ps-1' : side ? 'ps-3' : 'ps-4')}>
          {leading}
          <span className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {title}
          </span>
          {count != null && (
            <span className="shrink-0 rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
              {count}
            </span>
          )}
          {actions}
          <SheetButton label={t('common.close')} onClick={onClose}>
            <X className="size-5" />
          </SheetButton>
        </div>
      </div>
      <div ref={bodyRef} className="ole-bottom-sheet-body flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        {children}
      </div>
    </aside>
  );
}

/** Half the editor; with the keyboard up, half of what is still visible, so
 *  that the drawing shows above it, but never less than the title row and a
 *  field of three lines. */
function detentHeight(detent: Detent, kb?: { bottom: number; visible: number }): string {
  if (kb && kb.bottom > 0) return `${Math.round(Math.max(160, kb.visible / 2, Math.min(210, kb.visible * 0.6)))}px`;
  return detent === 'tall' ? TALL : HALF;
}

export function SheetButton({
  label,
  onClick,
  disabled,
  children,
  ...rest
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: ReactNode;
  'aria-expanded'?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      {...rest}
      className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
    >
      {children}
    </button>
  );
}
