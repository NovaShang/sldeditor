/**
 * Editing the params, states and labels of one or many objects at once. Every
 * function is one dispatch, so one undo step, and none at all when nothing
 * would change.
 */

import {
  isCircuitDiagram,
  wireParams,
  type Bus,
  type DiagramFile,
  type Element,
  type LibraryEntry,
  type LibraryParamField,
  type ParamValue,
  type SymbolStandard,
  type Wire,
} from '../model';
import { autoParamsOf, setAutoParams } from '../lib/auto-params';
import { givenParam, type ParamHost } from '../lib/param-labels';
import { convertPower, sameQuantity } from '../lib/power-units';
import { useEditorStore } from '../store';
import { showEditedBus } from '../store/bus-label';

/** One of the objects an inspector edits. */
export interface ParamTarget {
  id: string;
  type: 'element' | 'bus' | 'wire';
  /** Library id its labels are looked up under; 'wire' for a wire. */
  kind: string;
  host: ParamHost;
  fields: readonly LibraryParamField[];
}

const NO_FIELDS: readonly LibraryParamField[] = [];

export function elementTarget(e: Element, library: ReadonlyMap<string, LibraryEntry>): ParamTarget {
  return { id: e.id, type: 'element', kind: e.kind, host: e, fields: library.get(e.kind)?.params ?? NO_FIELDS };
}

export function busTarget(b: Bus, library: ReadonlyMap<string, LibraryEntry>, circuit: boolean): ParamTarget {
  const fields = library.get('busbar')?.params ?? NO_FIELDS;
  return {
    id: b.id,
    type: 'bus',
    kind: 'busbar',
    host: b,
    // A supply rail prints its name only, and is said in volts: 24 V, 230 V.
    fields: circuit
      ? fields
          .filter((f) => f.name === 'Un' || givenParam(b.params, f.name) !== undefined)
          .map((f) => (f.unit === 'kV' ? { ...f, autoUnit: true } : f))
      : fields,
  };
}

export function wireTarget(w: Wire, standard: SymbolStandard | undefined): ParamTarget {
  return { id: w.id, type: 'wire', kind: 'wire', host: w, fields: wireParams(standard) };
}

const fieldOf = (t: ParamTarget, name: string) => t.fields.find((f) => f.name === name);

/** The params all targets have, as the first one declares them. A load in MW
 *  and a motor in kW share a power. */
export function sharedFields(targets: readonly ParamTarget[]): LibraryParamField[] {
  const [first, ...rest] = targets;
  if (!first) return [];
  return first.fields.filter((f) =>
    rest.every((t) => {
      const g = fieldOf(t, f.name);
      return !!g && g.type === f.type && sameQuantity(g.unit, f.unit) && String(g.options) === String(f.options);
    }),
  );
}

/** A param's value in the unit the first target stores it in. */
export function valueIn(field: LibraryParamField, t: ParamTarget): ParamValue | undefined {
  const v = t.host.params?.[field.name];
  if (v === '' || v === null) return undefined;
  const unit = fieldOf(t, field.name)?.unit;
  return typeof v === 'number' && unit && field.unit ? convertPower(v, unit, field.unit) : v;
}

/** `list` with `patch` applied to the objects it knows; the same list when
 *  that changes none. */
function patched<T extends { id: string }>(list: T[] | undefined, patch: (o: T) => T): T[] | undefined {
  const out = list?.map(patch);
  return out?.some((o, i) => o !== list![i]) ? out : list;
}

function withPatches(
  d: DiagramFile,
  patch: <T extends Element | Bus | Wire>(o: T) => T,
): DiagramFile {
  const elements = patched(d.elements, patch)!;
  const buses = patched(d.buses, patch);
  const wires = patched(d.wires, patch);
  if (elements === d.elements && buses === d.buses && wires === d.wires) return d;
  return { ...d, elements, ...(buses ? { buses } : {}), ...(wires ? { wires } : {}) };
}

/** Write params on every target; `undefined` takes one off. Values are in the
 *  units of `fields`, and stored in each target's own. */
export function setParams(
  targets: readonly ParamTarget[],
  fields: readonly LibraryParamField[],
  values: Record<string, ParamValue | undefined>,
): void {
  const byId = new Map(targets.map((t) => [t.id, t]));
  useEditorStore.getState().dispatch((d) => {
    const circuit = isCircuitDiagram(d);
    return withPatches(d, (o) => {
      const t = byId.get(o.id);
      if (!t) return o;
      const params = { ...(o.params ?? {}) };
      let changed = false;
      let filled = false;
      const byHand: string[] = [];
      for (const [name, value] of Object.entries(values)) {
        const from = fields.find((f) => f.name === name)?.unit;
        const to = fieldOf(t, name)?.unit;
        const next = typeof value === 'number' && from && to ? convertPower(value, from, to) : value;
        // Whoever fills it in decides it, also with the value it has. Taking the
        // value off an automatic one lets it be worked out again.
        if (next !== undefined && next !== '') byHand.push(name);
        // A value that equals the library default is still a choice and is
        // stored: labels print what is in `params`.
        if (next === undefined || next === '') {
          if (!(name in params)) continue;
          delete params[name];
        } else {
          if (params[name] === next) continue;
          params[name] = next;
          filled = true;
        }
        changed = true;
      }
      const auto = t.type === 'bus' ? [] : autoParamsOf(o as Element | Wire);
      const left = auto.filter((n) => !byHand.includes(n));
      if (!changed) return left.length < auto.length ? setAutoParams(o as Element | Wire, left) as typeof o : o;
      return {
        ...(left.length < auto.length ? setAutoParams(o as Element | Wire, left) as typeof o : o),
        params: Object.keys(params).length > 0 ? params : undefined,
        ...(t.type === 'bus' && filled ? showEditedBus(o as Bus, circuit) : {}),
      };
    });
  });
}

/** Put values that are in the file, but not on the drawing, on the drawing. */
export function printParams(names: ReadonlyMap<string, readonly string[]>): void {
  useEditorStore.getState().dispatch((d) =>
    withPatches(d, (o) => {
      const add = names.get(o.id);
      return add?.length ? { ...o, labelParams: [...(o.labelParams ?? []), ...add] } : o;
    }),
  );
}

/** Give each of `ids` the state `of` says (undefined: leave it). A state equal
 *  to `def` is not stored. */
export function setStates(
  ids: readonly string[],
  of: (e: Element) => { name: string; value: ParamValue; def: ParamValue | undefined } | undefined,
): void {
  const set = new Set(ids);
  useEditorStore.getState().dispatch((d) => {
    const elements = patched(d.elements, (e) => {
      const next = set.has(e.id) ? of(e) : undefined;
      if (!next || (e.state?.[next.name] ?? next.def) === next.value) return e;
      const { [next.name]: _old, ...state } = e.state ?? {};
      if (next.value !== next.def) state[next.name] = next.value;
      return { ...e, state: Object.keys(state).length > 0 ? state : undefined };
    })!;
    return elements === d.elements ? d : { ...d, elements };
  });
}

/** Whether an object's name and ratings are on the drawing. */
export function isLabelShown(o: Element | Bus, isBus: boolean, circuit: boolean): boolean {
  if (!isBus) return !(o as Element).labelHidden;
  return circuit ? (o as Bus).showName !== false : (o as Bus).showName === true;
}

export function setLabelsShown(ids: readonly string[], shown: boolean): void {
  const set = new Set(ids);
  useEditorStore.getState().dispatch((d) => {
    const circuit = isCircuitDiagram(d);
    const elements = patched(d.elements, (e) =>
      set.has(e.id) && isLabelShown(e, false, circuit) !== shown ? { ...e, labelHidden: shown ? undefined : true } : e,
    )!;
    const buses = patched(d.buses, (b) =>
      set.has(b.id) && isLabelShown(b, true, circuit) !== shown ? { ...b, showName: shown } : b,
    );
    if (elements === d.elements && buses === d.buses) return d;
    return { ...d, elements, ...(buses ? { buses } : {}) };
  });
}

/** The same note on every object, or none. */
export function setNotes(ids: readonly string[], note: string | undefined): void {
  const set = new Set(ids);
  useEditorStore.getState().dispatch((d) =>
    withPatches(d, (o) => (set.has(o.id) && (o as Element).note !== note ? { ...o, note } : o)),
  );
}
