/**
 * Stretch handles for the selected bus. Two `<circle>` grips at the bus's
 * endpoints. Dragging a grip updates the bus's `span`, and — for the
 * trailing grip — shifts `at` so the opposite end stays fixed visually.
 *
 * The grips run their own gesture (`trackGrip`); SelectTool ignores them, so
 * the bus body does not move along. One drag is one undo entry.
 */

import { useEditorStore } from '../store';
import type { BusId } from '../model';
import { trackGrip } from './gesture';
import { getViewportApi } from './viewport-bus';
import { isSnapEnabled, GRID_SIZE } from './grid';

const MIN_SPAN = 20;

export function BusHandles() {
  const selection = useEditorStore((s) => s.selection);
  const internal = useEditorStore((s) => s.internal);

  if (selection.length !== 1) return null;
  const id = selection[0];
  const rb = internal.buses.get(id);
  if (!rb) return null;

  const { axis, at, span } = rb.geometry;
  const half = span / 2;
  const startWorld: [number, number] =
    axis === 'x' ? [at[0] - half, at[1]] : [at[0], at[1] - half];
  const endWorld: [number, number] =
    axis === 'x' ? [at[0] + half, at[1]] : [at[0], at[1] + half];

  return (
    <g className="ole-bus-handles" pointerEvents="auto" data-follows={id}>
      <Handle
        x={startWorld[0]}
        y={startWorld[1]}
        busId={id}
        side="start"
        axis={axis}
      />
      <Handle
        x={endWorld[0]}
        y={endWorld[1]}
        busId={id}
        side="end"
        axis={axis}
      />
    </g>
  );
}

function Handle({
  x,
  y,
  busId,
  side,
  axis,
}: {
  x: number;
  y: number;
  busId: BusId;
  side: 'start' | 'end';
  axis: 'x' | 'y';
}) {
  const onPointerDown = (e: React.PointerEvent<SVGCircleElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const viewport = getViewportApi();
    const store = useEditorStore.getState();
    const rb = store.internal.buses.get(busId);
    if (!viewport || !rb) return;
    const { span: startSpan, at: startAt } = rb.geometry;
    const startSvg = viewport.screenToSvg(e.clientX, e.clientY);

    trackGrip(e, axis === 'x' ? 'ew-resize' : 'ns-resize', {
      move(ev) {
        const cur = viewport.screenToSvg(ev.clientX, ev.clientY);
        const dRaw = axis === 'x' ? cur[0] - startSvg[0] : cur[1] - startSvg[1];
        const d = isSnapEnabled() ? Math.round(dRaw / GRID_SIZE) * GRID_SIZE : dRaw;
        // Dragging one end past the other end is not a bus.
        const span = startSpan + (side === 'end' ? d : -d);
        if (span < MIN_SPAN) return;
        const at: [number, number] =
          axis === 'x' ? [startAt[0] + d / 2, startAt[1]] : [startAt[0], startAt[1] + d / 2];
        store.previewBus(busId, { span, at });
      },
      up: () => store.endGesture(true),
      cancel: () => store.endGesture(false),
    });
  };

  return (
    <circle
      className="ole-bus-handle"
      cx={x}
      cy={y}
      r={5}
      data-handle={side}
      onPointerDown={onPointerDown}
    />
  );
}

/**
 * Circuit diagrams: a drag from a rail pulls a branch out of it, selected or
 * not, so a selected rail gets a grip in its middle to move it by. The select
 * tool runs the move; everything selected goes along.
 */
export function RailGrips() {
  const selection = useEditorStore((s) => s.selection);
  const internal = useEditorStore((s) => s.internal);
  const active = useEditorStore((s) => !s.readOnly && (s.activeTool === 'select' || (s.activeTool === 'place' && !s.placeKind)));
  if (!active || internal.diagramType !== 'circuit') return null;
  return (
    <>
      {selection.map((id) => {
        const g = internal.buses.get(id)?.geometry;
        if (!g) return null;
        const [w, h] = g.axis === 'x' ? [24, 10] : [10, 24];
        const [ux, uy] = g.axis === 'x' ? [5, 0] : [0, 5];
        return (
          <g key={id} className="ole-bus-move" data-element-id={id} transform={`translate(${g.at[0]} ${g.at[1]})`}>
            <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={5} />
            {[-1, 0, 1].map((k) => (
              <circle key={k} cx={k * ux} cy={k * uy} r={1.2} />
            ))}
          </g>
        );
      })}
    </>
  );
}
