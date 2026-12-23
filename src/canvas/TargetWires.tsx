/** The wires a wire end or a junction would join where the pointer is now: on
 *  a crossing all of them, and that has to be seen before letting go. */

import { useEffect, useState } from 'react';
import { useEditorStore } from '../store';
import { getWireTarget, subscribeWireTarget, type WireTarget } from './wire-target-bus';

export function TargetWires() {
  const [target, setTarget] = useState<WireTarget | null>(getWireTarget());
  useEffect(() => subscribeWireTarget(setTarget), []);
  const renders = useEditorStore((s) => s.internal.wireRenders);
  if (!target?.hosts || target.idle) return null;
  return (
    <g className="ole-target-wires" pointerEvents="none">
      {target.hosts.map((id) => {
        const path = renders.get(id)?.path;
        return path && <polyline key={id} data-host={id} points={path.map((p) => `${p[0]},${p[1]}`).join(' ')} className="ole-insert-host" />;
      })}
    </g>
  );
}
