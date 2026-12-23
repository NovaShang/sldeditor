/**
 * Room for text that is new on a drawing. A device that prints one of the
 * later ratings (`labelParams`), and a wire that prints its cable, can have
 * more lines than their usual place holds: the fifth line of a breaker runs
 * into the cable below it. Such a block goes to the nearest place that is
 * clear of wires, symbols and other text.
 *
 * Everything else stays exactly where it always was, a block the user has put
 * somewhere included. The place is worked out with the wires and kept on the
 * model, so canvas and exports agree; it is not stored in the document.
 */

import type { DiagramFile, ElementId } from '../model';
import { elementLabelBoxes, labelLineHeight, labelTextWidth, resolveLabelFontSize, type LabelBox } from '../lib/element-labels';
import { givenParam, isParamPrinted } from '../lib/param-labels';
import { placeWireLabels, WIRE_LABEL_OFFSET, type PlacedWireLabelBlock } from '../lib/wire-labels';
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

/** Fill `m.labelShift` and the `labelShift` of the wires. */
export function findLabelRoom(m: InternalModel, diagram: DiagramFile): void {
  delete m.labelShift;
  const { labelMode = 'all', labelFontSize } = diagram.meta ?? {};
  if (labelMode === 'off') return;
  const devices = labelMode === 'all' ? [...m.elements.values()].filter(printsNewParam) : [];
  const cables = [...m.wireRenders.values()].filter((r) => r.cable);
  if (devices.length === 0 && cables.length === 0) return;

  const fs = resolveLabelFontSize(labelFontSize);
  const line = labelLineHeight(fs);
  const wires: LabelBox[] = [];
  for (const { path } of m.wireRenders.values()) {
    for (let i = 1; i < path.length; i++) {
      const [[ax, ay], [bx, by]] = [path[i - 1], path[i]];
      wires.push({ x1: Math.min(ax, bx) - WIRE, y1: Math.min(ay, by) - WIRE, x2: Math.max(ax, bx) + WIRE, y2: Math.max(ay, by) + WIRE });
    }
  }
  for (const { geometry: g } of m.buses.values()) {
    const half = g.span / 2;
    wires.push(
      g.axis === 'x'
        ? { x1: g.at[0] - half, x2: g.at[0] + half, y1: g.at[1] - 2, y2: g.at[1] + 2 }
        : { x1: g.at[0] - 2, x2: g.at[0] + 2, y1: g.at[1] - half, y2: g.at[1] + half },
    );
  }
  const symbols = new Map([...m.elements.keys()].flatMap((id) => {
    const b = symbolBox(m, id);
    return b ? [[id, b] as const] : [];
  }));
  const texts = elementLabelBoxes(m, { labelMode, labelFontSize, sheets: diagram.sheets });
  const placed = placeWireLabels(m.wireRenders, fs);
  const boxOf = ({ world: [x, y], textAnchor, lines, lineHeight }: PlacedWireLabelBlock): LabelBox => {
    const w = labelTextWidth(lines, fs);
    const x1 = textAnchor === 'middle' ? x - w / 2 : x;
    return { x1, x2: x1 + w, y1: y - 0.8 * fs, y2: y + (lines.length - 1) * lineHeight + 0.25 * fs };
  };
  const wireTexts = new Map([...placed].map(([id, p]) => [id, boxOf(p)]));
  const plainTexts = [...wireTexts].filter(([id]) => !m.wireRenders.get(id)!.cable).map(([, b]) => b);

  const shifts = new Map<ElementId, Shift>();
  /** `cabled`: the text of the cables, once it has its place. */
  const placeDevice = ({ element }: ResolvedElement, cabled: readonly LabelBox[] = []) => {
    const box = texts.get(element.id);
    const own = symbols.get(element.id);
    if (!box || !own) return;
    const others = [...wires, ...plainTexts, ...cabled];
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
    const was = shifts.get(element.id) ?? NO_SHIFT;
    shifts.set(element.id, [was[0] + s[0], was[1] + s[1]]);
    texts.set(element.id, moved(box, s));
  };
  for (const re of devices) placeDevice(re);

  const around = [...wires, ...symbols.values(), ...texts.values(), ...plainTexts];
  const cabled: LabelBox[] = [];
  for (const r of cables) {
    const block = placed.get(r.wireId);
    const box = wireTexts.get(r.wireId);
    if (!block || !box) continue;
    const upright = block.textAnchor === 'start';
    const off = (WIRE_LABEL_OFFSET * fs) / 7;
    const tries = () => {
      const out: Shift[] = [];
      const [cx, cy] = [(box.x1 + box.x2) / 2, (box.y1 + box.y2) / 2];
      const [w, h] = [box.x2 - box.x1, box.y2 - box.y1];
      for (let i = 1; i < r.path.length; i++) {
        const [a, b] = [r.path[i - 1], r.path[i]];
        const k = upright ? 1 : 0;
        // Along every stretch that runs the same way, on either side.
        if (Math.abs(b[1 - k] - a[1 - k]) > 0.5) continue;
        const [lo, hi] = [Math.min(a[k], b[k]), Math.max(a[k], b[k])];
        const half = (upright ? h : w) / 2;
        const sides = upright ? [a[0] + off + w / 2, a[0] - off - w / 2] : [a[1] - off / 2 - h / 2, a[1] + off / 2 + h / 2];
        const mid = (lo + hi) / 2;
        const room = Math.max(line, (hi - lo) / 2 - half);
        // Text wider than the stretch it is on, past either end of it.
        if (!upright && hi - lo < w) {
          for (const at of [lo - w / 2 - 4, hi + w / 2 + 4]) for (const side of sides) out.push([at - cx, side - cy]);
        }
        for (let d = 0; d <= room; d += line / 2) {
          for (const at of d ? [mid - d, mid + d] : [mid]) {
            sides.forEach((side, n) => {
              // Beside a wire there is often a column of names to get past.
              for (const by of upright ? [0, 12, 24, 36] : [0]) {
                out.push(upright ? [side + (n ? -by : by) - cx, at - cy] : [at - cx, side - cy]);
              }
            });
          }
        }
      }
      return out;
    };
    const s = best(box, tries, around);
    const at = moved(box, s);
    around.push(at);
    cabled.push(at);
    if (s !== NO_SHIFT) m.wireRenders.set(r.wireId, { ...r, labelShift: s });
  }
  // Where a cable found no room of its own, the name beside it may give way.
  if (cabled.length) for (const re of devices) placeDevice(re, cabled);
  if (shifts.size) m.labelShift = shifts;
}
