/**
 * Canvas side of the circuit-diagram marks (see `lib/circuit-marks.ts`, which
 * the SVG and DXF exporters share):
 *
 *   - `SolderDotLayer` — the solder dots a circuit diagram adds to the
 *     junction dots: a T at a device pin, a tap off a bus.
 *   - `PinLabelLayer` — pin designations (A1/A2, 13/14…) beside every
 *     terminal, upright whatever the symbol's rotation. Hidden with the other
 *     labels at label mode 'off'.
 *   - `BusNameLayer` — supply-rail names (L, N, +24V…) at the start of each
 *     named bus, in the element-label type. Also hidden at 'off'. On a
 *     single-line diagram: the busbars whose name is switched on.
 *
 * The first two render nothing for a single-line document and take no pointer
 * events: they are ink, not handles. A bus name behaves like a device's label.
 */

import { useMemo } from 'react';
import { useCanvasStore } from '../store';
import {
  busNameBase,
  busNameBox,
  circuitSolderDots,
  pinLabelFontSize,
  placeBusNames,
  placePinLabels,
} from '../lib/circuit-marks';
import { inkClass } from '../lib/colors';
import { resolveLabelFontSize } from '../lib/element-labels';
import { NameEditor } from './NameEditor';
import { useLiveModel } from './live-routes';
import { useRuntime } from '../runtime/runtime-context';

/** Matches the junction layer's dot. */
const DOT_R = 2.5;

export function SolderDotLayer() {
  const internal = useLiveModel();
  const dots = useMemo(() => circuitSolderDots(internal), [internal]);
  if (dots.length === 0) return null;
  return (
    <g className="ole-solder-dot-layer" pointerEvents="none">
      {dots.map(([x, y]) => (
        <circle key={`${x},${y}`} cx={x} cy={y} r={DOT_R} className="ole-solder-dot" />
      ))}
    </g>
  );
}

export function PinLabelLayer() {
  const internal = useCanvasStore((s) => s.internal);
  const off = useCanvasStore((s) => s.diagram.meta?.labelMode === 'off');
  const labelFs = useCanvasStore((s) => resolveLabelFontSize(s.diagram.meta?.labelFontSize));
  const runtime = useRuntime().props;
  const pins = useMemo(
    () => (off ? [] : placePinLabels(internal, labelFs, (id) => runtime[id]?.visible === false)),
    [internal, labelFs, off, runtime],
  );
  if (pins.length === 0) return null;
  return (
    <g
      className="ole-pin-label-layer"
      pointerEvents="none"
      style={{ fontSize: `${pinLabelFontSize(labelFs)}px` }}
    >
      {pins.map((p) => (
        <text key={p.ref} data-pin-label={p.ref} data-follows={p.ref.slice(0, p.ref.indexOf('.'))} x={p.x} y={p.y} textAnchor={p.anchor} className="ole-pin-label">
          {p.text}
        </text>
      ))}
    </g>
  );
}

export function BusNameLayer() {
  const internal = useLiveModel();
  const mode = useCanvasStore((s) => s.diagram.meta?.labelMode ?? 'all');
  const off = mode === 'off';
  const labelFs = useCanvasStore((s) => resolveLabelFontSize(s.diagram.meta?.labelFontSize));
  const runtime = useRuntime().props;
  const names = useMemo(
    () =>
      off
        ? []
        : placeBusNames(internal, labelFs, mode).filter((n) => runtime[n.busId]?.visible !== false),
    [internal, labelFs, mode, off, runtime],
  );
  const editingId = useCanvasStore((s) => s.editingElement);
  const editing = editingId ? internal.buses.get(editingId)?.bus : undefined;
  if (names.length === 0 && !editing) return null;
  // A hidden label still opens its editor where it would stand.
  const spot =
    editing && (names.find((n) => n.busId === editing.id) ?? busNameBase(internal, editing.id, labelFs));
  return (
    <g
      className="ole-annotation-layer ole-bus-name-layer"
      pointerEvents="none"
      style={{ '--ole-label-font-size': `${labelFs}px` } as React.CSSProperties}
    >
      {names.map((n) => {
        if (n.busId === editing?.id) return null;
        const box = busNameBox(n, labelFs);
        return (
          // Same markup as a device's label (AnnotationLayer), so the select
          // tool picks, drags and renames both alike.
          <g
            key={n.busId}
            className="ole-annotation ole-element-label"
            data-element-label={n.busId}
            transform={`translate(${n.x} ${n.y})`}
          >
            <g data-element-label-body="">
              <rect
                className="ole-element-label-hit"
                x={box.x0 - n.x - 2}
                y={-labelFs}
                width={box.x1 - box.x0 + 4}
                height={labelFs * 1.4}
              />
              <text
                data-bus-name={n.busId}
                textAnchor={n.anchor}
                className={[inkClass(n.color), 'ole-annotation-text'].filter(Boolean).join(' ')}
              >
                {n.text}
              </text>
            </g>
          </g>
        );
      })}
      {editing && spot && (
        <NameEditor
          key={editing.id}
          elementId={editing.id}
          currentName={editing.name?.trim() || editing.id}
          world={[spot.x, spot.y]}
          anchor={spot.anchor}
          fontSize={labelFs}
        />
      )}
    </g>
  );
}
