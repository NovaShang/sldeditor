/** Rings on the pins a drop connects, before and just after it (see
 *  `join-feedback`). Not a handle: takes no pointer events. */

import { useEffect, useState } from 'react';
import { clearJoins, getJoins, subscribeJoins, type JoinFeedback } from './join-feedback';

const DONE_MS = 900;

export function JoinLayer() {
  const [joins, setJoins] = useState<JoinFeedback | null>(getJoins());
  useEffect(() => subscribeJoins(setJoins), []);
  useEffect(() => {
    if (joins?.mode !== 'done') return;
    const timer = window.setTimeout(clearJoins, DONE_MS);
    return () => window.clearTimeout(timer);
  }, [joins]);
  if (!joins) return null;
  return (
    <g className="ole-join-layer" pointerEvents="none">
      {joins.points.map(([x, y]) => (
        <circle key={`${joins.key}|${x},${y}`} cx={x} cy={y} r={7} className="ole-join" data-mode={joins.mode} />
      ))}
    </g>
  );
}
