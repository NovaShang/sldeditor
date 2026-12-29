/**
 * Another type for a device that is on the drawing: it stays where it is, with
 * its name, its ratings as far as the new type has them, and its wires.
 *
 * What a wire was on decides what it is on afterwards. A pin finds its
 * counterpart by the way it faces and its place in the row (pole 2 stays pole
 * 2); the new symbol is turned when that keeps more wires. PE, N and gate pins
 * only ever answer to their own sort, and an AC conductor never lands on a DC
 * pin. A wire without a counterpart is not connected to the next best thing:
 * it ends free, a little off the symbol so that nobody takes it for connected,
 * and the caller is told how many there are.
 */

import type { InternalModel, ResolvedPlacement } from '../compiler/internal-model';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import { compile, orientationVec } from '../compiler';
import { targetBox } from '../health/present';
import {
  allTerminals,
  roleOfPin,
  type DiagramFile,
  type Element,
  type ElementId,
  type LibraryEntry,
  type LibraryParamField,
  type Orientation,
  type ParamValue,
  type TerminalRef,
  type Wire,
  type WireEnd,
} from '../model';
import { autoParamsOf } from '../lib/auto-params';
import { givenParam, isParamPrinted } from '../lib/param-labels';
import { splitUnit } from '../lib/number-entry';
import { convertPower, formatParamValueAuto, readPowerInput, sameQuantity } from '../lib/power-units';
import { endOwner } from './group-move';
import { newJunctionId, wireIdFromEnds } from './id-allocator';
import { keepPlaces } from './keep-places';

type Pt = [number, number];

interface Pin {
  id: string;
  at: Pt;
  o: Orientation;
  role: 'pe' | 'n' | 'gate' | null;
  current?: 'ac' | 'dc';
}

const pinsOf = (lib: LibraryEntry, p: ResolvedPlacement): Pin[] =>
  allTerminals(lib).map((t) => ({
    id: t.id,
    at: transformPoint([t.x, t.y], p),
    o: transformOrientation(t.orientation, p),
    role: roleOfPin(lib, t.id),
    current: t.current,
  }));

/** Kind of current on the conductor at `ref`, as far as the devices on it say. */
function currentAt(m: InternalModel, ref: WireEnd, own: 'ac' | 'dc' | undefined): Set<'ac' | 'dc'> {
  const out = new Set<'ac' | 'dc'>();
  const me = endOwner(ref);
  for (const end of m.nodes.get(m.terminalToNode.get(ref) ?? '')?.terminals ?? []) {
    const id = endOwner(end);
    if (id === me || !end.includes('.')) continue;
    const c = m.elements.get(id)?.libraryDef?.terminals.find((t) => t.id === end.slice(id.length + 1))?.current;
    if (c) out.add(c);
  }
  if (out.size === 0 && own) out.add(own);
  return out;
}

interface Match {
  pins: Map<string, Pin>;
  placement: ResolvedPlacement;
}

function matchPins(m: InternalModel, id: ElementId, old: LibraryEntry, next: LibraryEntry, wired: ReadonlySet<string>): Match {
  const was = m.layout.get(id)!;
  const before = pinsOf(old, was);
  const acrossOf = (o: Orientation) => (o === 'n' || o === 's' ? 0 : 1);
  let best: (Match & { score: number }) | null = null;
  for (const turn of [0, 90, 180, 270] as const) {
    const placement: ResolvedPlacement = { ...was, rot: ((was.rot + turn) % 360) as ResolvedPlacement['rot'] };
    const after = pinsOf(next, placement);
    const pins = new Map<string, Pin>();
    const pair = (a: Pin[], b: Pin[]) => {
      a.forEach((p, i) => {
        const q = b[i];
        if (!q) return;
        const on = wired.has(p.id) && q.current ? currentAt(m, `${id}.${p.id}` as TerminalRef, p.current) : null;
        if (on && [...on].some((c) => c !== q.current)) return;
        pins.set(p.id, q);
      });
    };
    for (const role of ['pe', 'n', 'gate'] as const) {
      pair(before.filter((p) => p.role === role), after.filter((p) => p.role === role));
    }
    for (const o of ['n', 's', 'w', 'e'] as const) {
      const row = (list: Pin[]) =>
        list.filter((p) => !p.role && p.o === o).sort((p, q) => p.at[acrossOf(o)] - q.at[acrossOf(o)]);
      const [from, to] = [row(before), row(after)];
      const used = from.filter((p) => wired.has(p.id));
      const lone = from.length === 1 ? from[0] : from.length !== to.length && used.length === 1 ? used[0] : null;
      // One line into a load with several pins goes to the middle one, and
      // back. A switch with several poles begins with the first.
      if (lone && !next.series && !old.series) pair([lone], [to[(to.length - 1) >> 1]].filter(Boolean));
      else pair(from, to);
    }
    const kept = [...pins.keys()].filter((p) => wired.has(p)).length;
    const score = kept * 100 + pins.size * 2 - (turn ? 1 : 0);
    if (!best || score > best.score) best = { pins, placement, score };
  }
  const { pins, placement } = best!;
  // The uppermost pin that has a counterpart stays exactly where it is, one
  // with a wire first: the rows and the straight wires above it stay so.
  const order = (p: Pin) => (wired.has(p.id) ? 0 : 1e9) + (p.role ? 1e8 : 0) + p.at[1] * 1000 + p.at[0];
  const anchor = before.filter((p) => pins.has(p.id)).sort((p, q) => order(p) - order(q))[0];
  if (!anchor) return { pins, placement };
  const to = pins.get(anchor.id)!;
  const by: Pt = [anchor.at[0] - to.at[0], anchor.at[1] - to.at[1]];
  return { pins, placement: { ...placement, at: [placement.at[0] + by[0], placement.at[1] + by[1]] } };
}

export interface KindChange {
  diagram: DiagramFile;
  /** Wires that end free now. */
  loose: number;
  /** Wires taken away: the new symbol stands where they were. */
  removed: number;
  /** Ratings the new type does not have. */
  dropped: string[];
}

/** How far a loose end stays off the symbol. */
const OFF = 20;

const wiredPins = (d: DiagramFile, id: ElementId) =>
  new Set((d.wires ?? []).flatMap((w) => w.ends).filter((e) => endOwner(e) === id).map((e) => e.slice(id.length + 1)));

/** How many wires would come loose. */
export function looseWires(d: DiagramFile, m: InternalModel, id: ElementId, kind: string): number {
  const old = m.elements.get(id)?.libraryDef;
  const next = m.library.get(kind);
  if (!old || !next || !m.layout.has(id)) return 0;
  const { pins } = matchPins(m, id, old, next, wiredPins(d, id));
  return (d.wires ?? []).filter((w) => w.ends.some((e) => endOwner(e) === id && !pins.has(e.slice(id.length + 1)))).length;
}

/** Ratings that go by a name other types use for something else: a current
 *  transformer's ratio and class are not those of a voltage or a power one. */
const OF_ITS_OWN: Readonly<Record<string, readonly string[]>> = { ct: ['ratio', 'accuracy'] };
const sameRating = (name: string, from: string, to: string) =>
  from === to || (!OF_ITS_OWN[from]?.includes(name) && !OF_ITS_OWN[to]?.includes(name));

/**
 * `v`, a value of `was`, as the new type stores it: 0.015 MW is 15 kW, never
 * 0.015 of them. Undefined when it cannot say the same there. A supply gives
 * its voltage as text, which is read only when it names its unit.
 */
function carried(v: ParamValue, was: LibraryParamField, is: LibraryParamField): ParamValue | undefined {
  if (is.options && !is.options.includes(String(v))) return undefined;
  const read = (text: string) => {
    const r = readPowerInput(text, was.unit ?? '', is.unit ?? '');
    return r && 'value' in r ? r.value : undefined;
  };
  if (is.type === was.type) {
    if (is.unit === was.unit) return v;
    if (!was.unit || !is.unit || !sameQuantity(was.unit, is.unit)) return undefined;
    return typeof v === 'number' ? convertPower(v, was.unit, is.unit) : read(String(v));
  }
  if (is.name !== 'Un') return undefined;
  if (is.type === 'number') return typeof v === 'string' && splitUnit(v)[1] ? read(v) : undefined;
  return typeof v === 'number' ? formatParamValueAuto(v, was.unit) : v;
}

export function withKind(d: DiagramFile, m: InternalModel, id: ElementId, kind: string): KindChange | null {
  const old = m.elements.get(id)?.libraryDef;
  const next = m.library.get(kind);
  if (!old || !next || !m.layout.has(id)) return null;
  const { pins, placement } = matchPins(m, id, old, next, wiredPins(d, id));
  let doc = keepPlaces(d, m);

  // A loose end has to be clear of the new symbol, its leads included.
  const inPlace: DiagramFile = {
    ...doc,
    elements: doc.elements.map((e) => (e.id === id ? { id, kind } : e)),
    layout: { ...doc.layout, [id]: placement },
    wires: undefined,
  };
  let body: ReturnType<typeof targetBox> | undefined;
  let loose = 0;
  let removed = 0;
  const freeEnds = new Map<string, string>();
  const wires: Wire[] = [];
  for (const w of doc.wires ?? []) {
    const k = endOwner(w.ends[0]) === id ? 0 : endOwner(w.ends[1]) === id ? 1 : null;
    if (k === null) {
      wires.push(w);
      continue;
    }
    const pin = w.ends[k].slice(id.length + 1);
    const to = pins.get(pin);
    const ends = [...w.ends] as [WireEnd, WireEnd];
    if (to) ends[k] = `${id}.${to.id}` as TerminalRef;
    else {
      const from = m.terminals.get(w.ends[k] as TerminalRef);
      const other = w.ends[1 - k];
      const far = m.terminals.get(other as TerminalRef)?.world ?? m.junctions.get(other)?.world;
      const room = from && far ? Math.hypot(far[0] - from.world[0], far[1] - from.world[1]) : Infinity;
      // Pin on pin: there is no wire to see, and nothing to leave behind.
      if (!from || room < 1) {
        removed++;
        continue;
      }
      let joint = freeEnds.get(pin);
      if (!joint) {
        const [vx, vy] = orientationVec(from.orientation);
        body ??= targetBox(compile(inPlace), id);
        const inside = body
          ? Math.max(0, vx > 0 ? body.maxX - from.world[0] : vx < 0 ? from.world[0] - body.minX : vy > 0 ? body.maxY - from.world[1] : from.world[1] - body.minY)
          : 0;
        const off = Math.min(inside + OFF, room - 10);
        // The new symbol takes all the room the wire had.
        if (off < inside + 5) {
          removed++;
          continue;
        }
        joint = newJunctionId(doc);
        doc = {
          ...doc,
          junctions: [...(doc.junctions ?? []), { id: joint, layout: { at: [from.world[0] + vx * off, from.world[1] + vy * off] } }],
        };
        freeEnds.set(pin, joint);
      }
      ends[k] = joint;
      loose++;
    }
    if (ends[0] === w.ends[0] && ends[1] === w.ends[1]) wires.push(w);
    else wires.push({ ...w, id: wireIdFromEnds(...ends), ends });
  }

  const dropped: string[] = [];
  const elements = doc.elements.map((e): Element => {
    if (e.id !== id) return e;
    const { state, params, labelParams: _listed, autoParams: _auto, pinLabels, ...rest } = e;
    // Still worked out, where the new type has the param.
    const auto = autoParamsOf(e).filter((name) => next.params?.some((p) => p.name === name));
    const keptParams: [string, ParamValue][] = [];
    const listed: string[] = [];
    let unlisted = false;
    for (const [name, v] of Object.entries(params ?? {})) {
      const was = old.params?.find((p) => p.name === name);
      const is = next.params?.find((p) => p.name === name);
      if (givenParam(params, name) === undefined) continue;
      const printed = !!was && isParamPrinted(was, e);
      // In the file, but nobody has seen it on the drawing.
      const hidden = !was || (was.showOnCanvas === 'listed' && !printed);
      // Something the user added, not a rating of the old type, stays.
      const to = !was ? v : is && sameRating(name, e.kind, kind) ? carried(v, was, is) : undefined;
      if (to === undefined || (hidden && is?.showOnCanvas === true)) {
        dropped.push(name);
        continue;
      }
      keptParams.push([name, to]);
      if (is?.showOnCanvas !== 'listed') {
        if (is && to === v && e.labelParams?.includes(name)) listed.push(name);
        continue;
      }
      if (printed) listed.push(name);
      else unlisted = true;
    }
    const keptState = Object.entries(state ?? {}).filter(([name]) => {
      const [was, is] = [old.state, next.state].map((l) => l?.find((s) => s.name === name));
      return was && is && was.type === is.type;
    });
    const labels = Object.entries(pinLabels ?? {}).flatMap(([pin, label]) => {
      const to = pins.get(pin);
      return to ? [[to.id, label] as const] : [];
    });
    return {
      ...rest,
      kind,
      ...(keptParams.length ? { params: Object.fromEntries(keptParams) } : {}),
      ...(auto.length ? { autoParams: auto } : {}),
      ...(listed.length || unlisted ? { labelParams: listed } : {}),
      ...(keptState.length ? { state: Object.fromEntries(keptState) } : {}),
      ...(labels.length ? { pinLabels: Object.fromEntries(labels) } : {}),
    };
  });
  const { rot, mirror, scale } = placement;
  return {
    diagram: {
      ...doc,
      elements,
      ...(doc.wires ? { wires } : {}),
      layout: {
        ...doc.layout,
        [id]: {
          at: placement.at,
          ...(rot ? { rot } : {}),
          ...(mirror ? { mirror } : {}),
          ...(scale && scale !== 1 ? { scale } : {}),
        },
      },
    },
    loose,
    removed,
    dropped,
  };
}
