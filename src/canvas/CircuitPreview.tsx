/** Where the "add a circuit" tool would put its next one: the circuit itself,
 *  faint, in a dashed frame. */

import { useEffect, useMemo } from 'react';
import { compile } from '../compiler';
import { planDraft, addCircuitNow } from '../components/shell/add-circuit';
import { targetBox } from '../health/present';
import { useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { useEditorStore } from '../store';
import { useCircuitDraft } from '../store/circuit-draft';
import { onPlaceCircuit } from './tools/CircuitTool';

const AIR = 12;

export function CircuitPreview() {
  const on = useEditorStore((s) => s.activeTool === 'circuit' && !s.readOnly);
  return on ? <Ghost /> : null;
}

function Ghost() {
  const t = useT();
  const libT = useLibT();
  const diagram = useEditorStore((s) => s.diagram);
  const draft = useCircuitDraft();
  useEffect(() => {
    onPlaceCircuit(() => addCircuitNow(t, libT));
    return () => onPlaceCircuit(null);
  }, [t, libT]);
  const plan = useMemo(() => {
    const p = planDraft(libT);
    if ('error' in p) return null;
    return { ids: p.ids, diagram: p.diagram, internal: compile(p.diagram) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diagram, draft]);
  if (!plan) return null;
  const { ids, internal } = plan;
  const boxes = ids.flatMap((id) => targetBox(internal, id) ?? []);
  if (!boxes.length) return null;
  const own = new Set(ids);
  const wires = (plan.diagram.wires ?? [])
    .filter((w) => w.ends.some((e) => own.has(e.split('.')[0])))
    .flatMap((w) => internal.wireRenders.get(w.id) ?? []);
  const xs = boxes.flatMap((b) => [b.minX, b.maxX]);
  const ys = [...boxes.flatMap((b) => [b.minY, b.maxY]), ...wires.flatMap((w) => w.path.map((p) => p[1]))];
  const [x, y] = [Math.min(...xs) - AIR, Math.min(...ys)];
  return (
    <g className="ole-circuit-preview" pointerEvents="none">
      <g opacity={0.55}>
        {wires.map((w) => (
          <polyline key={w.wireId} className="ole-circuit-preview-wire" points={w.path.map((p) => p.join()).join(' ')} />
        ))}
        {ids.map((id) => {
          const at = internal.layout.get(id);
          const lib = internal.elements.get(id)?.libraryDef;
          if (!at || !lib) return null;
          return (
            <g
              key={id}
              className="ole-element"
              transform={`translate(${at.at[0]} ${at.at[1]})${at.rot ? ` rotate(${at.rot})` : ''}${at.mirror ? ' scale(-1 1)' : ''}`}
              dangerouslySetInnerHTML={{ __html: lib.svg }}
            />
          );
        })}
      </g>
      <rect
        className="ole-circuit-preview-frame"
        x={x}
        y={y}
        width={Math.max(...xs) + AIR - x}
        height={Math.max(...ys) + AIR - y}
        rx={4}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  );
}
