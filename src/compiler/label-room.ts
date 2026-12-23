/**
 * Room for text that is new on a drawing. A device that prints one of the
 * later ratings (`labelParams`), and a wire that prints its cable, can have
 * more lines than their usual place holds: the fifth line of a breaker runs
 * into the cable below it.
 *
 * Room is looked for once, when the text is entered (`settleLabels`), and what
 * is found is written to the object (`Element.labelPlace`, `Wire.cablePlace`).
 * From then on the text goes along with its device or wire, and nothing that
 * is moved elsewhere makes it look for another place: a drawing whose texts
 * change sides while something is dragged cannot be worked on. Text the user
 * has put somewhere, and all other text, is left alone altogether.
 *
 * On parallel conductors a text also says which one it is about, by being
 * nearest to it. The name of a wire (L1, L2) therefore never moves, and its
 * cable leaves its place for one reason only, which `compile` sees to at every
 * step of a drag as after it: another conductor has come as near as its own.
 */

import type { CablePlace, DiagramFile, Element, ElementId, Wire, WireId } from '../model';
import { elementLabelBoxes, LABEL_FONT_SIZE, labelLineHeight, labelTextWidth, labelLines, resolveLabelFontSize, type LabelBox } from '../lib/element-labels';
import { givenParam, isParamPrinted } from '../lib/param-labels';
import { placeWireLabels, WIRE_LABEL_OFFSET, wireTextBox, wrapWords, type PlacedWireLabelBlock } from '../lib/wire-labels';
import { busNameBox, pinLabelFontSize, placeBusNames, placePinLabels } from '../lib/circuit-marks';
import { compile } from './compile';
import type { InternalModel, ResolvedElement } from './internal-model';
import { transformPoint } from './transforms';

type Shift = [number, number];

const NO_SHIFT: Shift = [0, 0];
/** Half the width a wire takes up. */
const WIRE = 1.5;
/** How far away something can be and still be in the way of a block. */
const NEAR = 160;

const moved = (b: LabelBox, [dx, dy]: Shift): LabelBox => ({ x1: b.x1 + dx, y1: b.y1 + dy, x2: b.x2 + dx, y2: b.y2 + dy });
const overlap = (a: LabelBox, b: LabelBox): number =>
  Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));

function printsNewParam(re: ResolvedElement): boolean {
  const { element } = re;
  return (
    !!element.labelParams?.length && !element.labelHidden && !element.labelOffset &&
    (re.libraryDef?.params ?? []).some(
      (f) => f.showOnCanvas === 'listed' && isParamPrinted(f, element) && givenParam(element.params, f.name) !== undefined,
    )
  );
}

/** Devices whose label ran into another label or symbol when it grew from the
 *  usual size to `labelFontSize`. What touched before is the drawing's own. */
function crowded(m: InternalModel, d: DiagramFile): Set<ElementId> {
  const { labelMode = 'all', labelFontSize } = d.meta ?? {};
  const fs = resolveLabelFontSize(labelFontSize);
  const out = new Set<ElementId>();
  if (fs <= LABEL_FONT_SIZE) return out;
  const at = (size: number) => elementLabelBoxes(m, { labelMode, labelFontSize: size, sheets: d.sheets });
  const [usual, now] = [at(LABEL_FONT_SIZE), at(fs)];
  const symbols = [...m.elements.keys()].flatMap((id) => {
    const b = symbolBox(m, id);
    return b ? [[id, b] as const] : [];
  });
  /** Ink two texts may share and still read. */
  const slack = 0.15 * fs;
  const meet = (a: LabelBox | undefined, b: LabelBox | undefined) =>
    !!a && !!b && Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > slack && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > slack;
  for (const [id, box] of now) {
    const before = usual.get(id);
    if (
      [...now].some(([o, b]) => o !== id && meet(box, b) && !meet(before, usual.get(o))) ||
      symbols.some(([o, b]) => o !== id && meet(box, b) && !meet(before, b))
    ) {
      out.add(id);
    }
  }
  return out;
}

function symbolBox(m: InternalModel, id: ElementId): LabelBox | null {
  const place = m.layout.get(id);
  const vb = m.elements.get(id)?.libraryDef?.viewBox.trim().split(/\s+/).map(Number);
  if (!place || vb?.length !== 4) return null;
  const [p, q] = [transformPoint([vb[0], vb[1]], place), transformPoint([vb[0] + vb[2], vb[1] + vb[3]], place)];
  return { x1: Math.min(p[0], q[0]), y1: Math.min(p[1], q[1]), x2: Math.max(p[0], q[0]), y2: Math.max(p[1], q[1]) };
}

/** The shift among `tries` that is clear of `others`, or covers least of them;
 *  of two as good, the shorter. None when nothing is better than staying. */
function best(box: LabelBox, tries: () => Shift[], others: readonly LabelBox[]): Shift {
  const [x, y] = [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2];
  const reach = NEAR + Math.max(box.x2 - box.x1, box.y2 - box.y1);
  const near = others.filter((o) => o.x1 < x + reach && o.x2 > x - reach && o.y1 < y + reach && o.y2 > y - reach);
  const covers = (s: Shift) => {
    const b = moved(box, s);
    return near.reduce((sum, o) => sum + overlap(b, o), 0);
  };
  let found = NO_SHIFT;
  let least = covers(NO_SHIFT);
  if (least === 0) return found;
  const sorted = tries().sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  for (const s of sorted) {
    const c = covers(s);
    if (c >= least) continue;
    [found, least] = [s, c];
    if (c === 0) break;
  }
  return found;
}

/** Clear distance from a box to a line that runs along an axis. */
const gap = (a: LabelBox, b: LabelBox): number =>
  Math.hypot(Math.max(0, a.x1 - b.x2, b.x1 - a.x2), Math.max(0, a.y1 - b.y2, b.y1 - a.y2));

type Line = LabelBox & { wire?: string; axis?: 0 | 1 };

/**
 * How well a text reads as belonging to `wire`: 0 clearly, 1 it is the nearest
 * but not by much, from 2 up another conductor is as near or nearer.
 *
 * `along`: the axis of the run whose direction the text has. One that crosses
 * it there may be in the way, but is not what the text is about. Neither is a
 * busbar, which nobody takes for a wire.
 */
function doubt(box: LabelBox, wire: string, lines: readonly Line[], along: 0 | 1 | undefined): number {
  let own = Infinity;
  let other = Infinity;
  let less = Infinity;
  for (const l of lines) {
    const d = gap(box, l);
    if (l.wire === wire) own = Math.min(own, d);
    else if (l.wire === undefined || (along !== undefined && l.axis !== along)) less = Math.min(less, d);
    else other = Math.min(other, d);
  }
  if (own >= other) return 2 + own - other;
  return other < 1.5 * own || less < own ? 1 : 0;
}

/** The words of a cable, a number and its unit being one. */
const cableWords = (text: string) => text.split(/\s+(?!(?:mm²|AWG|kcmil)(?:\s|$))/);

/** Clearance of a cable that runs close along its wire, and of one that has to
 *  fit between the wire and the name beside it. */
const CLOSE = 3;
const TIGHT = 1;
/** Places tried along one stretch of a wire, to either side of its middle. */
const STEPS = 20;

interface Run {
  /** 0 level, 1 upright. */
  axis: 0 | 1;
  at: number;
  lo: number;
  hi: number;
  index: number;
}
const runsOf = (path: readonly [number, number][]): Run[] =>
  path.slice(1).map((b, index) => {
    const a = path[index];
    const axis = Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 0 : 1;
    return { axis, at: a[1 - axis], lo: Math.min(a[axis], b[axis]), hi: Math.max(a[axis], b[axis]), index };
  });
const longest = (runs: readonly Run[]) => runs.reduce((a, b) => (b.hi - b.lo > a.hi - a.lo ? b : a));

const linesOf = (text: string, chars?: number) => (chars ? wrapWords(cableWords(text), chars) : [text]);

/** Where `place` is on this path; null when the wire has no such stretch. */
function placed(place: CablePlace, text: string, path: readonly [number, number][], fs: number): PlacedWireLabelBlock | null {
  const axis = place.anchor === 'middle' && !place.upward ? 0 : 1;
  const runs = runsOf(path).filter((r) => r.axis === axis);
  if (runs.length === 0) return null;
  const run = runs.find((r) => r.index === place.run) ?? longest(runs);
  const lines = linesOf(text, place.chars);
  const lineHeight = labelLineHeight(fs);
  const h = (lines.length - 1) * lineHeight;
  const along = run.lo + place.t * (run.hi - run.lo) + (place.d ?? 0);
  const off = run.at + place.off;
  const rest = { textAnchor: place.anchor, lines, lineHeight };
  if (axis === 0) return { world: [along, place.off < 0 ? off - h : off], ...rest };
  if (place.upward) return { world: [off, along], ...rest, upward: true };
  return { world: [off, along - h / 2 + fs / 3], ...rest };
}

/**
 * The places a cable's text can have on its wire, best first: under the name or
 * where a name would be, elsewhere beside the wire, up along it.
 */
function* cablePlaces(
  text: string,
  path: readonly [number, number][],
  name: PlacedWireLabelBlock | undefined,
  fs: number,
): Generator<CablePlace> {
  if (path.length < 2) return;
  const line = labelLineHeight(fs);
  const off = (WIRE_LABEL_OFFSET * fs) / 7;
  const wraps: (number | undefined)[] = [undefined];
  for (const max of [18, 12, 6]) {
    if (linesOf(text, max).length > linesOf(text, wraps[wraps.length - 1]).length) wraps.push(max);
  }
  const high = (chars?: number) => (linesOf(text, chars).length - 1) * line;
  const wide = (chars?: number) => labelTextWidth(linesOf(text, chars), fs);
  const wrap = (chars?: number) => (chars ? { chars } : {});
  const runs = runsOf(path).sort((a, b) => b.hi - b.lo - (a.hi - a.lo));
  /** Along a run, from its middle outwards, a text of length `len`. */
  function* along({ lo, hi }: Run, len: number): Generator<number> {
    yield 0.5;
    const step = Math.max(line / 2, (hi - lo) / 2 / STEPS);
    for (let d = step; d <= (hi - lo - len) / 2; d += step) yield* [0.5 + d / (hi - lo), 0.5 - d / (hi - lo)];
  }
  if (name?.textAnchor === 'start') {
    const run = runs[0];
    for (const chars of wraps) {
      const middle = name.world[1] + name.lines.length * line + high(chars) / 2 - fs / 3;
      yield { run: run.index, t: 0.5, d: middle - (run.lo + run.hi) / 2, off, anchor: 'start', ...wrap(chars) };
    }
  }
  for (const r of runs) {
    const run = r.index;
    if (r.axis === 1) {
      for (const chars of wraps) {
        for (const t of along(r, high(chars) + fs)) yield { run, t, off, anchor: 'start', ...wrap(chars) };
      }
      continue;
    }
    for (const chars of wraps) {
      const w = wide(chars);
      const at = (t: number, off: number, d = 0): CablePlace => ({ run, t, ...(d ? { d } : {}), off, anchor: 'middle', ...wrap(chars) });
      const below = CLOSE + 0.8 * fs;
      for (const t of along(r, w)) {
        if (!name) yield at(t, -off);
        yield at(t, below);
        yield at(t, -CLOSE - 0.25 * fs);
      }
      // A stretch shorter than the text: past its ends, and a line further off.
      if (r.hi - r.lo >= w) continue;
      for (const [t, d] of [[0.5, 0], [0, w / 2], [1, -w / 2], [0, -w / 2], [1, w / 2]]) {
        for (const up of [0, line, 2 * line]) yield* [at(t, -off - up, d), at(t, below + up, d)];
      }
    }
  }
  for (const r of runs) {
    if (r.axis !== 1) continue;
    for (const t of along(r, wide())) {
      for (const o of [-CLOSE - 0.25 * fs, CLOSE + 0.8 * fs, TIGHT + 0.8 * fs, -TIGHT - 0.2 * fs]) {
        yield { run: r.index, t, off: o, anchor: 'middle', upward: true };
      }
    }
  }
  for (const r of runs) {
    if (r.axis !== 1) continue;
    for (const chars of wraps) {
      for (const t of along(r, high(chars) + fs)) yield { run: r.index, t, off: -off, anchor: 'end', ...wrap(chars) };
    }
  }
}

/** The lines of the drawing: wires, then busbars. */
function conductors(m: InternalModel): Line[] {
  const out: Line[] = [];
  for (const { wireId, path } of m.wireRenders.values()) {
    for (const { axis, at, lo, hi } of runsOf(path)) {
      const [along, across] = [[lo - WIRE, hi + WIRE], [at - WIRE, at + WIRE]];
      const [x, y] = axis === 0 ? [along, across] : [across, along];
      out.push({ wire: wireId, axis, x1: x[0], x2: x[1], y1: y[0], y2: y[1] });
    }
  }
  for (const { geometry: g } of m.buses.values()) {
    const half = g.span / 2;
    out.push(
      g.axis === 'x'
        ? { x1: g.at[0] - half, x2: g.at[0] + half, y1: g.at[1] - 2, y2: g.at[1] + 2 }
        : { x1: g.at[0] - 2, x2: g.at[0] + 2, y1: g.at[1] - half, y2: g.at[1] + half },
    );
  }
  return out;
}

/** Whether something can touch or be nearest to a text on this wire. */
function nearWire(path: readonly [number, number][], text: string, fs: number): (o: LabelBox) => boolean {
  const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
  const reach = 40 + labelTextWidth([text], fs);
  const [x1, x2, y1, y2] = [Math.min(...xs) - reach, Math.max(...xs) + reach, Math.min(...ys) - reach, Math.max(...ys) + reach];
  return (o) => o.x1 < x2 && o.x2 > x1 && o.y1 < y2 && o.y2 > y1;
}

/** Text above or below a level run belongs to that run, as does one that goes
 *  up along an upright one. */
const alongOf = (b: PlacedWireLabelBlock) => (b.upward ? 1 : b.textAnchor === 'middle' ? 0 : undefined);

/** Fill the `cableAt` of the wires: where the document has it, or else in the
 *  first place, unless it would read there as another conductor's. */
export function placeCables(m: InternalModel, diagram: DiagramFile): void {
  const { labelMode = 'all', labelFontSize } = diagram.meta ?? {};
  if (labelMode === 'off' || ![...m.wireRenders.values()].some((r) => r.cable)) return;
  const fs = resolveLabelFontSize(labelFontSize);
  const names = placeWireLabels(m.wireRenders, fs);
  const all = conductors(m);
  const places = new Map(diagram.wires?.map((w) => [w.id, w.cablePlace]));
  const nodes = new Map(diagram.wires?.map((w) => [w.id, m.terminalToNode.get(w.ends[0])]));
  for (const r of m.wireRenders.values()) {
    if (!r.cable) continue;
    // The next piece of the same conductor is no other phase.
    const near = nearWire(r.path, r.cable, fs);
    const node = nodes.get(r.wireId);
    const lines = all.filter((l) => near(l) && (l.wire === undefined || l.wire === r.wireId || nodes.get(l.wire) !== node));
    const reads = (b: PlacedWireLabelBlock) => doubt(wireTextBox(b, fs, labelTextWidth), r.wireId, lines, alongOf(b)) < 2;
    const stored = places.get(r.wireId);
    let cablePlace = stored;
    let cableAt = (stored && placed(stored, r.cable, r.path, fs)) ?? undefined;
    if (!cableAt || !reads(cableAt)) {
      for (const at of cablePlaces(r.cable, r.path, names.get(r.wireId), fs)) {
        const place = rounded(at);
        const b = placed(place, r.cable, r.path, fs)!;
        if (cableAt && !reads(b)) continue;
        [cablePlace, cableAt] = [place, b];
        if (reads(b)) break;
      }
    }
    if (cableAt) m.wireRenders.set(r.wireId, { ...r, cableAt, cablePlace });
  }
}

/** `d` with the cables of its wires where `m` has them. */
export function withCablesOf(m: InternalModel, d: DiagramFile): DiagramFile {
  let changed = false;
  const wires = d.wires?.map((w) => {
    const place = m.wireRenders.get(w.id)?.cablePlace;
    if (!place || place === w.cablePlace) return w;
    changed = true;
    return { ...w, cablePlace: place };
  });
  return changed ? { ...d, wires } : d;
}

/** What a drag showed last: the model it began from, and the one it drew. */
let shown: { base: InternalModel; after: InternalModel } | null = null;
export function dragShowed(base: InternalModel, after: InternalModel): void {
  shown = { base, after };
}

/** `d`, an edit of what `base` is the model of. When it is the drop of the drag
 *  that was just shown, a cable that had to give way on the way stays where it
 *  was seen last. */
export function asShown(base: InternalModel, d: DiagramFile): DiagramFile {
  const was = shown;
  shown = null;
  if (was?.base !== base || was.after === base) return d;
  const same = Object.entries(d.layout ?? {}).every(([id, { at }]) => {
    const p = was.after.layout.get(id)?.at;
    return !p || (Math.abs(p[0] - at[0]) < 1e-6 && Math.abs(p[1] - at[1]) < 1e-6);
  });
  return same ? withCablesOf(was.after, d) : d;
}

/** Finds room for the labels of `devices` and the cables of `wires`, all else
 *  being where it is. A label that is clear where it is stays there.
 *  `devicesOnly`: the cables of `wires` are only taken out of the way. */
function findRoom(
  m: InternalModel,
  diagram: DiagramFile,
  devices: readonly ResolvedElement[],
  wires: ReadonlySet<WireId>,
  devicesOnly = false,
): { labels: Map<ElementId, Shift>; cables: Map<WireId, CablePlace> } {
  const { labelMode = 'all', labelFontSize } = diagram.meta ?? {};
  const fs = resolveLabelFontSize(labelFontSize);
  const line = labelLineHeight(fs);
  const all = conductors(m);
  const symbols = new Map([...m.elements.keys()].flatMap((id) => {
    const b = symbolBox(m, id);
    return b ? [[id, b] as const] : [];
  }));
  const texts = elementLabelBoxes(m, { labelMode, labelFontSize, sheets: diagram.sheets });
  const names = placeWireLabels(m.wireRenders, fs);
  const boxOf = (b: PlacedWireLabelBlock) => wireTextBox(b, fs, labelTextWidth);
  // Text that stays where it is: the names of wires and busbars, pin numbers,
  // and the cables that are not asked about.
  const pinFs = pinLabelFontSize(fs);
  const plainTexts: LabelBox[] = [
    ...[...names.values()].map(boxOf),
    ...[...m.wireRenders.values()].flatMap((r) => (r.cableAt && !wires.has(r.wireId) ? [boxOf(r.cableAt)] : [])),
    ...placeBusNames(m, fs, labelMode).map((n) => {
      const b = busNameBox(n, fs);
      return { x1: b.x0, x2: b.x1, y1: b.y0, y2: b.y1 };
    }),
    ...placePinLabels(m, fs).map((p) => {
      const w = labelTextWidth([p.text], pinFs);
      const x1 = p.anchor === 'end' ? p.x - w : p.x;
      return { x1, x2: x1 + w, y1: p.y - 0.8 * pinFs, y2: p.y + 0.25 * pinFs };
    }),
  ];

  const labels = new Map<ElementId, Shift>();
  /** `cabled`: the text of the cables, once it has its place. */
  const placeDevice = ({ element }: ResolvedElement, cabled: readonly LabelBox[] = []) => {
    const box = texts.get(element.id);
    const own = symbols.get(element.id);
    if (!box || !own) return;
    const others = [...all, ...plainTexts, ...cabled];
    for (const [id, b] of symbols) if (id !== element.id) others.push(b);
    for (const [id, b] of texts) if (id !== element.id) others.push(b);
    const tries = () => {
      const out: Shift[] = [];
      const lines = Math.ceil((box.y2 - box.y1) / line) + 1;
      // On the side it is on, up and down beside the symbol and further out,
      // or on the other side of the symbol.
      const out1 = (box.x1 + box.x2) / 2 >= (own.x1 + own.x2) / 2 ? 1 : -1;
      const over = out1 > 0 ? own.x1 - 4 - box.x2 : own.x2 + 4 - box.x1;
      const xs = [0, 6, 12, 18, 24, 36, 48].map((x) => x * out1).concat(over, over - 6 * out1, over - 12 * out1);
      for (let k = -2 * lines; k <= 2 * lines; k++) {
        const dy = (k * line) / 2;
        if (box.y1 + dy > own.y2 || box.y2 + dy < own.y1) continue;
        for (const dx of xs) out.push([dx, dy]);
      }
      return out;
    };
    const s = best(box, tries, others);
    if (s === NO_SHIFT) return;
    const was = labels.get(element.id) ?? element.labelPlace ?? NO_SHIFT;
    labels.set(element.id, [was[0] + s[0], was[1] + s[1]]);
    texts.set(element.id, moved(box, s));
  };
  for (const re of devices) placeDevice(re);

  // A text next to another reads as one with it, and over it as neither.
  const asText = (b: LabelBox) => ({ x1: b.x1 - 2, x2: b.x2 + 2, y1: b.y1, y2: b.y2, weight: 4 });
  const around: (LabelBox & { weight?: number })[] = [...all, ...symbols.values(), ...[...texts.values(), ...plainTexts].map(asText)];
  const cabled: LabelBox[] = [];
  const cables = new Map<WireId, CablePlace>();
  for (const id of devicesOnly ? [] : wires) {
    const r = m.wireRenders.get(id);
    if (!r?.cable) continue;
    const near = nearWire(r.path, r.cable, fs);
    const lines = all.filter(near);
    const others = around.filter(near).filter((o) => (o as Line).wire !== id);
    // Its own line has to stay visible, but the text may stand close to it.
    for (const l of lines) if (l.wire === id) others.push({ x1: l.x1 + 1, x2: l.x2 - 1, y1: l.y1 + 1, y2: l.y2 - 1 });
    const stored = diagram.wires?.find((w) => w.id === id)?.cablePlace;
    let found: { place: CablePlace; box: LabelBox; doubt: number; covers: number } | null = null;
    const tries = function* () {
      if (stored) yield stored;
      yield* cablePlaces(r.cable!, r.path, names.get(id), fs);
    };
    for (const place of tries()) {
      const at = placed(place, r.cable, r.path, fs);
      if (!at) continue;
      const box = boxOf(at);
      const d = doubt(box, id, lines, alongOf(at));
      // By another conductor is worst, over something next, a bit close last.
      if (found && Math.max(d, 1) > Math.max(found.doubt, 1)) continue;
      const covers = others.reduce((sum, o) => sum + overlap(box, o) * (o.weight ?? 1), 0);
      if (found && Math.max(d, 1) === Math.max(found.doubt, 1) && (covers || d) >= (found.covers || found.doubt)) continue;
      found = { place, box, doubt: d, covers };
      if (d === 0 && covers === 0) break;
    }
    if (!found) continue;
    around.push(asText(found.box));
    cabled.push(found.box);
    cables.set(id, found.place);
  }
  // Where a cable found no room of its own, the name beside it may give way.
  if (cabled.length) for (const re of devices) placeDevice(re, cabled);
  return { labels, cables };
}

const round = (n: number) => Math.round(n * 1000) / 1000;
/** To a thousandth; `t` finer, being multiplied by the length of the run. */
const rounded = (p: CablePlace): CablePlace => ({
  ...p,
  t: Math.round(p.t * 1e5) / 1e5,
  off: round(p.off),
  ...(p.d !== undefined ? { d: round(p.d) } : {}),
});

/**
 * `next`, an edit of `before`, with room found for the text that is new or
 * longer in it. What the edit only moved keeps its text where it was beside
 * it, and so does everything it did not touch. `arranged`: the devices have all
 * been given new places, and so are the labels.
 */
export function settleLabels(
  before: { diagram: DiagramFile; internal: InternalModel },
  next: { diagram: DiagramFile; internal: InternalModel },
  arranged = false,
): { diagram: DiagramFile; internal: InternalModel } {
  const { diagram: d, internal: m } = next;
  const { labelMode = 'all', labelFontSize } = d.meta ?? {};
  const wasMeta = before.diagram.meta;
  if (labelMode === 'off' || (before.internal === m && !arranged)) return next;
  const all = arranged || labelFontSize !== wasMeta?.labelFontSize;

  const old = before.internal;
  const moves = d.elements.some(({ id }) => {
    const [p, q] = [old.layout.get(id)?.at, m.layout.get(id)?.at];
    return p && q && (p[0] !== q[0] || p[1] !== q[1]);
  });
  const text = (re: ResolvedElement | undefined) => (re && labelMode === 'all' ? JSON.stringify([re.element.kind, labelLines(re, 'all')]) : '');
  const pins = (x: InternalModel, id: ElementId) => (x.elementToTerminals.get(id) ?? []).filter((t) => x.terminalToNode.has(t)).join();
  const turned = (id: ElementId) => {
    const [p, q] = [old.layout.get(id), m.layout.get(id)];
    return !!p && !!q && (p.rot !== q.rot || !p.mirror !== !q.mirror || (p.scale ?? 1) !== (q.scale ?? 1));
  };

  // Labels made larger by the user make room for each other.
  const pressed = labelFontSize !== wasMeta?.labelFontSize ? crowded(m, d) : new Set<ElementId>();

  /** Without the place found before: it was beside another shape. */
  const afresh = new Set<ElementId>();
  const devices: ElementId[] = [];
  for (const re of m.elements.values()) {
    const { id } = re.element;
    const was = old.elements.get(id);
    if (labelMode !== 'all' || !printsNewParam(re)) {
      if (re.element.labelOffset || re.element.labelHidden) continue;
      // A place found for its size stays until size, shape or text change it.
      const reshaped = turned(id) || (was && (was.element.kind !== re.element.kind || printsNewParam(was)));
      if (re.element.labelPlace && labelMode === 'all' && (all || reshaped)) afresh.add(id);
      if (pressed.has(id)) devices.push(id);
      continue;
    }
    if (all || turned(id) || (was && was.element.kind !== re.element.kind)) afresh.add(id);
    // A copy brings its place along.
    else if (!was ? re.element.labelPlace : text(was) === text(re) && printsNewParam(was) && (moves || pins(old, id) === pins(m, id))) continue;
    devices.push(id);
  }

  const cableWas = new Map([...old.wireRenders.values()].map((r) => [r.wireId, r.cable]));
  const known = new Set(cableWas.values());
  const wires = new Set<WireId>();
  for (const r of m.wireRenders.values()) {
    if (!r.cable) continue;
    // One that came about by cutting another in two is no new text.
    if (all || (cableWas.has(r.wireId) ? cableWas.get(r.wireId) !== r.cable : !moves || !known.has(r.cable))) wires.add(r.wireId);
  }
  const stale = (w: Wire) => w.cablePlace && ((all && wires.has(w.id)) || !m.wireRenders.get(w.id)?.cable);
  if (devices.length === 0 && wires.size === 0 && afresh.size === 0 && !d.wires?.some(stale)) return next;

  // Look from the usual places, or from where the text is now.
  const drop = <T extends object, K extends keyof T>(o: T, key: K): T => {
    const { [key]: _drop, ...rest } = o;
    return rest as T;
  };
  let start = d;
  if (d.elements.some((e) => e.labelPlace && afresh.has(e.id)) || d.wires?.some(stale)) {
    start = {
      ...d,
      elements: d.elements.map((e) => (e.labelPlace && afresh.has(e.id) ? drop(e, 'labelPlace') : e)),
      ...(d.wires ? { wires: d.wires.map((w) => (stale(w) ? drop(w, 'cablePlace') : w)) } : {}),
    };
  }
  let model = start === d ? m : compile(start);
  const write = (labels: Map<ElementId, Shift>, cables: Map<WireId, CablePlace>) => {
    if (labels.size === 0 && cables.size === 0) return;
    const elements = start.elements.map((e): Element => {
      const s = labels.get(e.id);
      return s ? { ...e, labelPlace: [round(s[0]), round(s[1])] } : e;
    });
    const put = (w: Wire): Wire => {
      const place = cables.get(w.id);
      return place ? { ...w, cablePlace: rounded(place) } : w;
    };
    start = { ...start, elements, ...(start.wires ? { wires: start.wires.map(put) } : {}) };
    model = compile(start);
  };
  const ask = () => devices.map((id) => model.elements.get(id)!);
  // Wires go round a label, so a label that moves can move wires: their text
  // is placed on the lines as they are then.
  if (devices.length) write(findRoom(model, start, ask(), wires, true).labels, new Map());
  if (wires.size) {
    const { labels, cables } = findRoom(model, start, ask(), wires);
    write(labels, cables);
  }
  return { diagram: start, internal: model };
}
