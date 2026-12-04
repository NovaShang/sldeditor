/**
 * Keep an anchored popover inside the window: open on the preferred side,
 * flip to the other side when that one has clearly more room, cap the height
 * at the room there (the panel scrolls past it), and slide it sideways so no
 * edge leaves the screen.
 *
 * Pure geometry, so it can be tested without layout; `useFitToViewport`
 * measures and applies it.
 */

import { useLayoutEffect, type RefObject } from 'react';

export const POPOVER_VIEWPORT_PAD = 8;

export interface PopoverFitInput {
  /** The trigger the popover hangs off (its wrapper), in client px. */
  anchor: { top: number; bottom: number };
  /** Horizontal extent of the panel where CSS put it, before any shift. */
  panelLeft: number;
  panelWidth: number;
  /** Full height of the panel's content (scrollHeight + borders). */
  contentHeight: number;
  /** Gap between trigger and panel (the panel's margin). */
  gap: number;
  viewportWidth: number;
  viewportHeight: number;
  prefer: 'up' | 'down';
  pad?: number;
}

export interface PopoverFit {
  side: 'up' | 'down';
  /** Height cap, or null when the content fits on its side. */
  maxHeight: number | null;
  /** Horizontal shift to apply (px, + = right). */
  shiftX: number;
}

export function fitPopover(i: PopoverFitInput): PopoverFit {
  const pad = i.pad ?? POPOVER_VIEWPORT_PAD;
  const above = Math.max(0, i.anchor.top - i.gap - pad);
  const below = Math.max(0, i.viewportHeight - i.anchor.bottom - i.gap - pad);
  const room = { up: above, down: below };
  const other = i.prefer === 'up' ? 'down' : 'up';
  let side = i.prefer;
  if (i.contentHeight > room[side] && room[other] > room[side]) side = other;
  const maxHeight = i.contentHeight > room[side] ? Math.floor(room[side]) : null;

  let shiftX = 0;
  const right = i.panelLeft + i.panelWidth;
  if (right > i.viewportWidth - pad) shiftX = i.viewportWidth - pad - right;
  if (i.panelLeft + shiftX < pad) shiftX = pad - i.panelLeft;
  return { side, maxHeight, shiftX };
}

/**
 * Apply `fitPopover` to an open panel. The panel is positioned by CSS on its
 * preferred side; this flips it (top/bottom + margin), caps its height with
 * an overflow scroll, and shifts it sideways via `translate`. When the panel
 * fits as laid out, nothing is touched, so a roomy desktop window renders
 * exactly as before.
 */
export function useFitToViewport(
  panelRef: RefObject<HTMLElement | null>,
  anchorRef: RefObject<HTMLElement | null>,
  open: boolean,
  prefer: 'up' | 'down',
): void {
  useLayoutEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    if (!panel || !anchor) return;

    const fit = () => {
      // Back to the CSS placement before measuring.
      panel.style.top = '';
      panel.style.bottom = '';
      panel.style.marginTop = '';
      panel.style.marginBottom = '';
      panel.style.maxHeight = '';
      panel.style.overflowY = '';
      panel.style.translate = '';
      const cs = getComputedStyle(panel);
      const gap =
        parseFloat(prefer === 'up' ? cs.marginBottom : cs.marginTop) || 0;
      const borders =
        (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
      const a = anchor.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const r = fitPopover({
        anchor: { top: a.top, bottom: a.bottom },
        panelLeft: p.left,
        panelWidth: p.width,
        contentHeight: panel.scrollHeight + borders,
        gap,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        prefer,
      });
      if (r.side !== prefer) {
        if (r.side === 'down') {
          panel.style.bottom = 'auto';
          panel.style.top = '100%';
          panel.style.marginBottom = '0px';
          panel.style.marginTop = `${gap}px`;
        } else {
          panel.style.top = 'auto';
          panel.style.bottom = '100%';
          panel.style.marginTop = '0px';
          panel.style.marginBottom = `${gap}px`;
        }
      }
      if (r.maxHeight !== null) {
        panel.style.maxHeight = `${r.maxHeight}px`;
        panel.style.overflowY = 'auto';
        panel.style.overscrollBehavior = 'contain';
      }
      if (r.shiftX !== 0) panel.style.translate = `${Math.round(r.shiftX)}px 0`;
    };

    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [open, panelRef, anchorRef, prefer]);
}
