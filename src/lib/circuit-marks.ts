/**
 * The marks a circuit diagram (`diagramType: 'circuit'`) draws on top of the
 * plain geometry — computed once here so the canvas, the SVG/PNG/PDF export
 * and the DXF writer can't disagree about where they go:
 *
 *   - pin designations (A1/A2, 13/14, 1/2…) beside each terminal;
 *   - solder dots at device pins and bus taps where 3+ conductors meet;
 *   - the dash pattern of the yellow stripes on a green-yellow (PE) wire;
 *   - the names of the supply rails (named buses: L, N, +24V, 0V…).
 *
 * On a single-line document the functions return nothing, which keeps those
 * drawings rendering and exporting exactly as before. The one exception is
 * `placeBusNames`, for busbars created with their name shown.
 */

import type { InternalModel } from '../compiler/internal-model';
import { targetBox } from '../health/present';
import { pinLabelOf } from '../model/diagram-type';
import type { Bus, DiagramColor, DiagramType, LabelMode, LibraryParamField, Orientation, TerminalRef } from '../model';
import { elementLabelBoxes, labelBlockWidth } from './element-labels';
import { paramLines } from './param-labels';

type Pt = [number, number];

// ---- Pin designations -------------------------------------------------------

/** Pin designations are set smaller than device tags: they are secondary
 *  information that sits right against the drawing. */
export const PIN_LABEL_SCALE = 0.8;
/** Clearance between the pin lead and the text beside it. 4, not 2: the
 *  switching marks at a lead's end (breaker ×, disconnector ○, contactor
 *  hook) reach ~3 units beside it, and 2 put the digits on top of them. */
const PIN_SIDE_GAP = 4;
/** How far inside the terminal point the text starts, so it sits beside the
 *  symbol's own lead and never on the wire that leaves the terminal. */
const PIN_END_GAP = 2.5;
/** Cap height as a share of the font size — designations are digits and
 *  capitals, so this is where the top of the glyphs is. */
const CAP_HEIGHT = 0.72;

export function pinLabelFontSize(labelFontSize: number): number {
  return round(labelFontSize * PIN_LABEL_SCALE);
}

export interface PlacedPinLabel {
  ref: TerminalRef;
  text: string;
  /** Baseline anchor in world coordinates. */
  x: number;
  y: number;
  anchor: 'start' | 'end';
}

/**
 * Where one designation goes, from the terminal's WORLD point and exit
 * direction — so the text is upright whatever the element's rotate / mirror.
 *
 * The text always sits on the inner side of the terminal point (between it
 * and the symbol body), where only the symbol's own lead runs: the wire
 * leaves in the exit direction, so the text can never land on it. Vertical
 * leads take the text on their left — IEC drawings put contact and coil
 * numbers there, and the device tag conventionally sits on the right.
 * Horizontal leads take it above.
 */
export function placePinLabel(
  world: Pt,
  orientation: Orientation,
  fontSize: number,
): { x: number; y: number; anchor: 'start' | 'end' } {
  const [px, py] = world;
  switch (orientation) {
    case 'n':
      return { x: round(px - PIN_SIDE_GAP), y: round(py + PIN_END_GAP + CAP_HEIGHT * fontSize), anchor: 'end' };
    case 's':
      return { x: round(px - PIN_SIDE_GAP), y: round(py - PIN_END_GAP), anchor: 'end' };
    case 'e':
      return { x: round(px - PIN_END_GAP), y: round(py - PIN_SIDE_GAP), anchor: 'end' };
    case 'w':
      return { x: round(px + PIN_END_GAP), y: round(py - PIN_SIDE_GAP), anchor: 'start' };
  }
}

/**
 * Every pin designation of a circuit diagram, placed. Empty for single-line
 * documents. `skip` lets the canvas leave out elements a live viewer hides.
 */
export function placePinLabels(
  model: InternalModel,
  labelFontSize: number,
  skip?: (elementId: string) => boolean,
): PlacedPinLabel[] {
  if (model.diagramType !== 'circuit') return [];
  const fs = pinLabelFontSize(labelFontSize);
  const out: PlacedPinLabel[] = [];
  for (const re of model.elements.values()) {
    const lib = re.libraryDef;
    if (!lib || !model.layout.has(re.element.id)) continue;
    if (skip?.(re.element.id)) continue;
    for (const lt of lib.terminals) {
      const text = pinLabelOf(re.element, lib, lt.id)?.trim();
      if (!text) continue;
      const ref = `${re.element.id}.${lt.id}` as TerminalRef;
      const term = model.terminals.get(ref);
      if (!term) continue;
      out.push({ ref, text, ...placePinLabel(term.world, term.orientation, fs) });
    }
    // PE / N pins print their designation only once wired: unwired, they are
    // not on the drawing at all (see `LibraryEntry.auxTerminals`).
    for (const at of lib.auxTerminals ?? []) {
      const ref = `${re.element.id}.${at.id}` as TerminalRef;
      if (!model.terminalToNode.has(ref)) continue;
      const own = re.element.pinLabels?.[at.id];
      const text = (own !== undefined ? own : at.label ?? '').trim();
      const term = model.terminals.get(ref);
      if (!text || !term) continue;
      out.push({ ref, text, ...placePinLabel(term.world, term.orientation, fs) });
    }
  }
  return out;
}

// ---- Rail names ----------------------------------------------------------------

/** Clearance between a rail's start and its name (past the round cap). */
const BUS_NAME_GAP = 5;
/** Baseline offset that centres capitals/digits on the rail's axis. */
const BUS_NAME_CENTRE = 0.36;

export interface PlacedBusName {
  busId: string;
  text: string;
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  color?: DiagramColor;
}

/**
 * The names printed beside buses.
 *
 * Circuit diagram: every named bus, just outside the start of the rail: left
 * of a horizontal rail (vertically centred on it), above a vertical one. The
 * buses ARE the supply rails there, and an unnamed-looking rail tells the
 * electrician nothing. Multi-line names use their first line.
 *
 * Single-line diagram: the buses that ask for it (`Bus.showName`), name and
 * rated voltage, along the start of the bar on whichever side is free (see
 * `placeBarName`).
 *
 * Same type size as element labels; the bus's own ink, as a wire label takes
 * its wire's (both name a potential).
 */
export function placeBusNames(
  model: InternalModel,
  labelFontSize: number,
  mode: LabelMode = 'all',
): PlacedBusName[] {
  const circuit = model.diagramType === 'circuit';
  const out: PlacedBusName[] = [];
  for (const { bus, geometry } of model.buses.values()) {
    if (circuit ? bus.showName === false : !bus.showName) continue;
    const name = bus.name?.split('\n')[0]?.trim() ?? '';
    const text = circuit ? name : barText(name, mode === 'all' ? bus : undefined, barFields(model));
    if (!text) continue;
    const color = bus.color && bus.color !== 'default' ? { color: bus.color } : {};
    const base = busNameBase(model, bus.id, labelFontSize)!;
    const off = bus.labelOffset;
    const spot = off
      ? { x: round(base.x + off[0]), y: round(base.y + off[1]), anchor: base.anchor }
      : circuit
        ? base
        : placeBarName(model, geometry, text, labelFontSize);
    out.push({ busId: bus.id, text, ...spot, ...color });
  }
  return out;
}

type Spot = Pick<PlacedBusName, 'x' | 'y' | 'anchor'>;

/** The spot `Bus.labelOffset` is measured from: the first choice, whether or
 *  not something is in the way there. */
export function busNameBase(model: InternalModel, busId: string, fs: number): Spot | null {
  const g = model.buses.get(busId)?.geometry;
  if (!g) return null;
  if (model.diagramType !== 'circuit') {
    const { x, y, anchor } = barSpots(g, fs)[0];
    return { x: round(x), y: round(y), anchor };
  }
  const half = g.span / 2;
  return g.axis === 'x'
    ? { x: round(g.at[0] - half - BUS_NAME_GAP), y: round(g.at[1] + BUS_NAME_CENTRE * fs), anchor: 'end' }
    : { x: round(g.at[0]), y: round(g.at[1] - half - BUS_NAME_GAP), anchor: 'middle' };
}

/**
 * A number with a voltage unit: "10 kV", "10-kV", "480VAC", "0,4 кВ", "400 В",
 * "10千伏". Not a power ("100 kVA", "100 кВА"), and not the Russian word "в"
 * ("секция 2 в щите"): a Cyrillic volt is always a capital.
 */
const SAYS_VOLTAGE =
  /\p{Nd}[\s\p{Pd}]*(?:(?:[kKmM]?[vV](?:[aAdD][cC])?|[kK]ilo[vV]olts?|[vV]olts?|[кКмМ]?В|вольт|киловольт)(?!\p{L})|千?伏|کیلوولت|كيلوفولت|ولت|فولت|וולט|קילוולט|ק"ו)/u;

/** A number of amps: "400 A", "2500A". Not "65 kA", not "10 AWG". */
const SAYS_CURRENT = /\p{Nd}[\s\p{Pd}]*[aA](?:mps?)?(?![\p{L}\p{Nd}])/u;

const barFields = (model: InternalModel) => model.library.get('busbar')?.params ?? [];

/** "Bus A · 10kV · 2500A"; the voltage and the current are left out when the
 *  name says one already. `bus` undefined: the name alone. */
function barText(name: string, bus: Bus | undefined, fields: LibraryParamField[]): string {
  const Un = bus?.params?.Un;
  const said = (p: LibraryParamField) =>
    p.name === 'Un' ? !(typeof Un === 'number' && Un > 0) || SAYS_VOLTAGE.test(name) : p.name === 'In' && SAYS_CURRENT.test(name);
  const ratings = bus ? paramLines(fields.filter((p) => !said(p)), bus) : [];
  return [name, ...ratings].filter(Boolean).join(' · ');
}

/** Ink extent of one placed name, for framing an export. */
export function busNameBox(n: PlacedBusName, fontSize: number): { x0: number; x1: number; y0: number; y1: number } {
  const w = labelBlockWidth([n.text], fontSize);
  const x0 = n.anchor === 'end' ? n.x - w : n.anchor === 'middle' ? n.x - w / 2 : n.x;
  return { x0, x1: x0 + w, y0: n.y - fontSize, y1: n.y };
}

/**
 * Where a busbar's name goes on a single-line diagram: above the start of the
 * bar, where incoming feeders rarely are; below it, or above or below its far
 * end, when a wire, a device or a label is in the way; off its start when the
 * bar is crowded all round.
 */
function placeBarName(
  model: InternalModel,
  g: { axis: 'x' | 'y'; at: [number, number]; span: number },
  text: string,
  fs: number,
): Spot {
  const spots = barSpots(g, fs);
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = [];
  for (const r of model.wireRenders.values()) {
    for (let i = 0; i < r.path.length - 1; i++) {
      const [a, b] = [r.path[i], r.path[i + 1]];
      taken.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]) });
    }
  }
  for (const id of model.elements.keys()) {
    const b = targetBox(model, id);
    if (b) taken.push({ x0: b.minX, x1: b.maxX, y0: b.minY, y1: b.maxY });
  }
  for (const l of elementLabelBoxes(model, { labelFontSize: fs }).values()) {
    taken.push({ x0: l.x1, x1: l.x2, y0: l.y1, y1: l.y2 });
  }
  const free = spots.find((s) => {
    const b = busNameBox({ busId: '', text, ...s }, fs);
    return !taken.some((t) => t.x0 < b.x1 + 1 && t.x1 > b.x0 - 1 && t.y0 < b.y1 && t.y1 > b.y0);
  });
  const s = free ?? spots[0];
  return { x: round(s.x), y: round(s.y), anchor: s.anchor };
}

/** The places a bar's name may take, best first. */
function barSpots(g: { axis: 'x' | 'y'; at: [number, number]; span: number }, fs: number): Spot[] {
  const [cx, cy] = g.at;
  const half = g.span / 2;
  const up = cy - BUS_NAME_GAP;
  const down = cy + BUS_NAME_GAP + CAP_HEIGHT * fs;
  return g.axis === 'x'
    ? [
        { x: cx - half, y: up, anchor: 'start' },
        { x: cx - half, y: down, anchor: 'start' },
        { x: cx + half, y: up, anchor: 'end' },
        { x: cx + half, y: down, anchor: 'end' },
        { x: cx - half - BUS_NAME_GAP, y: cy + BUS_NAME_CENTRE * fs, anchor: 'end' },
      ]
    : [
        { x: cx, y: cy - half - BUS_NAME_GAP, anchor: 'middle' },
        { x: cx + BUS_NAME_GAP, y: cy - half + CAP_HEIGHT * fs, anchor: 'start' },
        { x: cx - BUS_NAME_GAP, y: cy - half + CAP_HEIGHT * fs, anchor: 'end' },
        { x: cx, y: cy + half + BUS_NAME_GAP + CAP_HEIGHT * fs, anchor: 'middle' },
      ];
}

// ---- Solder dots --------------------------------------------------------------

/**
 * Solder dots a circuit diagram needs IN ADDITION to junction dots (which
 * every diagram already draws where 3+ wires meet at a junction).
 *
 * A dot belongs wherever 3+ conductors meet. Counted at each wire end:
 *   - every wire ending at the point: 1;
 *   - a device terminal at the point: 1 (its lead) — so two wires on one pin
 *     (a T at the pin) get a dot, one wire does not;
 *   - a bus passing through the point: 2, or 1 at the bus's very end — so a
 *     tap off a rail gets a dot and a wire meeting the rail's end (a corner)
 *     does not.
 * Junction points are left to the junction layer, so nothing is dotted twice.
 * Empty for single-line documents.
 */
export function circuitSolderDots(model: InternalModel): Pt[] {
  if (model.diagramType !== 'circuit') return [];
  const key = (p: readonly number[]) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

  const wireEnds = new Map<string, { at: Pt; n: number }>();
  for (const r of model.wireRenders.values()) {
    if (r.path.length < 2) continue;
    for (const p of [r.path[0], r.path[r.path.length - 1]]) {
      const k = key(p);
      const cur = wireEnds.get(k);
      if (cur) cur.n++;
      else wireEnds.set(k, { at: [p[0], p[1]], n: 1 });
    }
  }
  if (wireEnds.size === 0) return [];

  const junctionAt = new Set<string>();
  for (const rj of model.junctions.values()) junctionAt.add(key(rj.world));
  const terminalsAt = new Map<string, number>();
  for (const t of model.terminals.values()) {
    const k = key(t.world);
    terminalsAt.set(k, (terminalsAt.get(k) ?? 0) + 1);
  }

  const out: Pt[] = [];
  for (const [k, { at, n }] of wireEnds) {
    if (junctionAt.has(k)) continue;
    let count = n + (terminalsAt.get(k) ?? 0);
    for (const { geometry } of model.buses.values()) {
      count += busConductorsAt(geometry, at);
      if (count >= 3) break;
    }
    if (count >= 3) out.push(at);
  }
  return out;
}

/** 2 where the point is on a bus's run, 1 at either end of it, else 0. */
function busConductorsAt(
  g: { at: [number, number]; span: number; axis: 'x' | 'y' },
  p: Pt,
): number {
  const EPS = 0.01;
  const half = g.span / 2;
  const along = g.axis === 'x' ? p[0] - g.at[0] : p[1] - g.at[1];
  const across = g.axis === 'x' ? p[1] - g.at[1] : p[0] - g.at[0];
  if (Math.abs(across) > EPS || Math.abs(along) > half + EPS) return 0;
  return Math.abs(Math.abs(along) - half) <= EPS ? 1 : 2;
}

// ---- Rails --------------------------------------------------------------------

/**
 * Stroke width of a bus, in world units. On a single-line diagram a bus is a
 * busbar and reads as one (3, heavier than a wire). On a circuit diagram the
 * same object is a supply rail — L / N, +24V / 0V, L1 L2 L3 N PE — which is
 * drawn as an ordinary conductor, so it takes the wire weight (1). The canvas
 * and every exporter read this, so screen and paper agree.
 */
export function busStrokeWidth(diagramType: DiagramType): number {
  return diagramType === 'circuit' ? 1 : 3;
}

// ---- PE stripes ---------------------------------------------------------------

/** Dash / gap length of the yellow stripes on a green-yellow wire. The
 *  canvas, the SVG export and the DXF dashes all use this one pattern. */
export const PE_STRIPE_DASH = 4;
export const PE_STRIPE_DASHARRAY = `${PE_STRIPE_DASH} ${PE_STRIPE_DASH}`;

/**
 * The stripes of a green-yellow wire as explicit segments — for writers with
 * no dash pattern of their own (DXF R12 without a linetype table). Same phase
 * as SVG's `stroke-dasharray`: on from the first point, continuous around
 * corners.
 */
export function stripeSegments(path: readonly (readonly [number, number])[], dash = PE_STRIPE_DASH): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  let pos = 0; // distance along the whole polyline
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    const at = (d: number): Pt => [
      round(a[0] + ((b[0] - a[0]) * d) / len),
      round(a[1] + ((b[1] - a[1]) * d) / len),
    ];
    let d = 0;
    while (d < len - 1e-9) {
      const phase = (pos + d) % (2 * dash);
      const on = phase < dash;
      const step = Math.min(len - d, (on ? dash : 2 * dash) - phase);
      if (on && step > 1e-9) out.push([at(d), at(d + step)]);
      d += step;
    }
    pos += len;
  }
  return out;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Radius of a connection dot in the exports. */
export const CONNECTION_DOT_R = 3.5;

/**
 * Whether a junction with this many conductors on it is drawn as a dot, on the
 * canvas and in every export: where 3+ meet, and where there is none at all
 * (somebody put it there, and no line says so). A corner, a pass-through or
 * the loose end of a wire gets none.
 */
export const showsDot = (degree: number): boolean => degree >= 3 || degree === 0;

/**
 * Every connection dot an export draws, for all formats: the junctions that
 * show one, and on circuit diagrams the T at a pin and the tap off a bus.
 */
export function connectionDots(model: InternalModel): { id?: string; at: readonly [number, number] }[] {
  const junctions = [...model.junctions.values()].filter((j) => showsDot(j.degree));
  return [
    ...junctions.map((j) => ({ id: j.junction.id, at: j.world })),
    ...circuitSolderDots(model).map((at) => ({ at })),
  ];
}
