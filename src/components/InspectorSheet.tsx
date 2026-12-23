/**
 * Phone form of the inspector: a sheet along the bottom edge, at most half
 * the editor's height, collapsible to its title row (drag or tap the handle,
 * or the chevron), closed with ✕ (which clears the selection, as tapping
 * empty canvas does). While one of its fields is focused it sits on top of
 * the on-screen keyboard, and on every new selection it pans the canvas so
 * the selection lies in the band above it. See `inspector-sheet.ts`.
 */

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown, ChevronUp, Undo2, X } from 'lucide-react';
import { isSliding } from '../canvas/reveal';
import { getViewportApi } from '../canvas/viewport-bus';
import { isCoarsePointer, useCoarsePointer } from '../hooks/use-media-query';
import { useT } from '../i18n';
import { cn } from '../lib/utils';
import { useEditorStore } from '../store';
import {
  arePointersDown,
  keyboardInset,
  revealDelta,
  setInspectorSheetTop,
  type KeyboardInset,
} from './inspector-sheet';
import { measureSelection } from './selection-box';

const NO_KEYBOARD: KeyboardInset = { bottom: 0, visible: 0 };
let kbSnapshot: KeyboardInset = NO_KEYBOARD;

function readKeyboard(): KeyboardInset {
  const next = keyboardInset(window.innerHeight, window.visualViewport);
  if (next.bottom !== kbSnapshot.bottom || next.visible !== kbSnapshot.visible) kbSnapshot = next;
  return kbSnapshot;
}

/** The on-screen keyboard's cover of the page bottom (see `keyboardInset`). */
function useKeyboard(): KeyboardInset {
  return useSyncExternalStore(
    (onChange) => {
      const vv = typeof window !== 'undefined' ? window.visualViewport : null;
      if (!vv) return () => {};
      vv.addEventListener('resize', onChange);
      vv.addEventListener('scroll', onChange);
      return () => {
        vv.removeEventListener('resize', onChange);
        vv.removeEventListener('scroll', onChange);
      };
    },
    () => (typeof window !== 'undefined' ? readKeyboard() : NO_KEYBOARD),
    () => NO_KEYBOARD,
  );
}

/** Room kept above the selection for its toolbar and the host's top bar. */
const REVEAL_TOP_PX = 120;
/** The same on touch, where that toolbar is finger-sized. */
const REVEAL_TOP_TOUCH_PX = 132;
/** Gap kept between the selection and the sheet's top edge. */
const REVEAL_GAP_PX = 16;
/** A drag on the handle further than this collapses / expands the sheet. */
const DRAG_TOGGLE_PX = 32;

export function InspectorSheet({
  title,
  count,
  children,
}: {
  title: string;
  /** "3 selected", or null for a single object. */
  count: string | null;
  children: React.ReactNode;
}) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const kb = useKeyboard();
  const selection = useEditorStore((s) => s.selection);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const selectedAnnotations = useEditorStore((s) => s.selectedAnnotations);
  const coarse = useCoarsePointer();
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const clearSelection = useEditorStore((s) => s.clearSelection);

  // Publish the top edge for the selection toolbar; withdraw it on close.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const publish = () => setInspectorSheetTop(el.getBoundingClientRect().top);
    publish();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(publish) : null;
    ro?.observe(el);
    window.addEventListener('resize', publish);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', publish);
      setInspectorSheetTop(null);
    };
  }, [collapsed, kb.bottom]);

  // Pan the selection out from under the sheet — once per new selection and
  // when the sheet opens back up; the user is free to pan away afterwards.
  const selKey = `${selection.join(',')}|${selectedWire ?? ''}|${selectedNode ?? ''}|${selectedAnnotations.join(',')}`;
  useEffect(() => {
    let raf = 0;
    let cancelled = false;
    const reveal = () => {
      const el = ref.current;
      const api = getViewportApi();
      const canvas = document.querySelector('.ole-canvas-root');
      // On its way there already, from the outline.
      if (cancelled || !el || !api || !canvas || isSliding()) return;
      const st = useEditorStore.getState();
      const box = measureSelection({
        elements: st.selection,
        wire: st.selectedWire,
        node: st.selectedNode,
        annotations: st.selectedAnnotations,
      });
      if (!box) return;
      const top = canvas.getBoundingClientRect().top + (isCoarsePointer() ? REVEAL_TOP_TOUCH_PX : REVEAL_TOP_PX);
      const dy = revealDelta(box, { top, bottom: el.getBoundingClientRect().top - REVEAL_GAP_PX });
      if (dy === 0) return;
      api.setViewport({ ty: api.getViewport().ty - dy });
    };
    // Two frames: the sheet's own height has to land first.
    const schedule = () => {
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(reveal);
      });
    };
    const onUp = () => {
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      if (!cancelled) schedule();
    };
    if (arePointersDown()) {
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    } else {
      schedule();
    }
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
    };
  }, [selKey, collapsed]);

  // A field focused inside the sheet: once the keyboard is up (the sheet has
  // moved on top of it), scroll that field into the sheet's visible part.
  useEffect(() => {
    if (kb.bottom === 0) return;
    const el = ref.current;
    const active = document.activeElement as HTMLElement | null;
    if (!el || !active || !el.contains(active)) return;
    active.scrollIntoView({ block: 'nearest' });
  }, [kb.bottom]);

  // Drag the handle down to collapse, up to expand; a tap toggles.
  const drag = useRef<{ id: number; y: number } | null>(null);
  const onHandleDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    drag.current = { id: e.pointerId, y: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onHandleUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId) return;
    const dy = e.clientY - d.y;
    if (dy > DRAG_TOGGLE_PX) setCollapsed(true);
    else if (dy < -DRAG_TOGGLE_PX) setCollapsed(false);
    else setCollapsed((v) => !v);
  };

  const toggleLabel = collapsed ? t('props.sheetExpand') : t('props.sheetCollapse');
  // Half the editor; with the keyboard up, most of what is still visible
  // (never less than the title row and a field or two).
  const maxHeight =
    kb.bottom > 0
      ? `${Math.max(160, Math.round(kb.visible * 0.6))}px`
      : 'calc(50% + var(--ole-safe-bottom, 0px))';

  return (
    <aside
      ref={ref}
      aria-label={title}
      className="ole-glass ole-right-panel ole-inspector-sheet absolute inset-x-0 z-40 flex flex-col overflow-hidden rounded-t-2xl border border-b-0 border-border shadow-[0_-4px_16px_rgb(0_0_0/0.08)]"
      style={{
        bottom: kb.bottom,
        maxHeight,
        paddingBottom: kb.bottom > 0 ? undefined : 'var(--ole-safe-bottom, 0px)',
        paddingLeft: 'var(--ole-safe-left, 0px)',
        paddingRight: 'var(--ole-safe-right, 0px)',
      }}
    >
      {/* Drag handle (down collapses, up expands, a tap toggles). Hidden from
          assistive tech: the chevron button is the accessible control. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden
        onPointerDown={onHandleDown}
        onPointerUp={onHandleUp}
        onPointerCancel={() => {
          drag.current = null;
        }}
        className="flex h-5 w-full shrink-0 touch-none items-end justify-center"
      >
        <span className="h-1 w-10 rounded-full bg-muted-foreground/30" />
      </button>
      <div
        className={cn(
          'flex shrink-0 items-center gap-1 ps-4 pe-1',
          !collapsed && 'border-b border-border/40',
        )}
      >
        <span className="flex-1 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </span>
        {count != null && (
          <span className="rounded bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground/80">
            {count}
          </span>
        )}
        {/* The sheet lies over the bottom bar and its undo button. */}
        {coarse && (
          <button
            type="button"
            onClick={undo}
            disabled={!canUndo}
            aria-label={t('tool.undo')}
            title={t('tool.undo')}
            className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
          >
            <Undo2 className="size-5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-expanded={!collapsed}
          className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent"
        >
          {collapsed ? <ChevronUp className="size-5" /> : <ChevronDown className="size-5" />}
        </button>
        <button
          type="button"
          onClick={clearSelection}
          aria-label={t('common.close')}
          title={t('common.close')}
          className="flex size-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent"
        >
          <X className="size-5" />
        </button>
      </div>
      {/* Kept mounted while collapsed (hidden, not removed): a half-typed
          field commits on unmount, and collapsing is not "done editing". */}
      <div
        hidden={collapsed}
        className="ole-inspector-sheet-body min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain [&:not([hidden])]:flex"
      >
        {children}
      </div>
    </aside>
  );
}
