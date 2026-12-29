/**
 * Who works whom on a circuit diagram: every device that has contacts (a coil,
 * a timer, an overload relay, a push-button), where each of its contacts is
 * drawn, on which numbers, what it is there for, and which are still free.
 *
 * The pieces of a device share one tag and nothing else ties them together. So
 * where one tag stands for two devices, nobody can say whose a contact is, and
 * nothing is said (`clash`).
 *
 * What a contact is for is read from the circuit and only where the circuit
 * leaves no other reading; everything else stays "a contact" (`use` null).
 * How many contacts a device has is known when somebody entered it, on the
 * device or on another of the same type.
 */

import type { InternalModel } from '../compiler/internal-model';
import { targetBox } from '../health/present';
import { isActuatedTag, normalizeTag, OPERATED_KINDS, OPERATOR_KINDS } from '../health/roles';
import { pinLabelOf } from '../model/diagram-type';
import { sheetIndexAt, type Sheet } from '../model/sheet';
import type { Element, ElementId, NodeId, TerminalRef, WireEnd } from '../model/types';
import { isContinuation } from './kind-families';

export type ContactForm = 'no' | 'nc' | 'co' | 'main';
/** Self-holding, interlock, signal. */
export type ContactUse = 'hold' | 'interlock' | 'signal';

export interface DeviceContact {
  id: ElementId;
  kind: string;
  form: ContactForm;
  /** "13-14", "11-12-14", "1-2 3-4 5-6"; empty when hidden. */
  pins: string;
  /** Sheet number from 1; null off every sheet, or without sheets. */
  sheet: number | null;
  /** Column on its sheet, from 1 (`DrawingGrid`). */
  column: number | null;
  /** On a ladder: its column is a rung. */
  rung?: true;
  use: ContactUse | null;
  /** The one lamp or horn it switches, by name. */
  feeds?: string;
}

export interface ContactCount {
  no: number;
  nc: number;
  co: number;
}

export interface FreeContact {
  form: Exclude<ContactForm, 'main'>;
  kind: string;
  /** By terminal id; null where no number can be told. */
  pins: Record<string, string> | null;
}

export interface Device {
  /** As written, first line. */
  tag: string;
  key: string;
  family: 'coil' | 'protection' | 'hand';
  /** Its coil, or the symbols of its overload relay. None for a push-button. */
  operators: ElementId[];
  contacts: DeviceContact[];
  /** The tag stands for more than one device: the operators, or for buttons
   *  all pieces. Its contacts then belong to nobody in particular. */
  clash: ElementId[] | null;
  /** The contacts it has, where the drawing says so. */
  has: ContactCount | null;
  /** Contacts drawn, as counted against `has`. */
  drawn: ContactCount;
  /** More are drawn than it has. */
  over: boolean;
  /** Contacts with the terminal numbers of another one. For buttons that is
   *  what `clash` says. */
  doubled: ElementId[];
  /** Not drawn yet. Empty when `has` is not known. */
  free: FreeContact[];
}

// ---- Kinds ------------------------------------------------------------------

const FORM: Readonly<Record<string, ContactForm>> = {
  'make-contact': 'no',
  'break-contact': 'nc',
  'on-delay-make-contact': 'no',
  'on-delay-break-contact': 'nc',
  'off-delay-make-contact': 'no',
  'off-delay-break-contact': 'nc',
  'changeover-contact': 'co',
  'overload-contact-break': 'nc',
  'overload-contact-make': 'no',
  contactor: 'main',
  'contactor-2p': 'main',
  'contactor-3p': 'main',
  'push-button': 'no',
  'push-button-break': 'nc',
  'emergency-stop': 'nc',
  'selector-switch': 'no',
  'limit-switch': 'no',
  'limit-switch-break': 'nc',
  'proximity-switch': 'no',
};

/** Worked by hand or by the machine. Those of one group can be one device. */
const HAND_GROUP: Readonly<Record<string, string>> = {
  'push-button': 'button',
  'push-button-break': 'button',
  'emergency-stop': 'stop',
  'selector-switch': 'selector',
  'limit-switch': 'limit',
  'limit-switch-break': 'limit',
  'proximity-switch': 'proximity',
};

const DEVICE_COILS: ReadonlySet<string> = new Set(['relay-coil', 'time-relay']);
const INDICATORS: ReadonlySet<string> = new Set(['indicator-light', 'bell', 'buzzer', 'siren']);
/** Consumers of a control circuit: current ends here. Any other device may
 *  feed the circuit, for all we know. */
const LOADS: ReadonlySet<string> = new Set([...DEVICE_COILS, ...INDICATORS, 'solenoid-valve']);
/** Let current through in normal service. */
const PASSES: ReadonlySet<string> = new Set(['fuse', 'breaker', 'disconnector', 'thermal-overload']);

export const formOf = (kind: string): ContactForm | undefined => FORM[kind];

/** Whether a kind can be a piece of a device with contacts. */
export const isDevicePiece = (kind: string): boolean => !!FORM[kind] || !!OPERATOR_KINDS[kind];

/** No relay or contactor has more, with every block it takes. */
const MOST_CONTACTS = 20;

const firstLine = (name: string | undefined) => (name ?? '').split(/\r\n|\r|\n/)[0].trim();

// ---- How many contacts --------------------------------------------------------

/**
 * "2NO+2NC", "3NO 1NC", "2CO", "1NO", "2a2b" (NO are a, NC are b), "2S+2Ö",
 * "2NA+2NC", "2NO+2NF", "2常开2常闭", "2开2闭", and the two digits of
 * EN 50005: "22", "31E". Null when it says nothing of the kind. A letter alone
 * counts only together with its other half: "10A" and "5S" are ratings.
 */
export function parseContactCount(value: unknown): ContactCount | null {
  const text = String(value ?? '').normalize('NFKC').trim().toUpperCase();
  const code = /^(\d)(\d)\s*E?$/.exec(text);
  if (code) return { no: Number(code[1]), nc: Number(code[2]), co: 0 };
  const out = { no: 0, nc: 0, co: 0 };
  const re = /(\d{1,2})\s*[X×]?\s*(C\/O|CO|SPDT|NO|NC|NA|NF|НО|НЗ|A(?![A-Z])|B(?![A-Z])|C(?![A-Z])|S(?![A-Z])|Ö|OE|W(?![A-Z])|常开|常闭|转换|开|闭)/g;
  const letters = new Set<string>();
  let words = 0;
  const rest = text.replace(re, (_, n: string, what: string) => {
    if (/^(A|B|C|S|Ö|OE|W)$/.test(what)) letters.add(what === 'OE' ? 'Ö' : what);
    else words++;
    const form = /^(NO|NA|НО|A|S|常开|开)$/.test(what) ? 'no' : /^(NC|NF|НЗ|B|Ö|OE|常闭|闭)$/.test(what) ? 'nc' : 'co';
    out[form] += Number(n);
    return '';
  });
  // Anything else in it means that it says something else.
  if (/[\p{L}\p{N}]/u.test(rest) || out.no + out.nc + out.co > MOST_CONTACTS) return null;
  if (letters.size === 0) return words ? out : null;
  const pair = letters.has('A') && letters.has('B') ? 'ABC' : letters.has('S') && letters.has('Ö') ? 'SÖW' : '';
  return !words && [...letters].every((l) => pair.includes(l)) ? out : null;
}

/** "2NO+1NC", as it is entered. */
export function countText(c: ContactCount): string {
  const parts = (['no', 'nc', 'co'] as const).flatMap((k) => (c[k] > 0 ? [`${c[k]}${k.toUpperCase()}`] : []));
  return parts.join('+') || '0';
}

const typeKey = (e: Element) => String(e.params?.model ?? '').trim().toLowerCase();

/** What the device itself says, else what another of the same type says. */
function countOf(m: InternalModel, operators: readonly Element[]): ContactCount | null {
  for (const e of operators) {
    const own = parseContactCount(e.params?.contacts);
    if (own) return own;
    if (e.params?.contacts) return null;
  }
  const type = operators.map(typeKey).find(Boolean);
  if (!type) return null;
  const told = [...m.elements.values()]
    .filter((r) => OPERATOR_KINDS[r.element.kind] && typeKey(r.element) === type)
    .flatMap((r) => parseContactCount(r.element.params?.contacts) ?? []);
  const same = told.every((c) => c.no === told[0].no && c.nc === told[0].nc && c.co === told[0].co);
  return told.length > 0 && same ? told[0] : null;
}

// ---- Columns ------------------------------------------------------------------

/** Not a current path of their own. */
const NO_COLUMN: ReadonlySet<string> = new Set(['terminal', 'terminal-block', 'earth']);
/** Closer than this is one path, not two. */
const COLUMN_TOL = 20;

export interface PageGrid {
  /** Sheet number, null for what is on no sheet. */
  sheet: number | null;
  /** 'x': current paths side by side, counted from the left. 'y': rungs of a
   *  ladder between two upright rails, counted from the top. */
  axis: 'x' | 'y';
  /** Where each column stands along `axis`; the first is column `before` + 1. */
  at: number[];
  /** One of several circuits above each other on the sheet: how many columns
   *  the ones above have, and from where to where it goes. */
  before?: number;
  band?: readonly [number, number];
}

export interface DrawingGrid {
  pages: PageGrid[];
  of: Map<ElementId, { page: PageGrid; column: number }>;
}

/**
 * The columns contacts are found by. A sheet has no grid of its own, so they
 * are the current paths, as circuit diagrams number them: devices above each
 * other are one, and they count from left to right on each sheet. Two circuits
 * above each other each have their own, the lower one's going on in number.
 */
export function drawingGrid(m: InternalModel, sheets: readonly Sheet[] | undefined): DrawingGrid {
  const byPage = new Map<number, ElementId[]>();
  for (const [id, { element }] of m.elements) {
    const at = m.layout.get(id)?.at;
    if (!at || NO_COLUMN.has(element.kind) || isContinuation(element.kind)) continue;
    const page = sheetIndexAt(sheets, at);
    byPage.set(page, [...(byPage.get(page) ?? []), id]);
  }
  const grid: DrawingGrid = { pages: [], of: new Map() };
  for (const [index, ids] of [...byPage].sort((a, b) => a[0] - b[0])) {
    let level = 0;
    for (const id of ids) {
      const kind = m.elements.get(id)!.element.kind;
      if (!FORM[kind] && !LOADS.has(kind)) continue;
      const pin = m.terminals.get(m.elementToTerminals.get(id)?.[0] as TerminalRef);
      if (pin) level += pin.orientation === 'e' || pin.orientation === 'w' ? 1 : -1;
    }
    const k = level > 0 ? 1 : 0;
    const sheet = index < 0 ? null : index + 1;
    const bands = k ? null : bandsOf(m, ids);
    let before = 0;
    for (const band of bands ?? [null]) {
      const page: PageGrid = { sheet, axis: k ? 'y' : 'x', at: [], ...(band && { before, band }) };
      const sorted = ids
        .filter((id) => !band || (m.layout.get(id)!.at[1] >= band[0] && m.layout.get(id)!.at[1] < band[1]))
        .map((id) => ({ id, v: m.layout.get(id)!.at[k] }))
        .sort((a, b) => a.v - b.v);
      let first = -Infinity;
      for (const { id, v } of sorted) {
        if (v - first >= COLUMN_TOL) {
          first = v;
          page.at.push(v);
        }
        grid.of.set(id, { page, column: before + page.at.length });
      }
      before += page.at.length;
      grid.pages.push(page);
    }
  }
  return grid;
}

/**
 * Where a page falls into circuits one above the other: at a height where
 * nothing is drawn but the supply going by outside, and each side of it has a
 * coil or a lamp of its own. Null for one circuit.
 */
function bandsOf(m: InternalModel, ids: readonly ElementId[]): [number, number][] | null {
  const wired = (id: ElementId) => (m.elementToTerminals.get(id) ?? []).some((r) => isWired(m, r));
  const loads = ids.filter((id) => LOADS.has(m.elements.get(id)!.element.kind) && wired(id)).map((id) => m.layout.get(id)!.at[1]);
  if (loads.length < 2) return null;
  const boxes = ids.flatMap((id) => targetBox(m, id) ?? []);
  const [x0, x1] = [Math.min(...boxes.map((b) => b.minX)), Math.max(...boxes.map((b) => b.maxX))];
  const spans: [number, number][] = boxes.map((b) => [b.minY, b.maxY]);
  for (const { path } of m.wireRenders.values()) {
    for (let i = 1; i < path.length; i++) {
      const [[ax, ay], [bx, by]] = [path[i - 1], path[i]];
      if (Math.max(ax, bx) > x0 && Math.min(ax, bx) < x1) spans.push([Math.min(ay, by), Math.max(ay, by)]);
    }
  }
  for (const { geometry } of m.buses.values()) spans.push([geometry.at[1], geometry.at[1]]);
  spans.sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let start = -Infinity;
  let end = spans[0][1];
  for (const [from, to] of spans) {
    const cut = (end + from) / 2;
    if (from - end >= COLUMN_TOL && loads.some((y) => y > start && y < cut) && loads.some((y) => y > cut)) {
      out.push([start, cut]);
      start = cut;
    }
    end = Math.max(end, to);
  }
  return out.length ? [...out, [start, Infinity]] : null;
}

// ---- The circuit ----------------------------------------------------------------

interface Edge {
  id: ElementId;
  a: NodeId;
  b: NodeId;
  /** What it is when it is a contact; a changeover has one of each. */
  form?: 'no' | 'nc';
  kind: string;
}

interface Load {
  id: ElementId;
  kind: string;
  /** For each side with something in it: every way from there to the supply. */
  sides: Edge[][][];
  /** The same, with those to where the drawing stops. */
  all: Edge[][][];
}

interface Circuits {
  edges: Edge[];
  loads: Load[];
  /** Too much to follow: nothing is said about any contact. */
  lost: boolean;
  net: (end: WireEnd) => NodeId | undefined;
  /** Conductors that go on where nobody can see: to a device that may feed
   *  them or be fed, out of the drawing, or to an end left open. */
  unseen: ReadonlySet<NodeId>;
  supply: ReadonlySet<NodeId>;
}

/** Ends of the search for ways to the supply. */
const MAX_STEPS = 20_000;
/** The name of a potential, on a wire that stands for a rail. */
const RAIL_LABEL = /^(L[123]?|N|PE|PEN|[+-]|[+-]?\s?\d+([.,]\d+)?\s?V(\s?(AC|DC))?)$/i;

/** Something is on the pin, if only a wire that ends in the open. */
function isWired(m: InternalModel, ref: TerminalRef): boolean {
  const n = m.terminalToNode.get(ref);
  return n !== undefined && (m.nodes.get(n)?.terminals.length ?? 0) > 1;
}

function circuitsOf(m: InternalModel): Circuits {
  // Terminals are plain metal: what is on them is one conductor.
  const joined = new Map<NodeId, NodeId>();
  const find = (n: NodeId): NodeId => {
    let r = n;
    while (joined.has(r)) r = joined.get(r)!;
    return r;
  };
  const net = (end: WireEnd) => {
    const n = m.terminalToNode.get(end);
    return n === undefined ? undefined : find(n);
  };
  const pinsOf = (id: ElementId) => (m.elementToTerminals.get(id) ?? []).filter((r) => !m.terminals.get(r)?.role);
  const halves: NodeId[] = [];
  for (const [id, { element, libraryDef }] of m.elements) {
    if (element.kind !== 'terminal' && element.kind !== 'terminal-block') continue;
    const groups = new Map<number, NodeId>();
    const wired = new Map<number, NodeId[]>();
    for (const ref of pinsOf(id)) {
      const n = net(ref);
      if (n === undefined) continue;
      const x = element.kind === 'terminal' ? 0 : (libraryDef?.terminals.find((t) => `${id}.${t.id}` === ref)?.x ?? 0);
      if (isWired(m, ref)) wired.set(x, [...(wired.get(x) ?? []), n]);
      const other = groups.get(x);
      if (other === undefined) groups.set(x, n);
      else if (find(other) !== n) joined.set(n, find(other));
    }
    // Nothing on its other side: the wire that goes there is not drawn.
    for (const on of wired.values()) if (on.length === 1) halves.push(on[0]);
  }
  const supply = new Set<NodeId>();
  const unseen = new Set<NodeId>();
  const feed = (end: WireEnd) => {
    const n = net(end);
    if (n !== undefined) supply.add(n);
  };
  for (const id of m.buses.keys()) feed(id);
  for (const w of m.wireRenders.values()) {
    const n = w.label && RAIL_LABEL.test(w.label.trim()) ? m.wireNodes.get(w.wireId) : undefined;
    if (n) supply.add(find(n));
  }
  const rails = new Set(supply);
  const leave = (n: NodeId) => {
    supply.add(n);
    if (!rails.has(n)) unseen.add(n);
  };
  for (const n of halves) leave(find(n));
  const edges: Edge[] = [];
  /** With a branch that leads to nothing yet. */
  const open = new Set<NodeId>();
  const connectors = new Map<NodeId, number>();
  for (const [id, { element }] of m.elements) {
    const { kind } = element;
    const [t1, t2, t3] = ['t1', 't2', 't3'].map((p) => net(`${id}.${p}` as TerminalRef));
    const add = (a: NodeId | undefined, b: NodeId | undefined, form?: 'no' | 'nc') => {
      const one = a ?? b;
      if (one !== undefined && (a === undefined || b === undefined)) open.add(one);
      if (a !== undefined && b !== undefined && a !== b) edges.push({ id, a, b, kind, ...(form ? { form } : {}) });
    };
    if (kind === 'changeover-contact') {
      // One way of the two is often not used.
      if (isWired(m, `${id}.t1`) || !isWired(m, `${id}.t3`)) add(t2, t1, 'no');
      if (isWired(m, `${id}.t3`) || !isWired(m, `${id}.t1`)) add(t2, t3, 'nc');
    } else if (FORM[kind] && (FORM[kind] !== 'main' || kind === 'contactor')) {
      add(t1, t2, FORM[kind] === 'nc' ? 'nc' : 'no');
    } else if (PASSES.has(kind)) {
      add(t1, t2);
    } else if (isContinuation(kind)) {
      for (const n of new Set(pinsOf(id).map(net))) if (n !== undefined) connectors.set(n, (connectors.get(n) ?? 0) + 1);
    } else if (!LOADS.has(kind) && kind !== 'terminal' && kind !== 'terminal-block') {
      for (const n of pinsOf(id).map(net)) if (n !== undefined) leave(n);
    }
  }
  // The other end of the conductor is not here, so neither is what feeds it.
  for (const [n, count] of connectors) if (count < 2) leave(n);

  const at = new Map<NodeId, Edge[]>();
  for (const e of edges) for (const n of [e.a, e.b]) at.set(n, [...(at.get(n) ?? []), e]);
  // A wire that ends nowhere is no less open than a contact with nothing behind.
  for (const [id, { degree }] of m.junctions) {
    const n = degree === 1 ? net(id) : undefined;
    if (n !== undefined) open.add(n);
  }
  for (const n of open) {
    if (supply.has(n)) open.delete(n);
    else unseen.add(n);
  }

  let steps = 0;
  const loads: Load[] = [];
  for (const [id, { element }] of m.elements) {
    if (!LOADS.has(element.kind)) continue;
    const sides: Edge[][][] = [];
    const all: Edge[][][] = [];
    for (const n of new Set(pinsOf(id).map(net))) {
      if (n === undefined || supply.has(n)) continue;
      const ways: Edge[][] = [];
      const loose: Edge[][] = open.has(n) ? [[]] : [];
      const been = new Set<NodeId>([n]);
      const way: Edge[] = [];
      const go = (here: NodeId) => {
        for (const e of at.get(here) ?? []) {
          if (++steps > MAX_STEPS) return;
          const next = e.a === here ? e.b : e.a;
          if (been.has(next)) continue;
          way.push(e);
          if (supply.has(next)) ways.push([...way]);
          else {
            if (open.has(next)) loose.push([...way]);
            been.add(next);
            go(next);
            been.delete(next);
          }
          way.pop();
        }
      };
      go(n);
      if (!ways.length) continue;
      sides.push(ways);
      all.push([...ways, ...loose]);
    }
    loads.push({ id, kind: element.kind, sides, all });
  }
  return { edges, loads, lost: steps > MAX_STEPS, net, unseen, supply };
}

const inSome = (l: Load, id: ElementId) => l.sides.some((ways) => ways.some((w) => w.some((e) => e.id === id)));
const inAll = (l: Load, id: ElementId) => l.all.some((ways) => ways.every((w) => w.some((e) => e.id === id)));
const across = (a: Edge, b: Edge) => (a.a === b.a && a.b === b.b) || (a.a === b.b && a.b === b.a);

/** The conductors a way out of a load goes over, from the load on. */
function netsOf(way: readonly Edge[], c: Circuits): NodeId[] {
  // Only its end is a supply.
  const last = way[way.length - 1];
  const out = [c.supply.has(last.a) ? last.a : last.b];
  for (const e of [...way].reverse()) out.unshift(e.a === out[0] ? e.b : e.a);
  return out;
}

/**
 * Whether all that a contact switches is on the drawing: from its far side,
 * seen from the supply, no way leads out of sight.
 */
function isKnown(c: Circuits, x: Edge, loads: readonly Load[]): boolean {
  const far = new Set<NodeId>();
  const from = new Set<NodeId>();
  for (const l of loads) {
    for (const way of l.sides.flat()) {
      const i = way.findIndex((e) => e.id === x.id);
      if (i < 0) continue;
      const nets = netsOf(way, c);
      far.add(nets[i]);
      from.add(nets[nets.length - 1]);
    }
  }
  const been = new Set(far);
  for (const n of been) {
    if (from.has(n)) continue;
    if (c.unseen.has(n)) return false;
    if (c.supply.has(n)) continue;
    for (const e of c.edges) {
      if (e.id === x.id || across(e, x)) continue;
      if (e.a === n) been.add(e.b);
      else if (e.b === n) been.add(e.a);
    }
  }
  return true;
}

/**
 * Whether a make contact of its own beside `start` holds the coil in: no way
 * round the two is closed anyway, and the coil hangs on them by itself, not by
 * the contact of a relay that ties it to another circuit.
 */
function canHold(c: Circuits, coil: Load, start: Edge, hand: (id: ElementId) => boolean): boolean {
  const been = new Set<NodeId>([start.a]);
  for (const n of been) {
    for (const e of c.edges) {
      if (e.form === 'no') continue;
      if (e.a === n) been.add(e.b);
      else if (e.b === n) been.add(e.a);
    }
  }
  if (been.has(start.b)) return false;
  return coil.sides.some((ways) =>
    ways.some((way) => {
      const i = way.findIndex((e) => e.id === start.id);
      return i >= 0 && way.slice(0, i).every((t) => !t.form || hand(t.id) || ways.every((w) => w.some((e) => e.id === t.id)));
    }),
  );
}

/** Sets `use` (and `feeds`) on the contacts where the circuit is plain. */
function findUses(m: InternalModel, c: Circuits, devices: readonly Device[]): void {
  if (c.lost) return;
  const coilOf = new Map<string, Load>();
  const deviceOf = new Map<ElementId, Device>();
  const clear = devices.filter((d) => !d.clash);
  for (const d of clear) {
    const coil = d.family === 'coil' ? c.loads.find((l) => l.id === d.operators[0]) : undefined;
    if (coil) coilOf.set(d.key, coil);
    for (const x of d.contacts) deviceOf.set(x.id, d);
  }
  /** At once, not after a time. */
  const breaks = (d: Device) => d.contacts.filter((x) => x.kind === 'break-contact');
  const locks = (x: DeviceContact, by: Device, other: Device) => {
    const coil = coilOf.get(other.key);
    const own = coilOf.get(by.key);
    return !!coil && !!own && inAll(coil, x.id) && !inSome(own, x.id);
  };
  for (const d of clear) {
    if (d.family === 'hand') continue;
    const own = coilOf.get(d.key);
    for (const x of d.contacts) {
      const edge = c.edges.find((e) => e.id === x.id);
      if (!edge) continue;
      // Holds its own coil in: beside a contact that starts it, and nothing
      // beside the two that is closed anyway.
      if (x.kind === 'make-contact' && own && inSome(own, x.id)) {
        const beside = c.edges.filter((e) => e.id !== x.id && across(e, edge));
        const starts = beside.some((e) => e.form === 'no' && deviceOf.get(e.id)?.key !== d.key);
        const hand = (id: ElementId) => deviceOf.get(id)?.family === 'hand';
        if (starts && canHold(c, own, edge, hand) && isKnown(c, edge, [own])) x.use = 'hold';
        continue;
      }
      // Each keeps the other out. One way only is a sequence, or a release.
      if (
        x.kind === 'break-contact' &&
        clear.some((o) => o !== d && o.family === 'coil' && locks(x, d, o) && breaks(o).some((y) => locks(y, o, d)))
      ) {
        x.use = 'interlock';
        continue;
      }
      const fed = c.loads.filter((l) => inSome(l, x.id));
      if (fed.length > 0 && fed.every((l) => INDICATORS.has(l.kind)) && isKnown(c, edge, fed)) {
        x.use = 'signal';
        const name = fed.length === 1 ? firstLine(m.elements.get(fed[0].id)?.element.name) : '';
        if (name) x.feeds = name;
      }
    }
  }
}

// ---- Devices --------------------------------------------------------------------

function pinsText(m: InternalModel, id: ElementId): string {
  const { element, libraryDef } = m.elements.get(id)!;
  const labels = (libraryDef?.terminals ?? []).flatMap((t) => pinLabelOf(element, libraryDef, t.id) ?? []);
  // A changeover is one contact with three pins: "11-12-14".
  if (labels.length === 3) return [...labels].sort().join('-');
  const pairs: string[] = [];
  for (let i = 0; i < labels.length; i += 2) pairs.push(labels.slice(i, i + 2).join('-'));
  return pairs.join(' ');
}

/** "13" → place 1 in the device. */
const placeOf = (pins: string): number | null => {
  const m = /^(\d+)\d(-|$)/.exec(pins);
  return m ? Number(m[1]) : null;
};

const FN = { no: ['3', '4'], nc: ['1', '2'] } as const;

/** Which contacts of the device are not drawn yet, on the numbers they have. */
function freeOf(d: Device, timer: string | null, overload: boolean): FreeContact[] {
  const { has } = d;
  if (!has || d.over) return [];
  const aux = d.contacts.filter((x) => x.form !== 'main');
  const pair = (form: 'no' | 'nc', a: string, b: string): FreeContact => ({
    form,
    kind: overload
      ? form === 'no' ? 'overload-contact-make' : 'overload-contact-break'
      : `${timer ? `${timer}-` : ''}${form === 'no' ? 'make' : 'break'}-contact`,
    pins: { t1: a, t2: b },
  });
  const used = new Set(aux.flatMap((x) => placeOf(x.pins) ?? []));
  if (overload) {
    // 95-96 and 97-98 are the trip contacts of every overload relay.
    const drawn = new Set(aux.map((x) => x.pins));
    return (['nc', 'no'] as const).flatMap((form) => {
      const left = has[form] - d.drawn[form];
      const [a, b] = form === 'nc' ? ['95', '96'] : ['97', '98'];
      return Array.from({ length: Math.max(0, left) }, (_, i) => {
        const free = pair(form, a, b);
        return i === 0 && !drawn.has(`${a}-${b}`) ? free : { ...free, pins: null };
      });
    });
  }
  const spareCo = Math.max(0, has.co - d.drawn.co - Math.max(0, d.drawn.no - has.no) - Math.max(0, d.drawn.nc - has.nc));
  // The order of EN 50012 and EN 50011: a make contact, the break contacts,
  // the other make contacts. 2NO+2NC is 13-14, 21-22, 31-32, 43-44.
  const order: ('no' | 'nc')[] = [
    ...Array<'no'>(Math.min(1, has.no)).fill('no'),
    ...Array<'nc'>(has.nc).fill('nc'),
    ...Array<'no'>(Math.max(0, has.no - 1)).fill('no'),
  ];
  const asOrdered =
    !timer && has.co === 0 && aux.every((x) => {
      const n = placeOf(x.pins);
      return n !== null && order[n - 1] === x.form;
    }) && used.size === aux.length;
  if (asOrdered) {
    return order.flatMap((form, i) => (used.has(i + 1) ? [] : [pair(form, `${i + 1}${FN[form][0]}`, `${i + 1}${FN[form][1]}`)]));
  }
  // Numbered some other way: the next free places.
  const next = (first: number) => {
    let n = first;
    if (used.has(n)) for (n = 1; used.has(n); ) n++;
    used.add(n);
    return n;
  };
  const out: FreeContact[] = [];
  for (const form of ['no', 'nc'] as const) {
    const fn = timer ? (form === 'no' ? ['7', '8'] : ['5', '6']) : FN[form];
    for (let i = d.drawn[form]; i < has[form]; i++) {
      const n = next(timer ? (form === 'no' ? 6 : 5) : form === 'no' ? 1 : 2);
      out.push(pair(form, `${n}${fn[0]}`, `${n}${fn[1]}`));
    }
  }
  for (let i = 0; i < spareCo; i++) {
    const n = next(1);
    out.push({ form: 'co', kind: 'changeover-contact', pins: { t2: `${n}1`, t3: `${n}2`, t1: `${n}4` } });
  }
  return out;
}

/** Contacts drawn, a make and a break on one common pin being a changeover. */
function drawnOf(d: Device): ContactCount {
  const aux = d.contacts.filter((x) => x.form !== 'main');
  const out: ContactCount = { no: 0, nc: 0, co: 0 };
  const byCommon = new Map<string, Set<ContactForm>>();
  for (const x of aux) {
    const common = d.has?.co ? /^(\d+1)-/.exec(x.pins)?.[1] ?? /-(\d+1)$/.exec(x.pins)?.[1] : undefined;
    const met = common ? byCommon.get(common) : undefined;
    if (met && !met.has(x.form)) {
      const [first] = met;
      met.add(x.form);
      if (first !== 'co') {
        out[first as 'no' | 'nc']--;
        out.co++;
      }
      continue;
    }
    if (common) byCommon.set(common, new Set([x.form]));
    out[x.form as 'no' | 'nc' | 'co']++;
  }
  return out;
}

function devicesIn(m: InternalModel, sheets: readonly Sheet[] | undefined): Device[] {
  const byTag = new Map<string, Element[]>();
  for (const { element } of m.elements.values()) {
    if (!isDevicePiece(element.kind)) continue;
    const key = normalizeTag(element.name);
    if (key) byTag.set(key, [...(byTag.get(key) ?? []), element]);
  }
  const grid = drawingGrid(m, sheets);
  const out: Device[] = [];
  for (const [key, all] of byTag) {
    const coils = all.filter((e) => OPERATOR_KINDS[e.kind] === 'coil');
    const relays = all.filter((e) => OPERATOR_KINDS[e.kind] === 'protection');
    const hand = all.filter((e) => HAND_GROUP[e.kind]);
    const operators = [...coils, ...relays];
    const byHand = operators.length === 0 && (hand.length > 0 || isActuatedTag(key));
    if (!operators.length && !byHand) continue;
    const family = coils.length ? 'coil' : 'protection';
    const contacts = all
      // One that only the other family can work is not this device's.
      .filter((e) => FORM[e.kind] && (byHand || !OPERATED_KINDS[e.kind] || OPERATED_KINDS[e.kind].includes(family)))
      .map((e): DeviceContact => {
        const place = grid.of.get(e.id);
        return {
          id: e.id,
          kind: e.kind,
          form: FORM[e.kind],
          pins: pinsText(m, e.id),
          sheet: place?.page.sheet ?? null,
          column: place?.column ?? null,
          ...(place?.page.axis === 'y' && { rung: true as const }),
          use: null,
        };
      })
      .sort((a, b) => Number(b.form === 'main') - Number(a.form === 'main') || a.pins.localeCompare(b.pins, 'en', { numeric: true }));
    // Three single poles of one overload relay are one device.
    let shared = coils.length > 1 || (coils.length > 0 && relays.length > 0) || (operators.length > 0 && hand.length > 0);
    if (byHand) {
      const numbers = contacts.map((x) => x.pins).filter(Boolean);
      shared = new Set(hand.map((e) => HAND_GROUP[e.kind])).size > 1 || new Set(numbers).size < numbers.length;
    }
    const doubled = byHand
      ? []
      : contacts.filter((x) => x.form !== 'main' && x.pins && contacts.some((y) => y !== x && y.form !== 'main' && y.pins === x.pins));
    const d: Device = {
      tag: firstLine((operators[0] ?? all[0]).name),
      key,
      family: byHand ? 'hand' : family,
      operators: operators.map((e) => e.id),
      contacts,
      clash: shared ? (operators.length > 1 ? operators : all).map((e) => e.id) : null,
      has: null,
      drawn: { no: 0, nc: 0, co: 0 },
      over: false,
      doubled: doubled.map((x) => x.id),
      free: [],
    };
    if (!shared && !byHand) d.has = countOf(m, operators);
    d.drawn = drawnOf(d);
    if (d.has) {
      const { has, drawn } = d;
      d.over = Math.max(0, drawn.no - has.no) + Math.max(0, drawn.nc - has.nc) + drawn.co > has.co;
      const timer = operators[0].kind === 'time-relay' ? (contacts.some((x) => x.kind.startsWith('off-')) ? 'off-delay' : 'on-delay') : null;
      d.free = freeOf(d, timer, /overload/.test(operators[0].kind));
    }
    out.push(d);
  }
  return out;
}

interface Found {
  sheets: readonly Sheet[] | undefined;
  devices: Device[];
  byId: Map<ElementId, Device>;
  circuits: Circuits;
}
const found = new WeakMap<InternalModel, Found>();

function look(m: InternalModel, sheets: readonly Sheet[] | undefined): Found {
  const known = found.get(m);
  if (known && known.sheets === sheets) return known;
  const devices = devicesIn(m, sheets);
  const circuits = circuitsOf(m);
  findUses(m, circuits, devices);
  const byId = new Map<ElementId, Device>();
  for (const d of devices) for (const id of [...d.operators, ...d.contacts.map((x) => x.id)]) byId.set(id, d);
  const result = { sheets, devices, byId, circuits };
  found.set(m, result);
  return result;
}

/** Every device with contacts on a circuit diagram; none on a single-line one. */
export function devicesOf(m: InternalModel, sheets?: readonly Sheet[]): readonly Device[] {
  return m.diagramType === 'circuit' ? look(m, sheets).devices : [];
}

/** The device `id` is a piece of. */
export function deviceOf(m: InternalModel, id: ElementId, sheets?: readonly Sheet[]): Device | null {
  return m.diagramType === 'circuit' ? (look(m, sheets).byId.get(id) ?? null) : null;
}

// ---- Self-holding, to be drawn --------------------------------------------------

export interface HoldPlace {
  device: Device;
  /** The start button to go beside, with its pin on the asked conductor and
   *  the one on the other side. */
  button: ElementId;
  near: TerminalRef;
  far: TerminalRef;
}

/** The start buttons on the conductor of `end` that a contact of the coil they
 *  start could go beside: from a pin of a button only that button, else the
 *  ones the wire goes to first. */
export function holdPlaces(m: InternalModel, end: WireEnd | { wire: string }, sheets?: readonly Sheet[]): HoldPlace[] {
  if (m.diagramType !== 'circuit') return [];
  const { circuits: c, devices, byId } = look(m, sheets);
  const node = typeof end === 'string' ? end : m.wireRenders.has(end.wire) ? m.wireNodes.get(end.wire) : undefined;
  const net = typeof end === 'string' ? c.net(end) : node && [...m.terminalToNode].find(([, n]) => n === node)?.[0];
  const here = typeof end === 'string' ? net : net && c.net(net);
  if (here === undefined || c.lost) return [];
  const own = typeof end === 'string' ? c.edges.find((e) => e.kind === 'push-button' && end.startsWith(`${e.id}.`)) : undefined;
  const hand = (id: ElementId) => byId.get(id)?.family === 'hand';
  const out: HoldPlace[] = [];
  for (const e of own ? [own] : c.edges) {
    if (e.kind !== 'push-button' || (e.a !== here && e.b !== here) || byId.get(e.id)?.clash) continue;
    const [near, far]: TerminalRef[] = e.a === here ? [`${e.id}.t1`, `${e.id}.t2`] : [`${e.id}.t2`, `${e.id}.t1`];
    for (const device of devices) {
      if (device.family !== 'coil' || device.clash) continue;
      const coil = c.loads.find((l) => l.id === device.operators[0]);
      if (!coil || !inSome(coil, e.id) || !canHold(c, coil, e, hand)) continue;
      const held = c.edges.some((x) => across(x, e) && x.form === 'no' && byId.get(x.id) === device);
      if (!held) out.push({ device, button: e.id, near, far });
    }
  }
  if (typeof end !== 'string') {
    const path = m.wireRenders.get(end.wire)!.path;
    const on = (p: HoldPlace) => {
      const at = m.terminals.get(p.near)?.world;
      return !!at && [path[0], path[path.length - 1]].some((q) => q && Math.hypot(q[0] - at[0], q[1] - at[1]) < 1);
    };
    return [...out.filter(on), ...out.filter((p) => !on(p))];
  }
  return out;
}

/**
 * The pieces that take a new name together with `id`: all of its device. Only
 * itself where the tag stands for two devices (naming one apart is how that is
 * settled), and where another device already has the new name (it is then a
 * contact put to that device, or a coil the check will ask about).
 */
export function renamedTogether(m: InternalModel, id: ElementId, name: string | undefined, sheets?: readonly Sheet[]): ElementId[] {
  const d = deviceOf(m, id, sheets);
  const key = normalizeTag(name);
  if (!d || d.clash || !key || firstLine(name) === firstLine(m.elements.get(id)?.element.name)) return [id];
  const own = new Set([...d.operators, ...d.contacts.map((x) => x.id)]);
  if ([...m.elements.values()].some(({ element: e }) => !own.has(e.id) && normalizeTag(e.name) === key)) return [id];
  return [...own];
}

/** `name` with its first line, the tag, put in the place of another's. */
export function withTag(old: string | undefined, name: string): string {
  const [, ...rest] = (old ?? '').split(/\r\n|\r|\n/);
  return [firstLine(name), ...rest].join('\n');
}
