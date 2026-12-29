/**
 * The window beside the drawing (`useSideWindow`): bottom end, over the
 * toolbar. The card of what is selected stands above it; where that reaches
 * down to it the window goes beside the card. On a phone it fills the screen.
 */

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { useT } from '../i18n';
import { useSideWindow, type SideView } from '../store/side-window';
import { Sm } from './shell/icons';

interface Size {
  w: number;
  h: number;
}

const STORAGE_KEY = 'ole-side-window';
const DEFAULT: Size = { w: 700, h: 350 };
const MIN: Size = { w: 300, h: 180 };
/** One press of an arrow key on the corner. */
const STEP = 20;
/** The card, until it is measured. */
const CARD_W = 236;
/** The checks panel, likewise. */
const CHECKS_W = 332 + 8;

function sizes(): Record<string, Size> {
  try {
    const all = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as unknown;
    return typeof all === 'object' && all !== null ? (all as Record<string, Size>) : {};
  } catch {
    return {};
  }
}

function sizeOf(id: string): Size {
  const s = sizes()[id];
  return s && s.w >= MIN.w && s.h >= MIN.h ? { w: s.w, h: s.h } : DEFAULT;
}

function remember(id: string, size: Size): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...sizes(), [id]: size }));
  } catch {
    // no storage: until it is closed
  }
}

export function SideWindow() {
  const view = useSideWindow((s) => s.view);
  const phone = usePhoneShell();
  // The editor goes, and its window with it.
  useEffect(() => () => useSideWindow.getState().close(), []);
  if (!view) return null;
  return phone ? <Full view={view} /> : <Floating key={view.id} view={view} />;
}

/** Esc closes it while the keyboard is in it, and goes no further. */
function escCloses(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || e.nativeEvent.isComposing) return;
  e.stopPropagation();
  useSideWindow.getState().close();
}

function Full({ view }: { view: SideView }) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <aside ref={ref} tabIndex={-1} aria-label={view.title} className="ole-f ole-side full" onKeyDown={escCloses}>
      <header>
        <button type="button" className="x back" aria-label={t('side.back')} onClick={() => useSideWindow.getState().close()}>
          <Sm name="left" />
        </button>
        <h2 dir="auto">{view.title}</h2>
        {view.hint && <small>{view.hint}</small>}
        {view.actions}
      </header>
      <div className="ole-side-body">{view.content}</div>
    </aside>
  );
}

type Grip = 'top' | 'side' | 'corner';

function Floating({ view }: { view: SideView }) {
  const t = useT();
  const room = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLElement>(null);
  const [size, setSize] = useState(() => sizeOf(view.id));
  const [area, setArea] = useState<Size | null>(null);
  const card = usePanels((s) => s.cardHeight);
  const cardWidth = usePanels((s) => s.cardWidth) || CARD_W;
  const checks = usePanels((s) => s.healthHeight > 0);

  useLayoutEffect(() => {
    const el = room.current;
    if (!el) return;
    // Without its padding: what the window may fill.
    const measure = () => setArea((a) => (a?.w === el.offsetWidth && a.h === el.offsetHeight ? a : { w: el.offsetWidth, h: el.offsetHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const taken = checks ? CHECKS_W : card > 0 && area && card + 8 > area.h - Math.min(size.h, area.h) ? cardWidth + 8 : 0;
  // No room beside it: over it.
  const beside = area && area.w - taken >= MIN.w ? taken : 0;
  const most: Size = { w: (area?.w || Infinity) - beside, h: area?.h || Infinity };

  const drag = useRef<{ id: number; x: number; y: number; from: Size; grip: Grip } | null>(null);
  const within = (s: Size): Size => ({
    w: Math.round(Math.min(most.w, Math.max(MIN.w, s.w))),
    h: Math.round(Math.min(most.h, Math.max(MIN.h, s.h))),
  });
  const rtl = () => !!ref.current && getComputedStyle(ref.current).direction === 'rtl';
  const grip = (which: Grip) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: within(size), grip: which };
    },
    onPointerMove: (e: PointerEvent) => {
      const d = drag.current;
      if (d?.id !== e.pointerId) return;
      const dx = (d.x - e.clientX) * (rtl() ? -1 : 1);
      setSize(within({ w: d.from.w + (d.grip === 'top' ? 0 : dx), h: d.from.h + (d.grip === 'side' ? 0 : d.y - e.clientY) }));
    },
    onPointerUp: () => {
      if (drag.current) remember(view.id, size);
      drag.current = null;
    },
    onPointerCancel: () => {
      if (drag.current) setSize(drag.current.from);
      drag.current = null;
    },
  });
  const onKey = (e: KeyboardEvent) => {
    const wider = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    const taller = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (!wider && !taller) return;
    e.preventDefault();
    e.stopPropagation();
    const now = within(size);
    const next = within({ w: now.w + (wider ?? 0) * (rtl() ? -1 : 1) * STEP, h: now.h + (taller ?? 0) * STEP });
    setSize(next);
    remember(view.id, next);
  };

  return (
    <div ref={room} className="ole-side-room" style={{ paddingInlineEnd: beside }}>
      <aside
        ref={ref}
        tabIndex={-1}
        aria-label={view.title}
        className="ole-glass ole-f ole-side"
        style={{ width: size.w, height: size.h }}
        onKeyDown={escCloses}
      >
        <header>
          <h2 dir="auto">{view.title}</h2>
          {view.hint && <small>{view.hint}</small>}
          {view.actions}
          <button type="button" className="x" aria-label={t('common.close')} title={t('common.close')} onClick={() => useSideWindow.getState().close()}>
            <Sm name="close" />
          </button>
        </header>
        <div className="ole-side-body">{view.content}</div>
        <div className="ole-side-grip top" {...grip('top')} />
        <div className="ole-side-grip side" {...grip('side')} />
        <button type="button" className="ole-side-grip corner" aria-label={t('side.resize')} title={t('side.resize')} onKeyDown={onKey} {...grip('corner')} />
      </aside>
    </div>
  );
}
