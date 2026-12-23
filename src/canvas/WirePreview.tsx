/**
 * The wire being pulled, dashed, while the wire tool is mid-drag: the very
 * route the release will draw, in a warning colour where it could only run
 * across a symbol. The origin may be an existing terminal/bus/junction or a
 * free point in space (which will mint a junction on release). When the cursor
 * is over a valid drop target, a ring + dot marks the exact landing point; a
 * hollow ring marks a spot where a release would create a new junction.
 */

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { DiagramFile } from '../model';
import { useEditorStore } from '../store';
import { endPull, previewOthers, previewPulled, REST } from './live-routes';
import {
  getWireTarget,
  subscribeWireTarget,
  type WireTarget,
} from './wire-target-bus';

export function WirePreview() {
  const dragFrom = useEditorStore((s) => s.wireDragFrom);
  const cursor = useEditorStore((s) => s.cursorSvg);
  const diagram = useEditorStore((s) => s.diagram);
  const [target, setTarget] = useState<WireTarget | null>(getWireTarget());

  useEffect(() => subscribeWireTarget(setTarget), []);

  // The landing the pointer has rested on.
  const [rested, setRested] = useState<WireTarget | null>(null);
  const atRest = rested !== null && rested === target;
  const route = useMemo(
    () => (dragFrom && target?.spec ? previewPulled(diagram, dragFrom, target.spec, target.path, atRest) : null),
    [diagram, dragFrom, target, atRest],
  );
  useEffect(() => {
    if (!route?.rough) return;
    const timer = setTimeout(() => setRested(target), REST);
    return () => clearTimeout(timer);
  }, [route, target]);
  useEffect(() => {
    if (!dragFrom) endPull();
  }, [dragFrom]);

  // The wires that are there run as the new one will leave them. The one whose
  // end is being moved is drawn here instead, except where it cannot end (back
  // on its own pin, say): there it is as it was, which is what a release gives.
  const moves = dragFrom?.moves?.wireId;
  const idle = target?.idle;
  useLayoutEffect(() => {
    if (!route) return;
    const now = useEditorStore.getState().internal.wireRenders;
    previewOthers(idle ? new Map([...now].filter(([id]) => id !== moves)) : route.others);
    return () => previewOthers(null);
  }, [route, moves, idle]);

  if (!dragFrom || !cursor) return null;

  // On a bus the router picks the spot, so both dots follow the route. With no
  // route the release draws nothing (back on the pin it came from, or already
  // joined to this one), unless auto-layout is about to move the device: then
  // at least the corner is shown, never a slant.
  const path = route?.path ?? (target && !target.idle && !laidOut(diagram) ? corner(dragFrom.world, target.world) : null);
  const start = path?.[0] ?? dragFrom.world;
  const end = target?.isBus && path ? path[path.length - 1] : (target?.world ?? cursor);
  const willCreate = target?.create === 'junction';

  return (
    <g className="ole-wire-preview" pointerEvents="none" data-idle={target?.idle ? '' : undefined}>
      {path && (
        <polyline
          points={path.map((p) => `${p[0]},${p[1]}`).join(' ')}
          fill="none"
          className="ole-wire-preview-line"
          data-misread={route?.misread ? 'true' : undefined}
        />
      )}
      <circle
        cx={start[0]}
        cy={start[1]}
        r={4}
        className="ole-wire-preview-anchor"
      />
      {target && !target.idle && (
        <>
          <circle
            cx={end[0]}
            cy={end[1]}
            r={target.isBus ? 7 : 8}
            className="ole-wire-preview-target-ring"
            data-create={willCreate ? 'true' : undefined}
          />
          {!willCreate && (
            <circle
              cx={end[0]}
              cy={end[1]}
              r={target.isBus ? 3 : 4}
              className="ole-wire-preview-target-dot"
            />
          )}
        </>
      )}
    </g>
  );
}

const corner = (a: [number, number], b: [number, number]): [number, number][] => [a, [a[0], b[1]], b];

/** Every device stands where the document says. */
const laidOut = (d: DiagramFile) => d.elements.every((e) => d.layout?.[e.id]);
