/**
 * Tracks which element / connectivity-node the cursor is over and toggles
 * marker classes on the affected DOM nodes. CSS reads those classes to
 * drive visual highlights without re-rendering React.
 *
 * Markers (added/removed by this hook):
 *   .ole-hover-element-host  — the element whose body the cursor is over;
 *                              its sibling terminals are also marked
 *   .ole-hover-terminal-on   — terminals belonging to the hovered element
 *                              (revealed regardless of tool, per ui-design §2.1)
 *   .ole-hover-node-on       — wires/terminals on the hovered ConnectivityNode
 *                              (highlighted, with non-members dimmed via root attr)
 *   .ole-pin-ready           — the pin a drag from here would pull a wire out
 *                              of (select tool; `data-pin-ready` on the root)
 */

import { useEffect, type RefObject } from 'react';
import { useCanvasStoreApi } from '../store';
import type { TerminalRef } from '../model';
import { hitElement, hitNode, hitTerminal } from './hit-test';
import { publishHoverElement, publishHoverPin } from './hover-bus';
import { getViewportApi } from './viewport-bus';
import { pinUnder } from './wire-drag';

const C_HOST = 'ole-hover-element-host';
const C_TERM = 'ole-hover-terminal-on';
const C_NODE = 'ole-hover-node-on';
const C_READY = 'ole-pin-ready';
/** How close (screen px) the pointer must be to a pin to name it. */
const PIN_NEAR_PX = 10;

export function useHoverHighlight(
  hostRef: RefObject<HTMLDivElement | null>,
): void {
  const store = useCanvasStoreApi();
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let lastElement: string | null = null;
    let lastNode: string | null = null;
    const markedTerminals = new Set<Element>();
    const markedNodeMembers = new Set<Element>();

    const clearAndMark = (
      pool: Set<Element>,
      next: Element[],
      cls: string,
    ) => {
      for (const el of pool) el.classList.remove(cls);
      pool.clear();
      for (const el of next) {
        el.classList.add(cls);
        pool.add(el);
      }
    };

    const updateElementHover = (id: string | null) => {
      if (id === lastElement) return;
      // Clear previous host class
      if (lastElement) {
        host
          .querySelector(`[data-element-id="${cssEscape(lastElement)}"]`)
          ?.classList.remove(C_HOST);
      }
      // Set new host class
      if (id) {
        host
          .querySelector(`[data-element-id="${cssEscape(id)}"]`)
          ?.classList.add(C_HOST);
      }
      // Mark terminals belonging to the hovered element
      const terms = id
        ? Array.from(
            host.querySelectorAll<SVGCircleElement>(
              `.ole-terminal[data-element-id="${cssEscape(id)}"]`,
            ),
          )
        : [];
      clearAndMark(markedTerminals, terms, C_TERM);
      lastElement = id;
      // Mirror to root attr so CSS can distinguish "any element hovered" state
      if (id) host.setAttribute('data-hover-element', '');
      else host.removeAttribute('data-hover-element');
      publishHoverElement(id);
    };

    const updateNodeHover = (nodeId: string | null) => {
      if (nodeId === lastNode) return;
      const members = nodeId
        ? Array.from(
            host.querySelectorAll<Element>(
              `[data-node-id="${cssEscape(nodeId)}"]`,
            ),
          )
        : [];
      clearAndMark(markedNodeMembers, members, C_NODE);
      lastNode = nodeId;
      if (nodeId) host.setAttribute('data-hover-node', '');
      else host.removeAttribute('data-hover-node');
    };

    let ready: Element | undefined;
    const markReady = (el: Element | undefined) => {
      if (el === ready) return;
      ready?.classList.remove(C_READY);
      el?.classList.add(C_READY);
      ready = el;
      host.toggleAttribute('data-pin-ready', !!el);
    };

    // Outside the wire tool a hovered device shows its pins but they let the
    // pointer through to the body, so the one meant is the one nearest.
    const pinNear = (x: number, y: number): TerminalRef | null => {
      let best: TerminalRef | null = null;
      let within = PIN_NEAR_PX;
      for (const el of markedTerminals) {
        const r = el.getBoundingClientRect();
        const d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
        if (d <= within) {
          within = d;
          best = el.getAttribute('data-terminal-id') as TerminalRef;
        }
      }
      return best;
    };

    const onPointerMove = (e: PointerEvent) => {
      const s = store.getState();
      // While a wire is pulled the canvas holds the pointer, so the event does
      // not say what is under it, and that is exactly what must light up.
      const target =
        e.target === host && (s.wireDragFrom || s.placeFromTerminal)
          ? document.elementFromPoint(e.clientX, e.clientY)
          : e.target;
      updateElementHover(hitElement(target));

      // What a drag from here would do, said by the same test as the press: the
      // pin swells and the cursor is a cross where it pulls a wire.
      const viewport = getViewportApi();
      const ready =
        host.dataset.tool === 'select' && viewport && e.pointerType !== 'touch' && e.buttons === 0
          ? pinUnder(target, [e.clientX, e.clientY], viewport)
          : null;
      markReady(ready ? [...markedTerminals].find((el) => el.getAttribute('data-terminal-id') === ready) : undefined);

      const terminal = hitTerminal(target);
      publishHoverPin(
        terminal?.includes('.') ? (terminal as TerminalRef) : pinNear(e.clientX, e.clientY),
      );
      let nodeId: string | null = null;
      if (terminal) {
        nodeId = s.internal.terminalToNode.get(terminal) ?? null;
      } else {
        nodeId = hitNode(target);
      }
      updateNodeHover(nodeId);
    };

    const onPointerLeave = () => {
      updateElementHover(null);
      updateNodeHover(null);
      markReady(undefined);
      publishHoverPin(null);
    };

    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerleave', onPointerLeave);
    return () => {
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerleave', onPointerLeave);
      updateElementHover(null);
      updateNodeHover(null);
      markReady(undefined);
    };
  }, [hostRef, store]);
}

function cssEscape(s: string): string {
  // Avoid CSS.escape (not always typed in lib.dom); IDs may contain dots.
  return s.replace(/(["\\])/g, '\\$1');
}
