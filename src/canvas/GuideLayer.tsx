/** The alignment guides of a drag (see `align-guides`). */

import { useSyncExternalStore } from 'react';
import { getGuides, subscribeGuides } from './align-guides';

/** Half the length of the tick at the end of a gap, in drawing units. */
const TICK = 4;

export function GuideLayer() {
  const guides = useSyncExternalStore(subscribeGuides, getGuides, getGuides);
  if (guides.length === 0) return null;
  return (
    <g className="ole-guide-layer" pointerEvents="none">
      {guides.map((g, i) => {
        const [p, q] = [g.points[0], g.points[g.points.length - 1]];
        const level = p[1] === q[1];
        return (
          <g key={i} data-guide={g.kind}>
            <line className="ole-guide" x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />
            {g.points.map(([x, y], j) =>
              g.kind === 'gaps' ? (
                <line
                  key={j}
                  className="ole-guide"
                  x1={level ? x : x - TICK}
                  y1={level ? y - TICK : y}
                  x2={level ? x : x + TICK}
                  y2={level ? y + TICK : y}
                />
              ) : (
                <circle key={j} className="ole-guide-end" cx={x} cy={y} r={2} />
              ),
            )}
          </g>
        );
      })}
    </g>
  );
}
