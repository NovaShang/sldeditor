/** Where the junction tool's click will land: a dashed ring for a new
 *  junction (on a crossing right on it, since it joins both wires), a full one
 *  with a dot where there is a connection point already. */

import { useEffect, useState } from 'react';
import { useEditorStore } from '../store';
import { getWireTarget, subscribeWireTarget, type WireTarget } from './wire-target-bus';

export function JunctionPreview() {
  const active = useEditorStore((s) => s.activeTool === 'junction');
  const [target, setTarget] = useState<WireTarget | null>(getWireTarget());
  useEffect(() => subscribeWireTarget(setTarget), []);
  if (!active || !target) return null;
  const [cx, cy] = target.world;
  const isNew = target.create === 'junction';
  return (
    <g className="ole-junction-preview" pointerEvents="none">
      <circle cx={cx} cy={cy} r={8} className="ole-wire-preview-target-ring" data-create={isNew ? 'true' : undefined} />
      <circle cx={cx} cy={cy} r={isNew ? 2.5 : 4} className="ole-wire-preview-target-dot" />
    </g>
  );
}
