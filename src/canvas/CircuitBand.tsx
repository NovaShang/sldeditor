/** A whole circuit selected: one band around it, from the busbar down, instead
 *  of a frame around each device. One part of it selected: that has the frame,
 *  and the circuit is only tinted. */

import { useCircuitInHand } from '../components/shell/circuit-in-hand';
import { targetBox } from '../health/present';
import { elementLabelBoxes } from '../lib/element-labels';
import { useEditorStore } from '../store';

const AIR = 6;

export function CircuitBand() {
  const { circuit, part } = useCircuitInHand() ?? {};
  const internal = useEditorStore((s) => s.internal);
  const diagram = useEditorStore((s) => s.diagram);
  if (!circuit) return null;
  const own = new Set(circuit.ids);
  const labels = elementLabelBoxes(internal, {
    labelMode: diagram.meta?.labelMode,
    labelFontSize: diagram.meta?.labelFontSize,
    sheets: diagram.sheets,
  });
  const boxes = circuit.ids.flatMap((id) => {
    const b = targetBox(internal, id);
    return b ? [[b.minX - AIR, b.minY, b.maxX + AIR, b.maxY + AIR]] : [];
  });
  for (const [id, l] of labels) if (own.has(id)) boxes.push([l.x1 - AIR, l.y1, l.x2 + AIR, l.y2 + AIR]);
  for (const id of circuit.wireIds) {
    for (const [x, y] of internal.wireRenders.get(id)?.path ?? []) boxes.push([x - AIR, y, x + AIR, y]);
  }
  if (!boxes.length) return null;
  const [x, y] = [0, 1].map((k) => Math.min(...boxes.map((b) => b[k])));
  const [x2, y2] = [2, 3].map((k) => Math.max(...boxes.map((b) => b[k])));
  return (
    <rect
      className={part ? 'ole-circuit-tint' : 'ole-circuit-band'}
      data-follows={part ? undefined : circuit.ids[0]}
      x={x}
      y={y}
      width={x2 - x}
      height={y2 - y}
      pointerEvents="none"
    />
  );
}
