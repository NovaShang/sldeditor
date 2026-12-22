/**
 * Edit affordances for the selected wire's polyline path.
 *
 * Two handle kinds:
 *  - Vertex handle (filled): drag a corner; adjacent segments are
 *    synced to stay axis-aligned (H stays H, V stays V).
 *  - Midpoint handle (hollow): drag a segment perpendicular to its
 *    axis; inserts two new corners so the segment shifts in parallel.
 *
 * Endpoints (path[0], path[n-1]) are not draggable — they're locked to
 * terminals / bus anchors. A vertex with no remaining degree of freedom
 * (both neighbors are endpoint-adjacent on perpendicular axes — i.e.
 * the corner of a pure L) gets no handle: use the midpoint to add bends.
 *
 * The drag source is `internal.wireRenders[id].path` (works for both
 * manual paths and auto-routed paths — first edit materializes the
 * auto-routed path into `Wire.path`).
 */

import { useEditorStore } from '../store';
import type { WireId } from '../model';
import { trackGrip } from './gesture';
import { getViewportApi } from './viewport-bus';
import { snap } from './grid';

type Pt = [number, number];
type Axis = 'h' | 'v';

const EPS = 0.5;

function segAxis(a: Pt, b: Pt): Axis {
  return Math.abs(a[1] - b[1]) < EPS ? 'h' : 'v';
}

/** Drag a grip of `wireId`. `route` maps the path at the press and the drag
 *  vector to the new path; null is the path it had. */
function startWireDrag(
  e: React.PointerEvent,
  wireId: WireId,
  cursor: string,
  route: (startPath: Pt[], dx: number, dy: number) => Pt[] | null,
): void {
  if (e.button !== 0) return;
  e.stopPropagation();
  e.preventDefault();
  const viewport = getViewportApi();
  const store = useEditorStore.getState();
  const cur = store.internal.wireRenders.get(wireId);
  if (!viewport || !cur) return;
  const startPath = cur.path.map((p) => [p[0], p[1]] as Pt);
  const startSvg = viewport.screenToSvg(e.clientX, e.clientY);
  trackGrip(e, cursor, {
    move(ev) {
      const p = viewport.screenToSvg(ev.clientX, ev.clientY);
      const next = route(startPath, p[0] - startSvg[0], p[1] - startSvg[1]);
      if (next) store.previewWirePath(wireId, next);
      else store.endGesture(false);
    },
    up: () => store.endGesture(true),
    cancel: () => store.endGesture(false),
  });
}

export function WireHandles() {
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const wireRenders = useEditorStore((s) => s.internal.wireRenders);

  if (!selectedWire) return null;
  const render = wireRenders.get(selectedWire);
  if (!render || render.path.length < 2) return null;

  const path = render.path;
  const n = path.length;

  // Interior vertex handles — only when at least one axis is free.
  const vertexHandles = [];
  for (let i = 1; i < n - 1; i++) {
    const prevAxis = segAxis(path[i - 1], path[i]);
    const nextAxis = segAxis(path[i], path[i + 1]);
    const prevEndpoint = i - 1 === 0;
    const nextEndpoint = i + 1 === n - 1;
    // A coordinate is locked when an endpoint-adjacent segment anchors it.
    // Horizontal segment to a fixed endpoint locks y; vertical locks x.
    const xLocked =
      (prevEndpoint && prevAxis === 'v') || (nextEndpoint && nextAxis === 'v');
    const yLocked =
      (prevEndpoint && prevAxis === 'h') || (nextEndpoint && nextAxis === 'h');
    if (xLocked && yLocked) continue;
    vertexHandles.push(
      <VertexHandle
        key={`v-${i}`}
        wireId={selectedWire}
        index={i}
        xLocked={xLocked}
        yLocked={yLocked}
      />,
    );
  }

  // Segment midpoint handles — one per segment.
  const midHandles = [];
  for (let s = 0; s < n - 1; s++) {
    const a = path[s];
    const b = path[s + 1];
    if (Math.abs(a[0] - b[0]) < EPS && Math.abs(a[1] - b[1]) < EPS) continue;
    midHandles.push(
      <MidpointHandle
        key={`m-${s}`}
        wireId={selectedWire}
        segIndex={s}
        axis={segAxis(a, b)}
      />,
    );
  }

  return (
    <g className="ole-wire-handles" pointerEvents="auto">
      {midHandles}
      {vertexHandles}
    </g>
  );
}

function VertexHandle({
  wireId,
  index,
  xLocked,
  yLocked,
}: {
  wireId: WireId;
  index: number;
  xLocked: boolean;
  yLocked: boolean;
}) {
  const path = useEditorStore((s) => s.internal.wireRenders.get(wireId)?.path);
  if (!path || index <= 0 || index >= path.length - 1) return null;
  const [cx, cy] = path[index];

  const cursor = xLocked && !yLocked ? 'ns-resize' : !xLocked && yLocked ? 'ew-resize' : 'move';

  const onPointerDown = (e: React.PointerEvent<SVGCircleElement>) => {
    // Everything the drag needs is taken at the press. The path mutates
    // during the drag, and re-reading it would make later moves contradict
    // the earlier ones (the H/V oscillation of the first version).
    startWireDrag(e, wireId, cursor, (sp, dx, dy) => {
      const orig = sp[index];
      const newPos: Pt = [
        xLocked ? orig[0] : snap(orig[0] + dx),
        yLocked ? orig[1] : snap(orig[1] + dy),
      ];
      if (newPos[0] === orig[0] && newPos[1] === orig[1]) return null;

      const next = sp.map((p) => [p[0], p[1]] as Pt);
      next[index] = newPos;
      const prevAxis = segAxis(sp[index - 1], sp[index]);
      if (index - 1 > 0) {
        if (prevAxis === 'h') next[index - 1] = [sp[index - 1][0], newPos[1]];
        else next[index - 1] = [newPos[0], sp[index - 1][1]];
      }
      const nextAxis = segAxis(sp[index], sp[index + 1]);
      if (index + 1 < sp.length - 1) {
        if (nextAxis === 'h') next[index + 1] = [sp[index + 1][0], newPos[1]];
        else next[index + 1] = [newPos[0], sp[index + 1][1]];
      }
      return next;
    });
  };

  const onDoubleClick = (e: React.MouseEvent<SVGCircleElement>) => {
    e.stopPropagation();
    e.preventDefault();
    const cur = useEditorStore.getState().internal.wireRenders.get(wireId);
    if (!cur || cur.path.length <= 2) return;
    if (index <= 0 || index >= cur.path.length - 1) return;
    const removed = cur.path.filter((_, i) => i !== index);
    useEditorStore.getState().updateWirePath(wireId, removed);
  };

  return (
    <circle
      className="ole-wire-handle ole-wire-vertex"
      cx={cx}
      cy={cy}
      r={5}
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    />
  );
}

function MidpointHandle({
  wireId,
  segIndex,
  axis,
}: {
  wireId: WireId;
  segIndex: number;
  axis: Axis;
}) {
  const path = useEditorStore((s) => s.internal.wireRenders.get(wireId)?.path);
  if (!path || segIndex < 0 || segIndex >= path.length - 1) return null;
  const a = path[segIndex];
  const b = path[segIndex + 1];
  const cx = (a[0] + b[0]) / 2;
  const cy = (a[1] + b[1]) / 2;

  const cursor = axis === 'h' ? 'ns-resize' : 'ew-resize';

  const onPointerDown = (e: React.PointerEvent<SVGElement>) => {
    // `axis` and `segIndex` as they were at the press: the first move splits
    // the segment, and the next render would hand this grip the other axis.
    startWireDrag(e, wireId, cursor, (sp, dx, dy) => {
      const segA = sp[segIndex];
      const segB = sp[segIndex + 1];
      const built: Pt[] = sp.slice(0, segIndex + 1);
      if (axis === 'h') {
        const newY = snap(segA[1] + dy);
        if (newY === segA[1]) return null;
        built.push([segA[0], newY], [segB[0], newY]);
      } else {
        const newX = snap(segA[0] + dx);
        if (newX === segA[0]) return null;
        built.push([newX, segA[1]], [newX, segB[1]]);
      }
      built.push(...sp.slice(segIndex + 1));
      return built;
    });
  };

  // Render at the true midpoint (no grid snap) so the handle sits exactly
  // on top of the visible wire — otherwise on diagonal or off-grid
  // segments the handle drifts away from where the user expects to click.
  return (
    <g
      className="ole-wire-handle ole-wire-midpoint-group"
      style={{ cursor }}
      onPointerDown={onPointerDown}
    >
      {/* Invisible wider hit ring catches near-misses; the visible dot is
          smaller for visual polish. */}
      <circle
        className="ole-wire-midpoint-hit"
        cx={cx}
        cy={cy}
        r={8}
      />
      <circle
        className="ole-wire-handle ole-wire-midpoint"
        cx={cx}
        cy={cy}
        r={3.5}
      />
    </g>
  );
}
