/**
 * The wire being pulled, dashed, while the wire tool is mid-drag: the very
 * route the release will draw, in a warning colour where it could only run
 * across a symbol. The origin may be an existing terminal/bus/junction or a
 * free point in space (which will mint a junction on release). When the cursor
 * is over a valid drop target, a ring + dot marks the exact landing point; a
 * hollow ring marks a spot where a release would create a new junction.
 */

import { useEffect, useMemo, useState } from 'react';
import { useEditorStore } from '../store';
import { previewNewWire } from './live-routes';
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

  const route = useMemo(
    () => (dragFrom && target?.spec ? previewNewWire(diagram, dragFrom, target.spec, target.path) : null),
    [diagram, dragFrom, target],
  );

  if (!dragFrom || !cursor) return null;

  // On a bus the router picks the spot, so both dots follow the route.
  const path = route?.path ?? [dragFrom.world, target?.world ?? cursor];
  const start = path[0];
  const end = target?.isBus ? path[path.length - 1] : (target?.world ?? cursor);
  const willCreate = target?.create === 'junction';

  return (
    <g className="ole-wire-preview" pointerEvents="none">
      <polyline
        points={path.map((p) => `${p[0]},${p[1]}`).join(' ')}
        fill="none"
        className="ole-wire-preview-line"
        data-misread={route?.misread ? 'true' : undefined}
      />
      <circle
        cx={start[0]}
        cy={start[1]}
        r={4}
        className="ole-wire-preview-anchor"
      />
      {target && (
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
