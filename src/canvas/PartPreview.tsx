/** What a wire pulled into the open will become: the choice the list stands
 *  on, placed and wired, or the wire alone. */

import { useMemo } from 'react';
import { compile } from '../compiler';
import { uprightSymbolText } from '../lib/symbol-text';
import { useEditorStore } from '../store';
import { withNewWire } from '../store/connect-wire';
import { usePull, withPart } from './pull-part';

export function PartPreview() {
  const { pull, choice } = usePull();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const shown = useMemo(() => {
    if (!pull) return null;
    const made = choice && withPart(diagram, internal, pull, choice);
    const after = made?.diagram ?? withNewWire(diagram, pull.from, { junctionAt: pull.at }, { model: internal, path: pull.path }).diagram;
    const m = compile(after);
    const had = new Set((diagram.wires ?? []).map((w) => w.id));
    // A wire that was cut runs where it ran: only what is new is drawn.
    const joints = new Set((after.junctions ?? []).map((j) => j.id));
    for (const j of diagram.junctions ?? []) joints.delete(j.id);
    const paths = (after.wires ?? [])
      .filter((w) => !had.has(w.id) && (made ? w.ends.some((e) => e.startsWith(`${made.id}.`)) : w.ends.some((e) => joints.has(e))))
      .flatMap((w) => m.wireRenders.get(w.id)?.path.map((p) => p.join()).join(' ') ?? []);
    const at = made && m.layout.get(made.id);
    const svg = made && m.elements.get(made.id)?.libraryDef?.svg;
    return { paths, at, svg };
  }, [pull, choice, diagram, internal]);
  if (!pull || !shown) return null;
  const { paths, at, svg } = shown;
  return (
    <g className="ole-circuit-preview" pointerEvents="none">
      {paths.map((points) => (
        <polyline key={points} className="ole-wire-preview-line" points={points} />
      ))}
      <circle cx={pull.fromWorld[0]} cy={pull.fromWorld[1]} r={4} className="ole-wire-preview-anchor" />
      {at && svg && (
        <g
          className="ole-place-ghost"
          transform={`translate(${at.at[0]} ${at.at[1]})${at.rot ? ` rotate(${at.rot})` : ''}${at.mirror ? ' scale(-1 1)' : ''}`}
          opacity={0.6}
          dangerouslySetInnerHTML={{ __html: uprightSymbolText(svg, at.mirror, at.rot) }}
        />
      )}
    </g>
  );
}
