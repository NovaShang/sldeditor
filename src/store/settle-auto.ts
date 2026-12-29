/**
 * What every edit goes through for automatic params (`autoParams`) and for the
 * links between sheets (`fedFrom`), whoever makes it: a panel, the table, an
 * assistant, a host with `dispatch`.
 *
 *  - A value written over an automatic one was set by hand: its mark goes.
 *    Unless it is just what would be worked out; then nobody decided anything.
 *  - Then the automatic params of the circuits the edit changed follow it. The
 *    others are left as they are, whatever they have.
 *  - A device that is taken out takes the links to it along. Its id is free
 *    again, and the next device that gets it feeds nobody. One that only got
 *    another id keeps them.
 *
 * A drawing without either passes untouched, at the cost of a look.
 */

import { isContinuation } from '../lib/kind-families';
import type { DiagramFile, Element, Wire } from '../model';
import { autoParamsOf, setAutoParams } from '../lib/auto-params';
import { autoInputs, hasAutoParams, withValues, workOut } from '../lib/auto-size';
import { givenParam } from '../lib/param-labels';
import { supplyIndex } from '../lib/supply-graph';
import { endOwner } from './group-move';

type Host = Element | Wire;

export function settleAuto(before: DiagramFile, after: DiagramFile): DiagramFile {
  return settleSizes(before, withoutDeadLinks(before, after));
}

function withoutDeadLinks(before: DiagramFile, after: DiagramFile): DiagramFile {
  if (after.elements === before.elements || !after.elements.some((e) => e.fedFrom)) return after;
  const ids = new Set(after.elements.map((e) => e.id));
  const had = new Set(before.elements.map((e) => e.id));
  // Only what this edit took out: a link that was dead before is left as it is.
  const dead = (e: Element) => e.fedFrom !== undefined && !ids.has(e.fedFrom) && had.has(e.fedFrom);
  if (!after.elements.some(dead)) return after;
  const renamed = new Map<string, string | undefined>();
  const nowOf = (id: string) => {
    if (!renamed.has(id)) renamed.set(id, newIdOf(before, after, id, had));
    return renamed.get(id);
  };
  return {
    ...after,
    elements: after.elements.map((e) => {
      if (!dead(e)) return e;
      const { fedFrom, ...rest } = e;
      const now = nowOf(fedFrom!);
      return now === undefined || now === e.id ? rest : { ...rest, fedFrom: now };
    }),
  };
}

/** The new id of a device that is gone, where the edit only renamed it: one
 *  new element of its kind has all of its wires, on the same pins. */
function newIdOf(before: DiagramFile, after: DiagramFile, id: string, had: ReadonlySet<string>): string | undefined {
  const old = before.elements.find((e) => e.id === id);
  /** Wires at an element: which pin, and the wire by id. */
  const at = (d: DiagramFile, x: string) =>
    (d.wires ?? [])
      .flatMap((w) => w.ends.flatMap((end, i) => (endOwner(end) === x ? [`${w.id} ${i} ${end.slice(x.length)}`] : [])))
      .sort()
      .join('\n');
  const wires = at(before, id);
  if (!old || !wires) return undefined;
  const same = after.elements.filter((e) => !had.has(e.id) && e.kind === old.kind && at(after, e.id) === wires);
  return same.length === 1 ? same[0].id : undefined;
}

/** What says how a thing looks and is called, not what it is connected to or
 *  carries. */
const LOOKS = new Set([
  'note', 'by', 'color', 'label', 'labelOffset', 'labelPlace', 'labelHidden', 'pinLabels', 'showName', 'layout', 'path',
  'route', 'cablePlace',
]);

/** Whether two states of a drawing give the same circuits, loads and marks. */
function alike(a: DiagramFile, b: DiagramFile): boolean {
  const facts = (o: object) => {
    // Arrows of one name are joined, and a busbar called PE feeds nothing.
    const called = 'kind' in o ? isContinuation(String(o.kind)) : !('ends' in o);
    return JSON.stringify(o, (key, v) => {
      if (LOOKS.has(key) || (key === 'name' && !called)) return undefined;
      // Whether a motor is rated in horsepower is said by what is printed.
      return key === 'labelParams' && Array.isArray(v) ? v.includes('hp') || undefined : v;
    });
  };
  const list = (x: readonly object[] = [], y: readonly object[] = []) =>
    x === y || (x.length === y.length && x.every((o, i) => o === y[i] || facts(o) === facts(y[i])));
  return (
    a.meta?.symbolStandard === b.meta?.symbolStandard &&
    a.meta?.diagramType === b.meta?.diagramType &&
    a.customKinds === b.customKinds &&
    list(a.elements, b.elements) &&
    list(a.wires, b.wires) &&
    list(a.buses, b.buses) &&
    list(a.junctions, b.junctions)
  );
}

/** The inputs of the last drawing that was settled: mostly the one the next
 *  edit starts from, so they are worked out once per edit. */
let last: { d: DiagramFile; inputs: ReadonlySet<string> } | undefined;

function inputsBefore(d: DiagramFile): ReadonlySet<string> {
  if (!hasAutoParams(d)) return new Set();
  return last && alike(last.d, d) ? last.inputs : new Set(autoInputs(supplyIndex(d)).values());
}

/** Elements and wires may share an id. */
const keyOf = (o: Host) => ('ends' in o ? 'w:' : 'e:') + o.id;

function settleSizes(before: DiagramFile, after: DiagramFile): DiagramFile {
  if (!hasAutoParams(after) || alike(before, after)) return after;

  /** Automatic params that have another value than before the edit. */
  const written = new Map<string, string[]>();
  const compare = (was: readonly Host[], is: readonly Host[]) => {
    const old = new Map(was.map((o) => [o.id, o]));
    for (const o of is) {
      const prev = old.get(o.id);
      if (!prev || prev === o) continue;
      const names = autoParamsOf(o).filter((n) => autoParamsOf(prev).includes(n) && givenParam(o.params, n) !== givenParam(prev.params, n));
      if (names.length) written.set(keyOf(o), names);
    }
  };
  compare(before.elements, after.elements);
  compare(before.wires ?? [], after.wires ?? []);

  const known = inputsBefore(before);
  const ix = supplyIndex(after);
  const inputs = autoInputs(ix);
  const has = (c: { ids: string[]; wireIds: string[] }, hosts: ReadonlyMap<string, unknown>) =>
    c.ids.some((id) => hosts.has(`e:${id}`)) || c.wireIds.some((id) => hosts.has(`w:${id}`));
  const sized = workOut(ix, (c) => inputs.has(c) && (!known.has(inputs.get(c)!) || has(c, written)));

  const manual = new Map<string, readonly string[]>();
  for (const o of written.size ? [...after.elements, ...(after.wires ?? [])] : []) {
    const now = ('ends' in o ? sized.cables : sized.devices).get(o.id);
    const names = (written.get(keyOf(o)) ?? []).filter((n) => {
      const v = givenParam(o.params, n);
      // Emptied by the edit: left to be filled in again.
      return v !== undefined && v !== (now && n in now ? now[n] : v);
    });
    if (names.length) manual.set(keyOf(o), names);
  }
  if (!manual.size) {
    // What is worked out is no input, so they are those of the result as well.
    const settled = withValues(after, sized);
    last = { d: settled, inputs: new Set(inputs.values()) };
    return settled;
  }
  // These circuits again, around what was set by hand.
  const autoOf = (o: Host | undefined) => (o ? autoParamsOf(o).filter((n) => !manual.get(keyOf(o))?.includes(n)) : []);
  const again = workOut(ix, (c) => has(c, manual), autoOf);
  for (const id of manual.keys()) (id.startsWith('w:') ? sized.cables : sized.devices).delete(id.slice(2));
  const unmark = <O extends Host>(o: O): O => (manual.has(keyOf(o)) ? setAutoParams(o, autoOf(o)) : o);
  return withValues(
    { ...after, elements: after.elements.map(unmark), ...(after.wires ? { wires: after.wires.map(unmark) } : {}) },
    { devices: new Map([...sized.devices, ...again.devices]), cables: new Map([...sized.cables, ...again.cables]) },
  );
}
