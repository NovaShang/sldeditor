/**
 * Will it read on paper?
 *
 * Two things go wrong between the canvas and a printed sheet, and each hides
 * the other. A wide drawing shrunk onto A4 prints its labels at half a
 * millimetre; enlarging the labels to fix that runs them into each other.
 * This is the one place that measures both, for the sheet inspector, and for
 * a host that exports a drawing without sheets (see docs/api.md, "Before you
 * print"):
 *
 *  - `checkPrint`: how tall the labels come out and which of them collide.
 *  - `advisePrint`: the smallest paper, with frame and label size, on which
 *    neither happens. Null when no paper does it: the drawing then needs
 *    several sheets.
 */

import type { InternalModel } from '../compiler/internal-model';
import { targetBox } from '../health/present';
import {
  DEFAULT_LABEL_FONT,
  fitBoxToSheet,
  labelFontForPrint,
  largerPapers,
  legibleLabelFont,
  MM_PER_UNIT,
  PRINT_TEXT_MIN_MM,
  printedMm,
  sheetContentArea,
  sheetMarginMm,
  sheetPrimitives,
  sheetRect,
  UNITS_PER_MM,
  clampSheetScale,
  TITLE_BLOCK_FIELDS,
  type SheetFieldLabels,
  type DiagramFile,
  type PaperId,
  type Sheet,
  type SheetFit,
  type SheetOrientation,
} from '../model';
import { annotationBBox } from './annotation-geom';
import { busNameBox, pinLabelFontSize, placeBusNames, placePinLabels } from './circuit-marks';
import { placeContactIndex } from './contact-index';
import {
  elementLabelBoxes,
  LABEL_FONT_SIZE_MAX,
  labelBlockWidth,
  resolveLabelFontSize,
} from './element-labels';
import { isContinuation } from './kind-families';
import { placeWireTexts, wireTextBox } from './wire-labels';

/** Bounds of what a sheet holds (inside or overlapping it), for fitting;
 *  `null` sheet = everything on the canvas. */
export function sheetContentBox(
  d: DiagramFile,
  internal: InternalModel,
  sheet: Sheet | null,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const r = sheet ? sheetRect(sheet) : null;
  const overlaps = (b: { minX: number; minY: number; maxX: number; maxY: number }) =>
    !r || (b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h);
  let box: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  const add = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
    box = box
      ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }
      : { ...b };
  };
  for (const id of [...internal.elements.keys(), ...internal.buses.keys(), ...internal.junctions.keys()]) {
    const b = targetBox(internal, id);
    if (b && overlaps(b)) add(b);
  }
  // Full annotation extent (a line's points, a table's cells, text width),
  // the same measure the inspector's overflow warning uses — otherwise Fit
  // could leave that warning showing.
  for (const a of d.annotations ?? []) {
    const b = annotationBBox(a);
    if (overlaps(b)) add(b);
  }
  return box;
}

export type WorldBox = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * The printed ink of what a sheet holds — devices and their labels, buses,
 * junctions, wires, wire labels, circuit pin / rail names and annotations —
 * with labels measured at `labelFontSize`; `null` sheet = everything on the
 * canvas. This, not `sheetContentBox`, is what "Fit drawing to sheet" frames:
 * a symbol box leaves out the label, which on the right-most feeder of a
 * one-line sticks out past the symbol by a whole label width.
 */
export function sheetInkBox(
  d: DiagramFile,
  internal: InternalModel,
  sheet: Sheet | null,
  labelFontSize: number,
): WorldBox | null {
  const r = sheet ? sheetRect(sheet) : null;
  const overlaps = (b: WorldBox) =>
    !r || (b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h);
  let box: WorldBox | null = sheetContentBox(d, internal, sheet);
  const add = (b: WorldBox) => {
    box = box
      ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }
      : { ...b };
  };
  const mode = d.meta?.labelMode;
  // A label goes with its device: in when the device is on this sheet.
  for (const [id, l] of elementLabelBoxes(internal, { labelMode: mode, labelFontSize, sheets: d.sheets })) {
    const b = targetBox(internal, id);
    if (b && overlaps(b)) add({ minX: l.x1, minY: l.y1, maxX: l.x2, maxY: l.y2 });
  }
  for (const w of internal.wireRenders.values()) {
    if (w.path.length === 0) continue;
    const xs = w.path.map((p) => p[0]);
    const ys = w.path.map((p) => p[1]);
    const b = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
    if (overlaps(b)) add(b);
  }
  if ((mode ?? 'all') !== 'off') {
    const fs = resolveLabelFontSize(labelFontSize);
    for (const p of placeWireTexts(internal.wireRenders, fs)) {
      if (p.part === 'cable') {
        const c = wireTextBox(p, fs, labelBlockWidth);
        const b = { minX: c.x1, minY: c.y1, maxX: c.x2, maxY: c.y2 };
        if (overlaps(b)) add(b);
        continue;
      }
      const [lx, ly] = p.world;
      const w = labelBlockWidth(p.lines, fs);
      const x0 = p.textAnchor === 'middle' ? lx - w / 2 : lx;
      const b = { minX: x0, minY: ly - fs, maxX: x0 + w, maxY: ly + (p.lines.length - 1) * p.lineHeight };
      if (overlaps(b)) add(b);
    }
    const pinFs = pinLabelFontSize(fs);
    for (const p of placePinLabels(internal, fs)) {
      const w = labelBlockWidth([p.text], pinFs);
      const x0 = p.anchor === 'end' ? p.x - w : p.x;
      const b = { minX: x0, minY: p.y - pinFs, maxX: x0 + w, maxY: p.y };
      if (overlaps(b)) add(b);
    }
    for (const b of placeContactIndex(internal, fs).boxes) if (overlaps(b)) add(b);
    for (const n of placeBusNames(internal, fs)) {
      const { x0, x1, y0, y1 } = busNameBox(n, fs);
      const b = { minX: x0, minY: y0, maxX: x1, maxY: y1 };
      if (overlaps(b)) add(b);
    }
  }
  return box;
}

/**
 * The frame that makes a drawing fill a sheet of `paper`, and with `labels`
 * the label size that prints legibly in it; `null` for an empty drawing.
 *
 * The labels' size in drawing units depends on the scale being chosen and the
 * scale on the labels' extent, so this iterates to the fixed point: the font
 * only ever grows with the scale and the scale with the font, and the font is
 * capped, so it settles in a few rounds.
 */
export function planSheetFit(
  d: DiagramFile,
  internal: InternalModel,
  scope: Sheet | null,
  opts: {
    paper: PaperId;
    orientation: SheetOrientation | 'auto';
    prefer?: SheetOrientation;
    /** Label size to start from, and to stay at without `labels`. */
    labelFontSize: number;
    labels?: boolean;
  },
): (SheetFit & { labelFontSize?: number }) | null {
  const current = opts.labelFontSize;
  let labelFontSize: number | undefined;
  let fit: SheetFit | null = null;
  for (let i = 0; i < 8; i++) {
    const box = sheetInkBox(d, internal, scope, labelFontSize ?? current);
    if (!box || (box.maxX <= box.minX && box.maxY <= box.minY)) return null;
    fit = fitBoxToSheet(box, opts.paper, opts.orientation, opts.prefer);
    const next = opts.labels ? legibleLabelFont(current, fit.scale) : undefined;
    if (next === labelFontSize || (next !== undefined && labelFontSize !== undefined && next <= labelFontSize)) break;
    labelFontSize = next;
  }
  return fit && { ...fit, ...(labelFontSize !== undefined ? { labelFontSize } : {}) };
}

// ── what does not fit ────────────────────────────────────────────────────

/**
 * Slack (world units) before something counts as outside the content area.
 * `fitSheet` rounds the frame's position to whole units, so a drawing it has
 * just fitted can sit half a unit past the edge — the warning must not
 * survive the button that is meant to clear it.
 */
const OVERFLOW_TOLERANCE = 1;

/** Everything with a place of its own: devices, buses, junctions, annotations. */
function* placedBoxes(d: DiagramFile, internal: InternalModel): Generator<[string, WorldBox]> {
  for (const id of [...internal.elements.keys(), ...internal.buses.keys(), ...internal.junctions.keys()]) {
    const b = targetBox(internal, id);
    if (b) yield [id, b];
  }
  for (const a of d.annotations ?? []) yield [a.id, annotationBBox(a)];
}

/**
 * Ids of the devices, buses, junctions and annotations that touch this sheet
 * but are not wholly inside its content area (inside the inner border, above
 * the title-block band) — what would print cut off or under the title block.
 *
 * "Touch" = the box overlaps the sheet's outer border, the same test
 * `fitSheet` uses to decide what to fit, so pressing it clears this list.
 * Things entirely outside the sheet belong to another sheet, or to none.
 */
export function sheetOverflowIds(d: DiagramFile, internal: InternalModel, sheet: Sheet): string[] {
  const r = sheetRect(sheet);
  const a = sheetContentArea(sheet);
  const out: string[] = [];
  for (const [id, b] of placedBoxes(d, internal)) {
    if (!touches(b, r)) continue;
    const within =
      b.minX >= a.x - OVERFLOW_TOLERANCE &&
      b.minY >= a.y - OVERFLOW_TOLERANCE &&
      b.maxX <= a.x + a.w + OVERFLOW_TOLERANCE &&
      b.maxY <= a.y + a.h + OVERFLOW_TOLERANCE;
    if (!within) out.push(id);
  }
  return out;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const touches = (b: WorldBox, r: Rect) => b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h;

/** Where the names of the devices are printed; the same for every sheet. */
export const printedLabels = (d: DiagramFile, internal: InternalModel) =>
  elementLabelBoxes(internal, { labelMode: d.meta?.labelMode, labelFontSize: d.meta?.labelFontSize, sheets: d.sheets });

const NO_LABELS = Object.fromEntries(TITLE_BLOCK_FIELDS.map((f) => [f, ''])) as unknown as SheetFieldLabels;

/**
 * What comes out wrong on this sheet's paper: across the frame line, or behind
 * the title block. Beside the title block there is room, which the band
 * `sheetOverflowIds` keeps free does not count. An arrow to another sheet may
 * stand on the frame line, but not over the edge of the paper.
 */
export function outsideFrame(d: DiagramFile, internal: InternalModel, sheet: Sheet, labels = printedLabels(d, internal)): string[] {
  const { out, onTitle } = frameTrouble(d, internal, sheet, labels);
  return [...out, ...onTitle];
}

/** The same, told apart: over the frame line, and inside it but behind the
 *  title block. */
export function frameTrouble(d: DiagramFile, internal: InternalModel, sheet: Sheet, labels = printedLabels(d, internal)): { out: string[]; onTitle: string[] } {
  const r = sheetRect(sheet);
  const k = UNITS_PER_MM * clampSheetScale(sheet.scale);
  const m = sheetMarginMm(sheet.paper) * k;
  const title = sheetPrimitives(sheet, d.meta?.titleBlock, NO_LABELS, '').titleBlock;
  // Extents of text are estimated, and a symbol has some air in its box.
  const slack = 1.5 * k;
  const out: string[] = [];
  const onTitle: string[] = [];
  for (const [id, own] of placedBoxes(d, internal)) {
    if (!touches(own, r)) continue;
    const l = labels.get(id);
    const b = l ? { minX: Math.min(own.minX, l.x1), minY: Math.min(own.minY, l.y1), maxX: Math.max(own.maxX, l.x2), maxY: Math.max(own.maxY, l.y2) } : own;
    const inset = isContinuation(internal.elements.get(id)?.element.kind ?? '') ? 0 : m;
    const inside =
      b.minX >= r.x + inset - slack && b.minY >= r.y + inset - slack && b.maxX <= r.x + r.w - inset + slack && b.maxY <= r.y + r.h - inset + slack;
    const under = title.w > 0 && b.maxX > title.x + slack && b.minX < title.x + title.w && b.maxY > title.y + slack && b.minY < title.y + title.h;
    if (!inside) out.push(id);
    else if (under) onTitle.push(id);
  }
  return { out, onTitle };
}

/** Devices and busbars that stand on no sheet of a drawing that has sheets:
 *  they are in no PDF of it. */
export function offSheetIds(d: DiagramFile, internal: InternalModel): string[] {
  const sheets = (d.sheets ?? []).map(sheetRect);
  if (!sheets.length) return [];
  return [...internal.elements.keys(), ...internal.buses.keys()].filter((id) => {
    const b = targetBox(internal, id);
    return !!b && !sheets.some((r) => touches(b, r));
  });
}

/** Devices whose printed names stand on each other so that neither is read.
 *  Extents are estimated, so only what overlaps by a good part of a letter
 *  both ways. */
export function overlappingLabels(d: DiagramFile, internal: InternalModel): [string, string][] {
  const fs = resolveLabelFontSize(d.meta?.labelFontSize);
  const boxes = [...elementLabelBoxes(internal, { labelMode: d.meta?.labelMode, labelFontSize: fs, sheets: d.sheets })].sort((a, b) => a[1].x1 - b[1].x1);
  const out: [string, string][] = [];
  for (let i = 0; i < boxes.length; i++) {
    const [id, a] = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j][1].x1 < a.x2 - fs; j++) {
      const b = boxes[j][1];
      if (Math.min(a.x2, b.x2) - b.x1 > fs && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > fs * 0.45) out.push([id, boxes[j][0]]);
    }
  }
  return out;
}

// ── collisions ───────────────────────────────────────────────────────────

/** Ink two blocks may share before they count as colliding, in font sizes:
 *  text extents are estimated, and touching descenders still read. */
const SHARED_INK = 0.15;

const SEP = '\u0000';

/**
 * Pairs of ids whose label text runs into another label or across another
 * device's symbol at `labelFontSize`.
 */
function collisions(d: DiagramFile, internal: InternalModel, labelFontSize: number, scope: Sheet | null): Set<string> {
  const boxes: { id: string; box: WorldBox; label: boolean }[] = [];
  const r = scope ? sheetRect(scope) : null;
  const here = (b: WorldBox | null): b is WorldBox =>
    !!b && (!r || (b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h));
  for (const id of internal.elements.keys()) {
    const b = targetBox(internal, id);
    // A symbol's frame has 2 units of padding; its strokes start inside it.
    if (here(b)) boxes.push({ id, label: false, box: { minX: b.minX + 2, minY: b.minY + 2, maxX: b.maxX - 2, maxY: b.maxY - 2 } });
  }
  const labels = elementLabelBoxes(internal, { labelMode: d.meta?.labelMode, labelFontSize, sheets: d.sheets });
  for (const [id, l] of labels) {
    if (here(targetBox(internal, id))) {
      boxes.push({ id, label: true, box: { minX: l.x1, minY: l.y1, maxX: l.x2, maxY: l.y2 } });
    }
  }
  boxes.sort((a, b) => a.box.minX - b.box.minX);
  const slack = SHARED_INK * labelFontSize;
  const out = new Set<string>();
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].box.minX < a.box.maxX - slack; j++) {
      const b = boxes[j];
      if (a.id === b.id || (!a.label && !b.label)) continue;
      const dx = Math.min(a.box.maxX, b.box.maxX) - b.box.minX;
      const dy = Math.min(a.box.maxY, b.box.maxY) - Math.max(a.box.minY, b.box.minY);
      if (dx > slack && dy > slack) out.add([a.id, b.id].sort().join(SEP));
    }
  }
  return out;
}

export interface PrintCheck {
  /** Printed height of the labels, mm. */
  labelMm: number;
  /** Below what reads on paper (`PRINT_TEXT_MIN_MM`). */
  small: boolean;
  /**
   * Pairs of devices whose labels collide BECAUSE they were enlarged. What
   * already touches at the editor's own size is the drawing's layout, not
   * something printing did, and is not counted.
   */
  overlaps: [string, string][];
}

/**
 * How a drawing comes out on paper when one canvas unit prints as `mmPerUnit`
 * millimetres. On a sheet that is `MM_PER_UNIT / sheet.scale`; for an export
 * that shrinks the whole drawing onto a page, page width / drawing width.
 * With `sheet`, only what stands on it is looked at.
 */
export function checkPrint(
  d: DiagramFile,
  internal: InternalModel,
  mmPerUnit: number,
  sheet: Sheet | null = null,
): PrintCheck {
  return { ...labelHeight(d, internal, mmPerUnit, sheet), overlaps: addedCollisions(d, internal, resolveLabelFontSize(d.meta?.labelFontSize), sheet) };
}

/** The first half of `checkPrint`, which costs next to nothing. */
export function labelHeight(d: DiagramFile, internal: InternalModel, mmPerUnit: number, sheet: Sheet | null = null): Omit<PrintCheck, 'overlaps'> {
  const labelMm = resolveLabelFontSize(d.meta?.labelFontSize) * mmPerUnit;
  // An empty sheet has nothing on it that could be too small.
  const r = sheet ? sheetRect(sheet) : null;
  const labelled =
    d.meta?.labelMode !== 'off' &&
    [...internal.elements.keys()].some((id) => {
      const b = targetBox(internal, id);
      return !r || (!!b && b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h);
    });
  return { labelMm, small: labelled && labelMm < PRINT_TEXT_MIN_MM - 1e-9 };
}

function addedCollisions(d: DiagramFile, internal: InternalModel, font: number, scope: Sheet | null): [string, string][] {
  if (font <= DEFAULT_LABEL_FONT) return [];
  const before = collisions(d, internal, DEFAULT_LABEL_FONT, scope);
  return [...collisions(d, internal, font, scope)]
    .filter((k) => !before.has(k))
    .map((k) => k.split(SEP) as [string, string]);
}

/** Paper, frame and label size for one sheet: see `advisePrint`. */
export interface PrintPlan extends SheetFit {
  paper: PaperId;
  labelFontSize: number;
}

/**
 * The smallest paper from `from` upwards on which the drawing prints with
 * labels that are tall enough and clear of each other. On each paper it tries
 * the recommended height first, then the least that still reads. `sheet`
 * limits it to what stands on that sheet. The papers are those of the series of
 * `from`. Null: not even its largest does it.
 */
export function advisePrint(
  d: DiagramFile,
  internal: InternalModel,
  from: PaperId = 'a4',
  sheet: Sheet | null = null,
): PrintPlan | null {
  for (const paper of largerPapers(from)) {
    const fit = planSheetFit(d, internal, sheet, {
      paper,
      orientation: 'auto',
      prefer: sheet?.orientation,
      labelFontSize: DEFAULT_LABEL_FONT,
      labels: true,
    });
    if (!fit) return null;
    const { labelFontSize: enlarged, ...frame } = fit;
    const least = Math.ceil((PRINT_TEXT_MIN_MM * fit.scale) / MM_PER_UNIT);
    const sizes = enlarged === undefined ? [DEFAULT_LABEL_FONT] : [Math.max(enlarged, labelFontForPrint(fit.scale)), least];
    for (const size of sizes) {
      const font = Math.min(LABEL_FONT_SIZE_MAX, size);
      if (printedMm(font, fit.scale) < PRINT_TEXT_MIN_MM) continue;
      if (addedCollisions(d, internal, font, sheet).length === 0) return { ...frame, paper, labelFontSize: font };
    }
  }
  return null;
}
