/** The card of a whole circuit: load, breaker and cable in one place, wherever
 *  on the drawing each of them is kept. */

import { useMemo } from 'react';
import { useT } from '../../i18n';
import { libraryById } from '../../element-library';
import { useLibT } from '../../i18n/library';
import { listCircuits, type Circuit } from '../../lib/circuits';
import { isCircuitDiagram, type LibraryParamField } from '../../model';
import { openProblems, useHealth } from '../../health/use-health';
import { issueText } from '../../health/present';
import { useEditorStore } from '../../store';
import { elementTarget, setParams, valueIn, wireTarget, type ParamTarget } from '../param-edit';
import { Short } from './ShortFields';

export const amps = (n: number): string => `${n.toFixed(1)} A`;

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** The circuit whose every device is selected, and nothing else. */
export function useSelectedCircuit(): { circuit: Circuit; title: string } | null {
  const libT = useLibT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const selection = useEditorStore((s) => s.selection);
  const others = useEditorStore((s) => s.selectedAnnotations.length);
  const issues = useHealth().issues;
  return useMemo(() => {
    if (selection.length < 2 || others || isCircuitDiagram(diagram)) return null;
    const circuit = listCircuits(diagram, internal, issues).find((c) => same(c.ids, selection));
    if (!circuit) return null;
    const load = circuit.loadIds.length === 1 ? internal.elements.get(circuit.loadIds[0])?.element : undefined;
    const kind = load && libT(`${load.kind}.name`, libraryById[load.kind]?.name ?? load.kind);
    return { circuit, title: [circuit.device?.name, circuit.load ?? kind].filter(Boolean).join(' ') || circuit.id };
  }, [diagram, internal, selection, others, issues, libT]);
}

export function CircuitCard({ circuit: c, row = false }: { circuit: Circuit; row?: boolean }) {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const problems = openProblems(useHealth()).filter((i) => c.issueIds.includes(i.id));
  const element = (id: string | undefined) => {
    const el = id === undefined ? undefined : internal.elements.get(id)?.element;
    return el && elementTarget(el, internal.library);
  };
  const load = c.loadIds.length === 1 ? element(c.loadIds[0]) : undefined;
  const device = element(c.device?.id);
  // The cable is the piece nearest the load: from the breaker on.
  const wire = (diagram.wires ?? []).filter((w) => c.wireIds.includes(w.id)).at(-1);
  const cable = wire && wireTarget(wire, diagram.meta?.symbolStandard);

  const field = (target: ParamTarget | undefined, name: string, label: string) => {
    const own: LibraryParamField | undefined = target?.fields.find((x) => x.name === name);
    if (!target || !own) return null;
    // Circuits are kilowatts, also where the document stores megawatts.
    const f = own.unit === 'MW' ? { ...own, unit: 'kW', default: undefined } : own;
    const value = valueIn(f, target);
    return (
      <Short
        key={`${target.id}.${name}`}
        label={[label, f.unit].filter(Boolean).join(' ')}
        value={value === undefined ? '' : String(value)}
        placeholder={f.default === undefined ? '' : String(f.default)}
        options={f.options?.map(String)}
        numeric={f.type === 'number'}
        onCommit={(v) => {
          const text = v.trim();
          const n = Number(text.replace(',', '.'));
          if (f.type === 'number' && text && !Number.isFinite(n)) return false;
          setParams([target], [f], { [name]: text === '' ? undefined : f.type === 'number' ? n : text });
        }}
      />
    );
  };
  const rows = (
    <>
      {field(load, 'P', t('circ.power'))}
      {field(device, 'In', t('circ.breaker'))}
      {field(device, 'poles', t('circ.poles'))}
      {field(cable, 'cable', t('circ.cable'))}
      {field(cable, 'size', t('circ.size'))}
      {field(cable, 'length', t('circ.length'))}
    </>
  );
  const warn = problems.length > 0 && <p className="warn">{issueText(t, internal, problems[0])}</p>;
  const current = c.current && (
    <div className="row c first">
      <span>{t(c.current.computed ? 'circ.currentMin' : 'circ.current')}</span>
      <span>{amps(c.current.amps)}</span>
    </div>
  );
  if (row) {
    return (
      <>
        {warn}
        {rows}
        {current}
      </>
    );
  }
  return (
    <div className="ole-rows">
      {rows}
      {current}
      {warn}
    </div>
  );
}
