/**
 * Corner grips that resize the selected symbol — the same gesture every
 * drawing tool uses. Drag any corner and the symbol grows or shrinks
 * continuously (no steps), with wires, terminals and its label following live.
 * A slip of a few pixels does nothing, and
 * near 100% the size catches on 100%, so the original size is easy to get back
 * to.
 *
 * The size follows the pointer's distance from the OPPOSITE corner, like
 * resizing a box anywhere else — the full diagonal gives every corner the same,
 * fine-grained feel. (Measuring from the placement anchor instead was the first
 * attempt: a transformer's anchor sits at its bottom pin, a few units from the
 * bottom corners, so a 40-pixel drag there jumped straight to 400%.) The
 * symbol itself still grows about its anchor, so it stays in its column and
 * its pins stay on the wiring it already lines up with.
 *
 * Single-target, like the annotation grips: a multi-selection shows none.
 * The grips run their own gesture (`trackGrip`) and reuse
 * `.ole-annotation-handle`, which SelectTool already ignores, so grabbing one
 * never starts a move or clears the selection.
 *
 * The drag goes through `previewPlacement` and closes with `endGesture`, so
 * the whole drag is ONE undo entry and a cancelled one rolls back to the size
 * it had.
 */

import { useState, useSyncExternalStore } from 'react';
import { useEditorStore } from '../store';
import { transformPoint } from '../compiler';
import { SYMBOL_SCALE_MAX, SYMBOL_SCALE_MIN } from '../model';
import { trackGrip } from './gesture';
import { getViewportApi } from './viewport-bus';
import { getScale, subscribeScale } from './zoom-bus';

/** Screen px, whatever the zoom. */
const HANDLE_PX = 8;
/** On a symbol narrower than this on screen the grips would touch each other
 *  and crowd the pins, so there are none until the user zooms in. */
const MIN_SYMBOL_PX = 28;
/** Within this of 1.0 the size catches on 100%. */
const SNAP_TO_ONE = 0.08;
/** Symbols of one kind are meant to be one size, so a slip must not change it:
 *  nothing happens until the pointer has gone this far, screen px. */
const DELIBERATE_PX = 10;
/** A grip this near to one of the device's pins, screen px, is left out: a
 *  press there means the pin. */
const PIN_CLEAR_PX = 10;

export function ElementScaleHandles() {
  const selection = useEditorStore((s) => s.selection);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const [live, setLive] = useState<{ scale: number; at: [number, number] } | null>(null);

  const zoom = useSyncExternalStore(subscribeScale, getScale);
  const pointing = useEditorStore((s) => s.activeTool === 'select' || s.activeTool === 'pan');

  if (readOnly || !pointing || selection.length !== 1) return null;
  const id = selection[0];
  const re = internal.elements.get(id);
  const place = internal.layout.get(id);
  if (!re?.libraryDef || !place) return null;
  const vb = re.libraryDef.viewBox.trim().split(/\s+/).map(Number);
  if (vb.length !== 4 || vb.some((n) => Number.isNaN(n))) return null;

  const [x, y, w, h] = vb;
  const corners = ([[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as [number, number][]).map(
    (c) => transformPoint(c, place),
  );
  const minX = Math.min(...corners.map((c) => c[0]));
  const maxX = Math.max(...corners.map((c) => c[0]));
  const minY = Math.min(...corners.map((c) => c[1]));
  const maxY = Math.max(...corners.map((c) => c[1]));
  // Not while a grip is held: the symbol is on its way through small sizes.
  if (!live && Math.min(maxX - minX, maxY - minY) * zoom < MIN_SYMBOL_PX) return null;
  const box: [number, number][] = [
    [minX, minY],
    [maxX, minY],
    [maxX, maxY],
    [minX, maxY],
  ];
  const pins = (internal.elementToTerminals.get(id) ?? []).flatMap((ref) => internal.terminals.get(ref)?.world ?? []);
  const onPin = ([x, y]: [number, number]) => {
    for (let i = 0; i < pins.length; i += 2) {
      if (Math.hypot(pins[i] - x, pins[i + 1] - y) * zoom < PIN_CLEAR_PX) return true;
    }
    return false;
  };
  const cursors = ['nwse-resize', 'nesw-resize', 'nwse-resize', 'nesw-resize'];

  return (
    <g className="ole-element-scale-handles" pointerEvents="auto" data-follows={id}>
      {box.map((pos, i) => (live || !onPin(pos)) && (
        <ScaleGrip
          key={i}
          id={id}
          pos={pos}
          size={HANDLE_PX / zoom}
          cursor={cursors[i]}
          opposite={box[(i + 2) % 4]}
          scale={place.scale ?? 1}
          onLive={setLive}
        />
      ))}
      {live && (
        <text
          className="ole-element-scale-readout"
          x={live.at[0]}
          y={live.at[1]}
          textAnchor="middle"
        >
          {Math.round(live.scale * 100)}%
        </text>
      )}
    </g>
  );
}

function ScaleGrip({
  id,
  pos,
  size,
  cursor,
  opposite,
  scale,
  onLive,
}: {
  id: string;
  pos: [number, number];
  /** Drawing units. */
  size: number;
  cursor: string;
  opposite: [number, number];
  scale: number;
  onLive: (v: { scale: number; at: [number, number] } | null) => void;
}) {
  const onPointerDown = (e: React.PointerEvent<SVGRectElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const viewport = getViewportApi();
    if (!viewport) return;
    const p0 = viewport.screenToSvg(e.clientX, e.clientY);
    const startDist = Math.hypot(p0[0] - opposite[0], p0[1] - opposite[1]);
    if (startDist < 1) return; // degenerate (zero-size) symbol
    const { previewPlacement, endGesture } = useEditorStore.getState();
    const from = [e.clientX, e.clientY];
    let meant = false;

    trackGrip(e, cursor, {
      move(ev) {
        meant ||= Math.hypot(ev.clientX - from[0], ev.clientY - from[1]) >= DELIBERATE_PX;
        if (!meant) return;
        const p = viewport.screenToSvg(ev.clientX, ev.clientY);
        const d = Math.hypot(p[0] - opposite[0], p[1] - opposite[1]);
        let s = (scale * d) / startDist;
        s = Math.min(SYMBOL_SCALE_MAX, Math.max(SYMBOL_SCALE_MIN, s));
        s = Math.round(s * 100) / 100;
        if (Math.abs(s - 1) < SNAP_TO_ONE) s = 1;
        previewPlacement(id, { scale: s });
        onLive({ scale: s, at: [p[0], p[1] - 10] });
      },
      up() {
        onLive(null);
        endGesture(true);
      },
      cancel() {
        onLive(null);
        endGesture(false);
      },
    });
  };

  return (
    <rect
      className="ole-annotation-handle ole-element-scale-handle"
      x={pos[0] - size / 2}
      y={pos[1] - size / 2}
      width={size}
      height={size}
      style={{ cursor }}
      onPointerDown={onPointerDown}
    />
  );
}
