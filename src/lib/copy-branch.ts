/**
 * One more like the one beside it, where nothing is sized: a panel of a
 * high-voltage board, a string on an inverter or a DC busbar. The gear, the way
 * it is drawn and its wires are taken over. A panel leaves its ratings behind,
 * for they are another transformer's or another feeder's; a string keeps
 * them, for strings on one inverter are alike.
 */

import type { InternalModel, ResolvedPlacement } from '../compiler/internal-model';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import { sheetContentArea, sheetIndexAt, type DiagramFile, type Element, type Orientation, type Placement, type TerminalRef, type Wire } from '../model';
import { withCopies, type ClipboardData } from '../store/copies';
import { endOwner } from '../store/group-move';
import { newElementId, wireIdFromEnds } from '../store/id-allocator';
import { keepPlaces } from '../store/keep-places';
import { branchesOf, isConsumer, type Branch, type Pt } from './circuit-branches';
import { firstLabel, barOf, box, columnOf, findRoom, meet, obstaclesOf, symbolBox, withBusSpan, type Box } from './circuit-edit';
import { elementLabelBoxes } from './element-labels';
import { deviceOf, shownName } from './circuit-list';
import { isContinuation } from './kind-families';

export interface Planned {
  diagram: DiagramFile;
  ids: string[];
  /** With the ratings of what it is copied from. */
  copied?: true;
  /** How far from that it stands. */
  by?: Pt;
}
export type NoPlan = { error: 'no-bus' | 'no-room' };

/** A branch that can be copied, by what stands at its end. */
export interface PanelChoice {
  /** Library id of that; null: only the switch. */
  end: string | null;
  /** The device of the branch it is copied from, as it is on the drawing. */
  like: string;
  branch: Branch;
}

const kindOf = (m: InternalModel, id: string) => m.elements.get(id)?.element.kind ?? '';
const categoryOf = (m: InternalModel, id: string) => m.elements.get(id)?.libraryDef?.category ?? '';
const isTransformer = (m: InternalModel, id: string) => categoryOf(m, id) === 'transformer';

/** The members of a branch up to its transformer: what is behind it belongs to
 *  another board. */
function ownPart(d: DiagramFile, m: InternalModel, b: Branch): string[] {
  const wires = (d.wires ?? []).filter((w) => b.wireIds.includes(w.id));
  const from = wires.flatMap((w) => (w.ends.includes(b.busId) ? w.ends.filter((e) => e !== b.busId).map(endOwner) : []));
  const seen = new Set(from);
  for (const id of seen) {
    if (isTransformer(m, id)) continue;
    for (const w of wires) {
      const [p, q] = w.ends.map(endOwner);
      if (p === id && !m.buses.has(q)) seen.add(q);
      if (q === id && !m.buses.has(p)) seen.add(p);
    }
  }
  return [...seen].filter((id) => b.here.has(id) && (m.elements.has(id) || m.junctions.has(id)));
}

const endOf = (m: InternalModel, ids: readonly string[]): string | undefined =>
  ids.find((id) => isTransformer(m, id)) ??
  ids.find((id) => isConsumer(m, id)) ??
  ids.find((id) => isContinuation(kindOf(m, id)) || categoryOf(m, id) === 'renewable' || categoryOf(m, id) === 'storage');

/** The panels of a busbar one can have another of: the last of each sort, what
 *  it has most of first. */
export function panelChoices(d: DiagramFile, m: InternalModel, busId: string): PanelChoice[] {
  const out = new Map<string, PanelChoice>();
  const count = new Map<string, number>();
  let any: PanelChoice | undefined;
  for (const branch of branchesOf(d, m).get(busId) ?? []) {
    const ids = ownPart(d, m, branch);
    const device = deviceOf(m, ids);
    const end = endOf(m, ids);
    if (device) any = { end: null, like: shownName(device), branch };
    if (!end) continue;
    const kind = kindOf(m, end);
    out.delete(kind);
    count.set(kind, (count.get(kind) ?? 0) + 1);
    out.set(kind, { end: kind, like: shownName(device ?? m.elements.get(end)!.element), branch });
  }
  const sorts = [...out.values()].reverse().sort((a, b) => count.get(b.end!)! - count.get(a.end!)!);
  return [...sorts, ...(any ? [any] : [])];
}

function clipOf(d: DiagramFile, m: InternalModel, ids: readonly string[], keepRatings: boolean): ClipboardData {
  const own = new Set(ids);
  const placements: Record<string, Placement> = {};
  for (const id of ids) {
    const at = m.layout.get(id);
    if (at) placements[id] = { at: at.at, ...(at.rot ? { rot: at.rot } : {}), ...(at.mirror ? { mirror: true } : {}), ...(at.scale && at.scale !== 1 ? { scale: at.scale } : {}) };
  }
  return {
    elements: d.elements.filter((e) => own.has(e.id)).map((e) => bare(e, keepRatings)),
    buses: [],
    junctions: (d.junctions ?? []).filter((j) => own.has(j.id)).map((j) => ({ ...j, layout: { at: m.junctions.get(j.id)?.world ?? j.layout!.at } })),
    placements,
    busLayouts: {},
    wires: (d.wires ?? [])
      .filter((w) => w.ends.every((e) => own.has(endOwner(e))))
      .map((w) => (keepRatings ? w : bareWire(w))),
    annotations: [],
  };
}

/** The device without what is only true of the one it is copied from. */
function bare(e: Element, keepRatings: boolean): Element {
  const { fedFrom: _fed, labelPlace: _place, note: _note, ...rest } = e;
  if (keepRatings) return rest;
  const { params, state: _state, autoParams: _auto, labelParams: _listed, name, ...kept } = rest;
  const poles = params?.poles;
  // "AH3 630 A": the number goes on, the rating stays behind.
  // A name without a number is that of one place only: "To substation B".
  const own = name && /\d/.test(name) && !/\d\D+\d/.test(name) ? name : /^\s*(-?\p{L}[\p{L}\s.-]*?\d+)(?![\p{L}\d.,/])/u.exec(name ?? '')?.[1];
  return { ...kept, ...(own ? { name: own } : {}), ...(poles !== undefined ? { params: { poles } } : {}) };
}

/** "2 号变压器", "2nd transformer": numbers in front, which copies do not
 *  count on by themselves. */
function numberedOn(d: DiagramFile, copies: readonly Element[]): Element[] {
  const shown = new Set(d.elements.map((e) => e.name?.trim()));
  return copies.map((e) => {
    const [, n, rest] = /^\s*(\d+)(\D+)$/.exec(e.name ?? '') ?? [];
    if (!n) return e;
    let k = Number(n) + 1;
    while (shown.has(`${k}${rest}`.trim())) k++;
    return { ...e, name: `${k}${rest}` };
  });
}

function bareWire(w: Wire): Wire {
  const { params: _params, label: _label, labelParams: _listed, autoParams: _auto, cablePlace: _place, ...rest } = w;
  return rest;
}

/** New breakers and fuses beside ones without a name have one of their own. */
function withSwitchNames(m: InternalModel, before: DiagramFile, after: DiagramFile, ids: readonly string[]): DiagramFile {
  let now = { ...before, elements: [...before.elements] };
  const own = new Set(ids);
  const elements = after.elements.map((e) => {
    if (!own.has(e.id) || e.name?.trim() || !/breaker|fuse|^mcb/.test(e.kind)) return e;
    const next = { ...e, name: firstLabel(now, m).text };
    now = { ...now, elements: [...now.elements, next] };
    return next;
  });
  return now.elements.length === before.elements.length ? after : { ...after, elements };
}

/** Copies that kept a name which is not a number to count on: "Rooftop PV 6.5
 *  kWp" becomes "Rooftop PV 2 6.5 kWp". No two of a drawing are called the same. */
function withOwnNames(before: DiagramFile, after: DiagramFile, ids: readonly string[]): DiagramFile {
  const taken = new Set(before.elements.flatMap((e) => e.name?.trim() || []));
  const own = new Set(ids);
  return {
    ...after,
    elements: after.elements.map((e) => {
      const name = e.name?.trim();
      if (!name || !own.has(e.id)) return e;
      const [, front, rating] = /^(.*?\S)(\s+\d[\d.,]*\s*(?:[kM]?(?:Wp?|VA|Wh)|k?[AV])(?!\p{L}).*)$/u.exec(name) ?? [undefined, name, ''];
      const [, called, number] = /^(.*?)(\d+)$/.exec(front!) ?? [undefined, `${front} `, '1'];
      let next = name;
      for (let n = Number(number) + 1; taken.has(next); n++) next = `${called}${n}${rating}`;
      taken.add(next);
      return next === name ? e : { ...e, name: next };
    }),
  };
}

/** The names and ratings printed beside these. */
function namesOf(d: DiagramFile, m: InternalModel, ids: readonly string[]): Box[] {
  const all = elementLabelBoxes(m, { labelMode: d.meta?.labelMode, labelFontSize: d.meta?.labelFontSize, sheets: d.sheets });
  return ids.flatMap((id) => all.get(id) ?? []);
}

const boxesOf = (m: InternalModel, ids: readonly string[]): Box[] =>
  ids.flatMap((id) => {
    const [lib, at] = [m.elements.get(id)?.libraryDef, m.layout.get(id)];
    if (lib && at) return [symbolBox(lib, at)];
    const j = m.junctions.get(id)?.world;
    return j ? [box([j[0], j[1]], [j[0], j[1]], 3)] : [];
  });

/** `choice` once more on its busbar, at the end or in a place that is free. */
export function planPanel(diagram: DiagramFile, m: InternalModel, busId: string, choice: PanelChoice, keepRatings = false): Planned | NoPlan {
  if (!m.buses.has(busId)) return { error: 'no-bus' };
  const d = keepPlaces(diagram, m);
  const bar = barOf(m, busId);
  const { branch } = choice;
  let ids = ownPart(d, m, branch);
  if (choice.end === null) {
    const device = deviceOf(m, ids)?.id;
    ids = ids.filter((id) => id === device);
  }
  const taps = (d.wires ?? []).filter((w) => w.ends.includes(busId) && w.ends.some((e) => ids.includes(endOwner(e))));
  if (!ids.length || !taps.length) return { error: 'no-bus' };
  const from = columnOf(m, bar, branch);
  const row = (branchesOf(diagram, m).get(busId) ?? []).filter((b) => b.side === branch.side);
  const boxes = [...boxesOf(m, ids), ...namesOf(d, m, ids)];
  const room = findRoom(d, m, bar, row.map((b) => columnOf(m, bar, b)).sort((a, b) => a - b), (pos) =>
    boxes.map((b) => moved(b, bar.k === 0 ? [pos - from, 0] : [0, pos - from])),
  );
  if (!room) return { error: 'no-room' };
  const by: Pt = bar.k === 0 ? [room.pos - from, 0] : [0, room.pos - from];
  const clip = clipOf(d, m, ids, keepRatings);
  if (!keepRatings) clip.elements = numberedOn(d, clip.elements);
  const made = withCopies(withBusSpan(d, bar, room.lo, room.hi), clip, by, taps.map(bareWire));
  const fresh = ids.map((id) => made.ids.get(id)!);
  return { diagram: withSwitchNames(m, d, withOwnNames(d, made.diagram, fresh), fresh), ids: fresh, ...(keepRatings ? { copied: true } : {}) };
}

const moved = (b: Box, [x, y]: Pt): Box => ({ x1: b.x1 + x, y1: b.y1 + y, x2: b.x2 + x, y2: b.y2 + y });

// ── strings on the DC side of a converter ───────────────────────────────

/** DC inputs a string or a battery goes to. */
const INPUTS: Readonly<Record<string, readonly string[]>> = {
  inverter: ['t_dc'],
  mppt: ['t_pv'],
  'dc-combiner': ['t_s1', 't_s2', 't_s3', 't_s4'],
};

export const DC_SOURCES = ['pv', 'battery', 'dc-combiner'] as const;
export type DcSource = (typeof DC_SOURCES)[number];

/** Where the next string of a converter goes to. */
export interface DcInput {
  converter: string;
  pin: TerminalRef;
  at: Pt;
  facing: Orientation;
  /** Members of the string that is there already, to copy. */
  like: string[];
}

/** The converters of a drawing that take a string. One whose input goes to a
 *  busbar gets its strings there. */
export function dcInputs(d: DiagramFile, m: InternalModel): DcInput[] {
  const out: DcInput[] = [];
  for (const [id, { element }] of m.elements) {
    const pins = (INPUTS[element.kind] ?? []).flatMap((p) => m.terminals.get(`${id}.${p}` as TerminalRef) ?? []);
    if (!pins.length) continue;
    const wired = (ref: string) => (d.wires ?? []).some((w) => w.ends.includes(ref));
    const parts = pins.map((p) => (wired(p.ref) ? partOn(d, m, p.ref) : undefined));
    if (parts.some((x) => x === null)) continue;
    const free = pins.findIndex((p) => !wired(p.ref));
    // Several strings on one input, as in the symbol of an inverter.
    if (free < 0 && pins.length > 1) continue;
    const pin = pins[Math.max(free, 0)];
    const like = parts.filter((x): x is string[] => !!x?.some((e) => kindOf(m, e) === 'pv')).at(-1);
    out.push({ converter: id, pin: pin.ref, at: [pin.world[0], pin.world[1]], facing: pin.orientation, like: like ?? parts.find((x) => x) ?? [] });
  }
  return out;
}

/** What hangs on a pin; of several strings on it, the last. Null when that
 *  leads to a busbar or on to another converter. */
function partOn(d: DiagramFile, m: InternalModel, pin: string): string[] | null {
  const converter = endOwner(pin);
  let last: string[] = [];
  for (const first of d.wires ?? []) {
    const other = first.ends[0] === pin ? first.ends[1] : first.ends[1] === pin ? first.ends[0] : undefined;
    if (other === undefined) continue;
    const seen = new Set([endOwner(other)]);
    for (const id of seen) {
      if (m.buses.has(id) || INPUTS[kindOf(m, id)]?.includes('t_dc')) return null;
      for (const w of d.wires ?? []) {
        const [p, q] = w.ends.map(endOwner);
        if (p === converter || q === converter) continue;
        if (p === id) seen.add(q);
        if (q === id) seen.add(p);
      }
    }
    last = [...seen];
  }
  return last;
}

const TURNS = [0, 90, 180, 270] as const;
const OPPOSITE: Record<Orientation, Orientation> = { n: 's', s: 'n', e: 'w', w: 'e' };
const OUT: Record<Orientation, Pt> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

/** A string, battery or combiner on a DC input: like the string there is, or
 *  with an isolator between. */
export function planDcSource(diagram: DiagramFile, m: InternalModel, input: DcInput, source: DcSource): Planned | NoPlan {
  const d = keepPlaces(diagram, m);
  const out = OUT[input.facing];
  const aside: Pt = out[0] === 0 ? [1, 0] : [0, 1];
  const copy = input.like.length > 0 && input.like.some((id) => kindOf(m, id) === source);
  const ids = copy ? input.like : [];
  const parts = copy ? [] : freshParts(d, m, input, source);
  const boxes = copy ? [...boxesOf(m, ids), ...namesOf(d, m, ids)] : parts.map((p) => symbolBox(p.lib, p.place));
  if (!boxes.length) return { error: 'no-room' };
  const sheet = d.sheets?.[sheetIndexAt(d.sheets, input.at)];
  const paper = sheet && sheetContentArea(sheet);
  const mine = new Set([input.converter]);
  const { texts } = obstaclesOf(d, m);
  const others = boxesOf(m, [...m.elements.keys()].filter((id) => !mine.has(id)));
  for (const b of m.buses.keys()) {
    const o = barOf(m, b);
    others.push(o.k === 0 ? box([o.lo, o.line], [o.hi, o.line], 3) : box([o.line, o.lo], [o.line, o.hi], 3));
  }
  const free = (by: Pt) =>
    boxes.every((b) => {
      const at = moved(b, by);
      if (paper && !(at.x1 >= paper.x && at.x2 <= paper.x + paper.w && at.y1 >= paper.y && at.y2 <= paper.y + paper.h)) return false;
      if (texts.some((o) => meet(at, o))) return false;
      return !others.some((o) => meet(at, { x1: o.x1 - 6, y1: o.y1 - 6, x2: o.x2 + 6, y2: o.y2 + 6 }));
    });
  const by = Array.from({ length: 61 }, (_, i): Pt => [aside[0] * i * 10, aside[1] * i * 10])
    .flatMap((p): Pt[] => (p[0] || p[1] ? [p, [-p[0], -p[1]]] : [p]))
    .find((p) => (!copy || p[0] !== 0 || p[1] !== 0) && free(p));
  if (!by) return { error: 'no-room' };

  if (copy) {
    const taps = (d.wires ?? []).filter((w) => w.ends.some((e) => endOwner(e) === input.converter) && w.ends.some((e) => ids.includes(endOwner(e)))).slice(-1);
    // To the free input, where it has one of its own.
    const wires = taps.map((w): Wire => ({ ...bareWire(w), ends: w.ends.map((e) => (endOwner(e) === input.converter ? input.pin : e)) as Wire['ends'] }));
    const made = withCopies(d, clipOf(d, m, ids, true), by, wires);
    const fresh = ids.map((id) => made.ids.get(id)!);
    return { diagram: withSwitchNames(m, d, withOwnNames(d, made.diagram, fresh), fresh), ids: fresh, copied: true, by };
  }
  const elements = [...d.elements];
  const layout = { ...d.layout };
  const names: string[] = [];
  for (const p of parts) {
    const id = newElementId({ ...d, elements }, p.lib.id);
    names.push(id);
    elements.push({ id, kind: p.lib.id });
    layout[id] = { at: [p.place.at[0] + by[0], p.place.at[1] + by[1]], ...(p.place.rot ? { rot: p.place.rot } : {}) };
  }
  const wires: Wire[] = [...(d.wires ?? [])];
  let end: string = input.pin;
  parts.forEach((p, i) => {
    const ends: Wire['ends'] = [end as TerminalRef, `${names[i]}.${p.near}` as TerminalRef];
    wires.push({ id: wireIdFromEnds(...ends), ends });
    end = `${names[i]}.${p.far}`;
  });
  return { diagram: { ...d, elements, wires, layout }, ids: names };
}

const LEAD = 30;

/** The devices of a first string, one behind the other, away from the pin. */
function freshParts(_d: DiagramFile, m: InternalModel, input: DcInput, source: DcSource) {
  const kinds: [kind: string, near: string, far: string][] = [
    ...(source === 'dc-combiner' ? [] : [['dc-disconnector', 't2', 't1'] as [string, string, string]]),
    source === 'pv' ? ['pv', 't_dc', 't_dc'] : source === 'battery' ? ['battery', 't_left', 't_right'] : ['dc-combiner', 't_dc', 't_s1'],
  ];
  const out = OUT[input.facing];
  let from: Pt = [input.at[0] + out[0] * LEAD, input.at[1] + out[1] * LEAD];
  return kinds.map(([kind, near, far]) => {
    const lib = m.library.get(kind)!;
    const pin = (id: string) => lib.terminals.find((t) => t.id === id)!;
    const rot = TURNS.find((r) => transformOrientation(pin(near).orientation, { at: [0, 0], rot: r, mirror: false }) === OPPOSITE[input.facing])!;
    const turned = { at: [0, 0] as Pt, rot, mirror: false };
    const off = transformPoint([pin(near).x, pin(near).y], turned);
    const place: ResolvedPlacement = { ...turned, at: [from[0] - off[0], from[1] - off[1]] };
    const next = transformPoint([pin(far).x, pin(far).y], place);
    from = [next[0] + out[0] * LEAD, next[1] + out[1] * LEAD];
    return { lib, near, far, place };
  });
}
