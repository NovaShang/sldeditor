/**
 * Floating name tag that follows the hovered element on the canvas. Reads
 * the hover signal published by `useHoverHighlight` and locates the
 * element's `<g>` via the DOM (so it tracks pan, zoom, and live drags
 * without re-rendering React). Shows `name (kind)` or just `id` for
 * unnamed elements; portals to body so it isn't clipped.
 *
 * On a connection point it leads with what that point is ("AC side", "PE"),
 * and while a wire is being pulled it does so for the pin the wire will land
 * on, before the button is let go.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { libraryById } from '../element-library';
import { useLibT } from '../i18n/library';
import { useEditorStore } from '../store';
import type { ElementId } from '../model';
import { useT } from '../i18n';
import { pinName } from '../i18n/pin-names';
import { getHoverElement, subscribeHoverElement, subscribeHoverPin } from './hover-bus';
import { subscribeWireTarget } from './wire-target-bus';

interface Anchor {
  top: number;
  left: number;
}

const GAP_PX = 10;
const SHOW_DELAY_MS = 100;

// Coarse-pointer / no-hover devices (touch) get no hover tooltip — there's
// no equivalent gesture for "hover an element to see its name" on touch.
function isCoarsePointer(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(hover: none), (pointer: coarse)').matches;
}

export function ElementHoverLabel() {
  const libT = useLibT();
  const t = useT();
  const [bodyId, setHoverId] = useState<ElementId | null>(getHoverElement());
  const [hoverPin, setHoverPin] = useState<string | null>(null);
  const [landing, setLanding] = useState<string | null>(null);
  // The pin a wire snaps to wins: the pointer may still be beside it.
  const pinRef = landing ?? hoverPin;
  const hoverId = landing ? landing.slice(0, landing.indexOf('.')) : bodyId;
  const [shown, setShown] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const showTimer = useRef<number | undefined>(undefined);
  const [coarse] = useState(isCoarsePointer);

  // The hover signal can flicker as the cursor crosses element edges. The
  // delayed-show smooths that out without making the tooltip feel laggy on
  // a steady hover.
  useEffect(() => {
    const offs = [
      subscribeHoverElement(setHoverId),
      subscribeHoverPin(setHoverPin),
      subscribeWireTarget((w) => setLanding(w?.ref?.includes('.') ? w.ref : null)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  useEffect(() => {
    window.clearTimeout(showTimer.current);
    // Hide first whenever the target changes — keeps the tooltip from
    // teleporting between elements during fast cursor sweeps. The new label
    // re-appears only after the cursor settles on `hoverId` for SHOW_DELAY_MS.
    setShown(false);
    setAnchor(null);
    if (!hoverId) return;
    showTimer.current = window.setTimeout(() => setShown(true), SHOW_DELAY_MS);
    return () => window.clearTimeout(showTimer.current);
  }, [hoverId]);

  // Look up the element name + kind for the current hover.
  const elementName = useEditorStore((s) => {
    if (!hoverId) return null;
    return s.diagram.elements.find((e) => e.id === hoverId) ?? null;
  });

  const selected = useEditorStore((s) => hoverId !== null && s.selection.includes(hoverId));
  const library = useEditorStore((s) => s.internal.library);
  const circuit = useEditorStore((s) => s.internal.diagramType === 'circuit');

  // Reposition each frame while shown — handles pan/zoom/drag without React.
  useLayoutEffect(() => {
    if (!shown || !hoverId) return;
    let raf = 0;
    let lastTop = -1;
    let lastLeft = -1;
    const tick = () => {
      const node = document.querySelector(
        `[data-element-id="${cssEscape(hoverId)}"]`,
      );
      const tip = labelRef.current;
      if (node && tip) {
        const r = node.getBoundingClientRect();
        let left = r.left + r.width / 2 - tip.offsetWidth / 2;
        left = Math.max(4, Math.min(left, window.innerWidth - tip.offsetWidth - 4));
        // Below, or above when there is no room or the selection toolbar
        // stands there.
        let top = r.bottom + GAP_PX;
        const bar = document.querySelector('.ole-selection-toolbar')?.getBoundingClientRect();
        const onBar =
          !!bar &&
          left < bar.right &&
          left + tip.offsetWidth > bar.left &&
          top < bar.bottom &&
          top + tip.offsetHeight > bar.top;
        if (onBar || top + tip.offsetHeight > window.innerHeight - 4) {
          top = r.top - tip.offsetHeight - GAP_PX;
        }
        // The toolbar stands upright beside it: make room sideways.
        if (
          bar &&
          left < bar.right &&
          left + tip.offsetWidth > bar.left &&
          top < bar.bottom &&
          top + tip.offsetHeight > bar.top
        ) {
          const before = bar.left - tip.offsetWidth - 6;
          left = r.left < bar.left && before >= 4 ? before : bar.right + 6;
        }
        if (top !== lastTop || left !== lastLeft) {
          setAnchor({ top, left });
          lastTop = top;
          lastLeft = left;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [shown, hoverId]);

  if (coarse) return null;
  if (!shown || !hoverId || !elementName) return null;
  // What is selected is named in the properties already, and its toolbar
  // stands close by. Its pins still say what they are.
  if (selected && !pinRef) return null;
  const lib = library.get(elementName.kind) ?? libraryById[elementName.kind];
  const pin =
    pinRef?.startsWith(`${hoverId}.`) === true
      ? pinName(t, elementName, lib, pinRef.slice(hoverId.length + 1), circuit)
      : null;
  const display = elementName.name ?? elementName.id;
  // Localised: `lib.name` is the Chinese source string, which every locale
  // used to see here.
  const subtitle = lib ? libT(`${lib.id}.name`, lib.name) : elementName.kind;
  const showId = elementName.name && elementName.name !== elementName.id;

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="ole-root ole-portal">
      <div
        ref={labelRef}
        role="tooltip"
        className="ole-glass pointer-events-none fixed z-[100] flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-[11px] leading-snug shadow-md"
        style={{
          top: anchor?.top ?? -9999,
          left: anchor?.left ?? -9999,
          opacity: anchor ? 1 : 0,
          transition: 'opacity 80ms ease-out',
        }}
      >
        {pin && (
          <>
            <span className="font-semibold text-foreground" data-pin-name="">
              {pin}
            </span>
            <span className="text-muted-foreground/80">·</span>
          </>
        )}
        <span className={pin ? 'text-foreground' : 'font-medium text-foreground'} dir="auto">
          {display}
        </span>
        {showId && (
          <span className="font-mono text-[10px] text-muted-foreground">
            {elementName.id}
          </span>
        )}
        <span className="text-muted-foreground/80">·</span>
        <span className="text-muted-foreground">{subtitle}</span>
      </div>
    </div>,
    document.body,
  );
}

function cssEscape(s: string): string {
  return s.replace(/(["\\])/g, '\\$1');
}
