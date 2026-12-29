/**
 * Export the current diagram as an ASCII DXF (AutoCAD R12 / AC1009). Mirrors
 * `export-image.ts` in shape but emits native CAD entities so the output is
 * editable in AutoCAD/LibreCAD/etc.
 *
 * Mapping summary:
 *   <line>          → LINE
 *   <polyline>      → POLYLINE (open)
 *   <polygon>       → POLYLINE (closed)
 *   <rect>          → POLYLINE (closed, 4 corners; rx/ry ignored)
 *   <circle>        → CIRCLE
 *   <ellipse>       → CIRCLE if rx≈ry, else sampled POLYLINE (closed)
 *   <path d="M..A..">→ sampled POLYLINE (open)
 *   <text>          → TEXT
 *   wire route      → POLYLINE (open)
 *   free annotation → TEXT (one per line)
 *   element label   → TEXT (one per line, ID + showOnCanvas params)
 *   wire label      → TEXT (mid-wire, phase designation etc.)
 *   connection dot  → filled donut POLYLINE (layer WIRES)
 *
 * Circuit diagrams only (`diagramType: 'circuit'`):
 *   pin designation → TEXT (layer LABELS, beside each terminal)
 *   rail (bus) name → TEXT (layer LABELS, at the start of the rail)
 *
 *   PE (green-yellow) wire → green POLYLINE + yellow (ACI 2) dash LINEs
 *
 *   drawing sheet   → POLYLINE borders + LINE grid + TEXT (layer SHEETS)
 *
 * With `blocks: true` a symbol is not loose lines but one INSERT of a BLOCK per
 * kind, and its label lines are attributes of that INSERT (NAME, then one tag
 * per rating). Values the label leaves out come along as invisible attributes.
 * Inside a block everything is on layer 0 with colour BYBLOCK, so the symbol
 * follows the layer and colour of its INSERT.
 *
 * Y is flipped to CAD convention (Y up). 4 layers: WIRES, ELEMENTS, LABELS,
 * ANNOTATIONS — plus SHEETS, declared only when the drawing has sheets, so a
 * sheet-less file is byte-for-byte what it was before sheets existed.
 *
 * Text heights: a font size counts the whole letter with its white space, a DXF
 * text height only its capitals. `capHeight` converts, so text is as tall and as
 * long as in the other exports.
 *
 * What the drawing fills with ink is filled here as well, with SOLIDs under the
 * outline.
 *
 * `region` exports one sheet: whole objects (a wire, a symbol with its
 * labels, an annotation, a frame) are kept when their bounds touch the region
 * and omitted otherwise. DXF has no clipping, so a wire that runs off the
 * sheet is kept whole rather than cut — losing a conductor from the CAD file
 * would be worse than an overhang past the border.
 */

import { symbolTextUpsideDown } from './symbol-text';
import { saveFile } from './file-saver';
import {
  transformPoint,
  type InternalModel,
  type ResolvedElement,
  type ResolvedPlacement,
} from '../compiler';
import {
  annotationKind,
  type Annotation,
  type EllipseAnnotation,
  type EnclosureAnnotation,
  type LabelMode,
  type LibraryEntry,
  type LineAnnotation,
  type RectAnnotation,
  type TableAnnotation,
  type TextAnnotation,
} from '../model';
import {
  ANNOTATION_FONT_SIZE as ANN_FONT_SIZE,
  annotationBBox,
  ellipsePolygon,
  enclosureNamePlacement,
  lineAbsPoints,
  lineArrowHeads,
  RECT_LABEL_PAD,
  TABLE_CELL_PAD_X,
  tableColEdges,
  tableRowEdges,
  tableSize,
} from './annotation-geom';
import { dxfColor } from './colors';
import {
  CONNECTION_DOT_R,
  connectionDots,
  wireLines,
  pinLabelFontSize,
  placeBusNames,
  placePinLabels,
  stripeSegments,
} from './circuit-marks';
import { placeContactIndex } from './contact-index';
import { sheetRect, type Sheet, type TitleBlockShared } from '../model/sheet';
import { exportSheetPrimitives, regionHits, type ExportRegion } from './export-sheets';
import {
  continuationSheetRefs,
  fallbackAnchor,
  labelLineHeight,
  labelLines,
  labelOffsetOf,
  nameLines,
  placeLabel,
  resolveLabelFontSize,
} from './element-labels';
import { formatParamValue } from './power-units';
import { givenParam, printedParams } from './param-labels';
import { placeWireTexts } from './wire-labels';

export interface DxfExportOptions {
  /** Used as the $PROJECTNAME header value when present. */
  title?: string;
  /** Decimal places for coordinate output. Default 6. */
  precision?: number;
  /** Element label visibility. Mirrors `DiagramFile.meta.labelMode`. Default 'all'. */
  labelMode?: LabelMode;
  /**
   * Element + wire label text height. Mirrors `DiagramFile.meta.labelFontSize`.
   * Default 7 (`LABEL_FONT_SIZE`); clamped to 5…32. Pass the document's value
   * or the CAD file silently disagrees with the canvas.
   */
  labelFontSize?: number;
  /** Free annotations from `DiagramFile.annotations` — `InternalModel`
   *  doesn't carry them, so the caller passes them through. */
  annotations?: Annotation[];
  /** Drawing sheets (`DiagramFile.sheets`) — frame + title block per sheet. */
  sheets?: Sheet[];
  /** Shared title-block fields (`DiagramFile.meta.titleBlock`). */
  titleBlock?: TitleBlockShared;
  /** Keep only what lies within this world rect (one sheet). See the file
   *  header for what "within" means. */
  region?: ExportRegion;
  /** Write each symbol as a block reference with attributes. Default false:
   *  loose lines and texts. */
  blocks?: boolean;
}

/** The layer of block content: it takes the layer of what it is inserted on. */
const LAYER_0 = '0';
const LAYER_WIRES = 'WIRES';
const LAYER_ELEMENTS = 'ELEMENTS';
const LAYER_LABELS = 'LABELS';
const LAYER_ANNOTATIONS = 'ANNOTATIONS';
const LAYER_SHEETS = 'SHEETS';
/** Enclosure frames + their name tags — their own layer so a CAD user can
 *  isolate or re-linetype the panel outlines in one step. Declared only when
 *  the drawing has an enclosure, so every other file's table is unchanged. */
const LAYER_ENCLOSURES = 'ENCLOSURES';

const ARC_SAMPLES = 32;
const ELLIPSE_SAMPLES = 64;
const ANNOTATION_FONT_SIZE = 8;
const ANNOTATION_LINE_HEIGHT = 1.25;
const TEXT_FONT_SIZE_DEFAULT = 6;
/** ACI 2 — the yellow of a PE conductor's stripes. */
const ACI_YELLOW = 2;

export function buildExportDxf(
  model: InternalModel,
  opts: DxfExportOptions = {},
): string {
  const w = new DxfWriter(opts.precision ?? 6);
  const region = opts.region;
  const keep = (b: { minX: number; minY: number; maxX: number; maxY: number }) =>
    !region || regionHits(region, b);
  const sheets = opts.sheets ?? [];

  w.header(opts.title);
  w.tables([
    ...(opts.blocks ? [{ name: LAYER_0, color: 7 }] : []),
    { name: LAYER_WIRES, color: 7 },
    { name: LAYER_ELEMENTS, color: 7 },
    { name: LAYER_LABELS, color: 8 },
    { name: LAYER_ANNOTATIONS, color: 3 },
    ...(sheets.length > 0 ? [{ name: LAYER_SHEETS, color: 7 }] : []),
    ...((opts.annotations ?? []).some((a) => a.type === 'enclosure')
      ? [{ name: LAYER_ENCLOSURES, color: 7 }]
      : []),
  ]);

  const keptElements = new Set<string>();
  for (const re of model.elements.values()) {
    const place = model.layout.get(re.element.id);
    if (!place || !re.libraryDef) continue;
    if (keep(symbolBox(re.libraryDef.viewBox, place))) keptElements.add(re.element.id);
  }
  const mode: LabelMode = opts.labelMode ?? 'all';
  const labelFs = resolveLabelFontSize(opts.labelFontSize);
  // Off-page connectors' "→ n/N", as on the canvas.
  const sheetRefs =
    mode === 'off' ? new Map<string, string>() : continuationSheetRefs(model.elements.values(), model.layout, sheets);
  const symbols = opts.blocks
    ? new SymbolBlocks([...model.elements.values()].filter((re) => keptElements.has(re.element.id)), model, mode, labelFs, sheetRefs)
    : null;
  symbols?.define(w);
  w.beginEntities();

  // Sheets first — they sit beneath the drawing on the canvas. Numbering
  // ("n of N") counts every sheet even when only one is exported.
  const prims = exportSheetPrimitives(sheets, opts.titleBlock);
  sheets.forEach((sheet, i) => {
    const r = sheetRect(sheet);
    if (!keep({ minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h })) return;
    const p = prims[i];
    for (const b of p.rects) {
      const corners: [number, number][] = [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x + b.w, b.y + b.h],
        [b.x, b.y + b.h],
      ];
      w.polyline(LAYER_SHEETS, corners.map(worldToDxf), true);
    }
    for (const l of p.lines) {
      w.line(LAYER_SHEETS, worldToDxf([l.x1, l.y1]), worldToDxf([l.x2, l.y2]));
    }
    for (const t of p.texts) {
      w.text(LAYER_SHEETS, worldToDxf([t.x, t.y]), t.text, t.size, 0, false, t.anchor);
    }
  });

  // Region filter decisions, made once so a wire's label follows its wire
  // and an element's label follows its symbol.
  const keptWires = new Set<string>();
  for (const [id, r] of model.wireRenders) {
    if (keep(pointsBox(r.path))) keptWires.add(id);
  }
  // Wires (already in world coordinates).
  for (const [id, lines] of wireLines(model)) {
    const r = model.wireRenders.get(id)!;
    if (r.path.length < 2 || !keptWires.has(id)) continue;
    for (const ink of lines) {
      w.setColor(dxfColor(r.color));
      w.polyline(LAYER_WIRES, ink.map(worldToDxf), false);
      // PE stripes as explicit yellow dashes: an R12 file has no linetype
      // table here (see `tables`), and real geometry survives every reader.
      if (r.color === 'green-yellow') {
        w.setColor(ACI_YELLOW);
        for (const [a, b] of stripeSegments(ink)) {
          w.line(LAYER_WIRES, worldToDxf(a), worldToDxf(b));
        }
      }
    }
  }
  w.setColor(undefined);

  // Connection dots, those of the SVG export: without one, a connection reads
  // as a crossover.
  for (const { at } of connectionDots(model)) {
    if (keep(pointsBox([at]))) w.dot(LAYER_WIRES, worldToDxf(at), CONNECTION_DOT_R);
  }

  // Buses (drawn after wires so a busbar sits on top of its taps).
  for (const { bus, geometry } of model.buses.values()) {
    const { axis, at, span } = geometry;
    const half = span / 2;
    const a: [number, number] = axis === 'x' ? [at[0] - half, at[1]] : [at[0], at[1] - half];
    const b: [number, number] = axis === 'x' ? [at[0] + half, at[1]] : [at[0], at[1] + half];
    if (!keep(pointsBox([a, b]))) continue;
    w.setColor(dxfColor(bus.color));
    w.polyline(LAYER_WIRES, [a, b].map(worldToDxf), false);
    if (bus.color === 'green-yellow') {
      w.setColor(ACI_YELLOW);
      for (const [p, q] of stripeSegments([a, b])) {
        w.line(LAYER_WIRES, worldToDxf(p), worldToDxf(q));
      }
    }
  }
  w.setColor(undefined);

  // Element symbols. The ambient colour spans one whole symbol expansion —
  // a symbol is many entities and they all take the element's ink.
  for (const re of model.elements.values()) {
    const place = model.layout.get(re.element.id);
    const lib = re.libraryDef;
    if (!place || !lib || !keptElements.has(re.element.id)) continue;
    w.setColor(dxfColor(re.element.color));
    if (symbols) symbols.insert(w, re, place);
    else emitLibrarySvg(w, lib.svg, place);
  }
  w.setColor(undefined);

  // Element structural labels (ID + showOnCanvas params).
  if (mode !== 'off') {
    for (const re of symbols ? [] : model.elements.values()) {
      const place = model.layout.get(re.element.id);
      if (!place || !re.libraryDef || !keptElements.has(re.element.id)) continue;
      const lines = labelLines(re, mode, sheetRefs.get(re.element.id));
      if (lines.length === 0) continue;
      const label = labelSpots(re.libraryDef, re.element, place, lines.length, labelFs);
      label.spots.forEach((p, i) => w.text(LAYER_LABELS, p, lines[i], labelFs, 0, false, label.halign));
    }
    // Wire labels (phase designations etc.) — anchored mid-wire, matching
    // the canvas / SVG-export placement, and taking the wire's ink the way
    // they do there. Element structural labels above deliberately stay
    // neutral; see AnnotationLayer for why the two differ.
    for (const placed of placeWireTexts(model.wireRenders, labelFs)) {
      if (!keptWires.has(placed.wireId)) continue;
      w.setColor(dxfColor(model.wireRenders.get(placed.wireId)!.color));
      placed.lines.forEach((line, i) => {
        const p = worldToDxf([placed.world[0], placed.world[1] + i * placed.lineHeight]);
        w.text(LAYER_LABELS, p, line, labelFs, placed.upward ? 90 : 0, false, placed.textAnchor);
      });
    }
    w.setColor(undefined);
    // Pin designations (circuit diagrams only — empty otherwise).
    const pinFs = pinLabelFontSize(labelFs);
    for (const pin of placePinLabels(model, labelFs)) {
      if (!keptElements.has(pin.ref.slice(0, pin.ref.indexOf('.')))) continue;
      w.text(LAYER_LABELS, worldToDxf([pin.x, pin.y]), pin.text, pinFs, 0, false, pin.anchor);
    }
    // Path numbers and the contact index.
    const index = placeContactIndex(model, labelFs);
    for (const l of index.lines) {
      const ends: [number, number][] = [[l.x1, l.y1], [l.x2, l.y2]];
      if (keep(pointsBox(ends))) w.line(LAYER_LABELS, worldToDxf(ends[0]), worldToDxf(ends[1]));
    }
    for (const n of index.texts) {
      if (keep(pointsBox([[n.x, n.y]]))) w.text(LAYER_LABELS, worldToDxf([n.x, n.y]), n.text, index.fontSize, 0, false, n.anchor);
    }
    // Busbar and rail names, in the bus's ink.
    for (const n of placeBusNames(model, labelFs, mode)) {
      // Follows its rail: kept whenever the bus is.
      const g = model.buses.get(n.busId)?.geometry;
      if (g) {
        const half = g.span / 2;
        const ends: [number, number][] =
          g.axis === 'x'
            ? [[g.at[0] - half, g.at[1]], [g.at[0] + half, g.at[1]]]
            : [[g.at[0], g.at[1] - half], [g.at[0], g.at[1] + half]];
        if (!keep(pointsBox(ends))) continue;
      }
      w.setColor(dxfColor(n.color));
      w.text(LAYER_LABELS, worldToDxf([n.x, n.y]), n.text, labelFs, 0, false, n.anchor);
    }
    w.setColor(undefined);
  }

  // Free annotations (text / rect / line / table). Dashed strokes flatten to
  // continuous lines — R12 linetype tables aren't worth the compatibility
  // risk, and the geometry carries the meaning in CAD.
  for (const ann of opts.annotations ?? []) {
    if (region && !keep(annotationBBox(ann))) continue;
    w.setColor(dxfColor(ann.color));
    switch (annotationKind(ann)) {
      case 'ellipse': {
        // R12 has no ELLIPSE entity — it arrived in R13, and this writer
        // declares $ACADVER = AC1009. Emitting one would repeat the
        // LWPOLYLINE mistake documented on `polyline()`, where a post-R12
        // entity made whole files unreadable. A closed polygon is exact
        // enough at drawing scale and every reader understands it.
        const e = ann as EllipseAnnotation;
        w.polyline(
          LAYER_ANNOTATIONS,
          ellipsePolygon(e).map(worldToDxf),
          true,
        );
        if (e.label) {
          const p = worldToDxf([
            e.at[0] + RECT_LABEL_PAD,
            e.at[1] + RECT_LABEL_PAD + ANN_FONT_SIZE * 0.85,
          ]);
          w.text(LAYER_ANNOTATIONS, p, e.label, ANN_FONT_SIZE, 0, false);
        }
        break;
      }
      case 'enclosure': {
        const en = ann as EnclosureAnnotation;
        const [x, y] = en.at;
        const [ew, eh] = en.size;
        w.polyline(
          LAYER_ENCLOSURES,
          (
            [
              [x, y],
              [x + ew, y],
              [x + ew, y + eh],
              [x, y + eh],
            ] as [number, number][]
          ).map(worldToDxf),
          true,
        );
        const name = enclosureNamePlacement(en);
        if (name) {
          w.text(
            LAYER_ENCLOSURES,
            worldToDxf([name.x, name.y]),
            name.text,
            name.fontSize,
            0,
            false,
          );
        }
        break;
      }
      case 'rect': {
        const r = ann as RectAnnotation;
        const [x, y] = r.at;
        const [rw, rh] = r.size;
        w.polyline(
          LAYER_ANNOTATIONS,
          (
            [
              [x, y],
              [x + rw, y],
              [x + rw, y + rh],
              [x, y + rh],
            ] as [number, number][]
          ).map(worldToDxf),
          true,
        );
        if (r.label) {
          const p = worldToDxf([
            x + RECT_LABEL_PAD,
            y + RECT_LABEL_PAD + ANN_FONT_SIZE * 0.85,
          ]);
          w.text(LAYER_ANNOTATIONS, p, r.label, ANN_FONT_SIZE, 0, false);
        }
        break;
      }
      case 'line': {
        const l = ann as LineAnnotation;
        const pts = lineAbsPoints(l);
        if (pts.length < 2) break;
        w.polyline(LAYER_ANNOTATIONS, pts.map(worldToDxf), false);
        for (const tri of lineArrowHeads(pts, l.arrow)) {
          w.polyline(LAYER_ANNOTATIONS, tri.map(worldToDxf), true);
          w.fill(LAYER_ANNOTATIONS, tri.map(worldToDxf));
        }
        break;
      }
      case 'table': {
        const tb = ann as TableAnnotation;
        const [x, y] = tb.at;
        const [tw, th] = tableSize(tb);
        const colE = tableColEdges(tb);
        const rowE = tableRowEdges(tb);
        const fs = tb.fontSize ?? ANN_FONT_SIZE;
        w.polyline(
          LAYER_ANNOTATIONS,
          (
            [
              [x, y],
              [x + tw, y],
              [x + tw, y + th],
              [x, y + th],
            ] as [number, number][]
          ).map(worldToDxf),
          true,
        );
        for (let c = 1; c < tb.colWidths.length; c++) {
          w.line(
            LAYER_ANNOTATIONS,
            worldToDxf([x + colE[c], y]),
            worldToDxf([x + colE[c], y + th]),
          );
        }
        for (let r = 1; r < tb.rowHeights.length; r++) {
          w.line(
            LAYER_ANNOTATIONS,
            worldToDxf([x, y + rowE[r]]),
            worldToDxf([x + tw, y + rowE[r]]),
          );
        }
        for (let r = 0; r < tb.rowHeights.length; r++) {
          for (let c = 0; c < tb.colWidths.length; c++) {
            const value = tb.cells[r]?.[c] ?? '';
            if (value === '') continue;
            const p = worldToDxf([
              x + colE[c] + TABLE_CELL_PAD_X,
              y + rowE[r] + tb.rowHeights[r] / 2 + fs * 0.35,
            ]);
            w.text(LAYER_ANNOTATIONS, p, value, fs, 0, false);
          }
        }
        break;
      }
      default: {
        const tx = ann as TextAnnotation;
        if (!tx.text) break;
        const fs = tx.fontSize ?? ANNOTATION_FONT_SIZE;
        const lines = tx.text.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const [x, y] = worldToDxf([
            tx.at[0],
            tx.at[1] + fs * 0.85 + i * fs * ANNOTATION_LINE_HEIGHT,
          ]);
          // The baseline of each line, as in the SVG export.
          w.text(LAYER_ANNOTATIONS, [x, y], lines[i], fs, 0, false);
        }
        break;
      }
    }
  }

  w.endEntities();
  return w.toString();
}

/** Where the lines of a device's label go. Lines stack downward on the screen,
 *  so towards smaller y in the file. */
function labelSpots(
  lib: LibraryEntry,
  element: Parameters<typeof labelOffsetOf>[0],
  place: ResolvedPlacement,
  count: number,
  fs: number,
): { spots: [number, number][]; halign: HAlign } {
  const { world, textAnchor, dy } = placeLabel(
    lib.label ?? fallbackAnchor(lib, fs), lib, place, count, fs, labelOffsetOf(element),
  );
  const lineHeight = labelLineHeight(fs);
  return {
    spots: Array.from({ length: count }, (_, i) => worldToDxf([world[0], world[1] + dy + i * lineHeight])),
    halign: textAnchor,
  };
}

// -----------------------------------------------------------------------------
// Symbols as blocks
// -----------------------------------------------------------------------------

type HAlign = 'start' | 'middle' | 'end';
interface Attribute {
  tag: string;
  value: string;
  /** Not on the label: kept as data. */
  hidden?: boolean;
}
interface Block {
  name: string;
  lib: LibraryEntry;
  /** What is drawn into the block already; the INSERT adds the rest. */
  rot: ResolvedPlacement['rot'];
  mirror: boolean;
  tags: Map<string, { hidden: boolean }>;
}

/** `ratedCurrent` → RATED_CURRENT. Tags and R12 block names take only these signs. */
const cadName = (s: string): string =>
  s.replace(/([a-z\d])([A-Z])/g, '$1_$2').replace(/[^A-Za-z\d]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase();
/** The longest name R12 reads. */
const MAX_NAME = 31;

/** A CAD program mirrors text along with its block, and turns it upside down;
 *  the drawing does neither (`symbol-text.ts`). A symbol with text in it is
 *  therefore a block of its own for each of these. */
function drawnIn(lib: LibraryEntry, place: ResolvedPlacement): { rot: ResolvedPlacement['rot']; mirror: boolean } {
  if (!/<text\b/.test(lib.svg)) return { rot: 0, mirror: false };
  return { rot: symbolTextUpsideDown(place.rot) ? place.rot : 0, mirror: !!place.mirror };
}

class SymbolBlocks {
  private blocks = new Map<string, Block>();
  private readonly mode: LabelMode;
  private readonly labelFs: number;
  private readonly sheetRefs: ReadonlyMap<string, string>;

  constructor(
    elements: ResolvedElement[],
    model: InternalModel,
    mode: LabelMode,
    labelFs: number,
    sheetRefs: ReadonlyMap<string, string>,
  ) {
    this.mode = mode;
    this.labelFs = labelFs;
    this.sheetRefs = sheetRefs;
    const names = new Set<string>();
    for (const re of elements) {
      const lib = re.libraryDef!;
      const place = model.layout.get(re.element.id)!;
      const { rot, mirror } = drawnIn(lib, place);
      const key = this.key(re, place);
      let block = this.blocks.get(key);
      if (!block) {
        const suffix = `${mirror ? '_M' : ''}${rot ? `_R${rot}` : ''}`;
        const base = cadName(re.element.kind) || 'SYMBOL';
        let name = '';
        for (let n = 1; !name || names.has(name); n++) {
          const end = `${suffix}${n > 1 ? `_${n}` : ''}`;
          name = base.slice(0, MAX_NAME - end.length) + end;
        }
        names.add(name);
        block = { name, lib, rot, mirror, tags: new Map() };
        this.blocks.set(key, block);
      }
      for (const a of this.attributes(re)) {
        const tag = block.tags.get(a.tag);
        if (!tag) block.tags.set(a.tag, { hidden: !!a.hidden });
        else if (!a.hidden) tag.hidden = false;
      }
    }
  }

  private key(re: ResolvedElement, place: ResolvedPlacement): string {
    const { rot, mirror } = drawnIn(re.libraryDef!, place);
    // The drawing of a kind can differ with the symbol standard.
    return JSON.stringify([re.element.kind, rot, mirror, re.libraryDef!.svg]);
  }

  /** The label, line by line, then the values it does not show. */
  private attributes(re: ResolvedElement): Attribute[] {
    const fields = re.libraryDef!.params ?? [];
    const shown = this.mode !== 'off' && !re.element.labelHidden;
    const out: Attribute[] = nameLines(re.element.name, re.element.id).map((value, i) => ({
      tag: i ? `NAME_${i + 1}` : 'NAME',
      value,
      hidden: !shown,
    }));
    const add = (name: string, value: string, hidden: boolean) => {
      const tag = cadName(name).slice(0, MAX_NAME);
      if (tag && value && !out.some((a) => a.tag === tag)) out.push({ tag, value, hidden });
    };
    for (const p of printedParams(fields, re.element)) add(p.name, p.text, !shown || this.mode !== 'all');
    const ref = this.sheetRefs.get(re.element.id);
    if (ref) add('SHEET_REF', ref, !shown || this.mode !== 'all');
    for (const f of fields) {
      const v = givenParam(re.element.params ?? {}, f.name);
      if (v !== undefined) add(f.name, formatParamValue(v, f.unit), true);
    }
    return out;
  }

  define(w: DxfWriter): void {
    w.beginBlocks();
    for (const b of this.blocks.values()) {
      w.beginBlock(b.name);
      const place: ResolvedPlacement = { at: [0, 0], rot: b.rot, mirror: b.mirror };
      emitLibrarySvg(w, b.lib.svg, place);
      const tags = [...b.tags];
      const { spots, halign } = labelSpots(b.lib, {}, place, tags.length, this.labelFs);
      tags.forEach(([tag, { hidden }], i) => w.attdef(LAYER_LABELS, spots[i], tag, this.labelFs, halign, hidden));
      w.endBlock();
    }
    w.endBlocks();
  }

  insert(w: DxfWriter, re: ResolvedElement, place: ResolvedPlacement): void {
    const b = this.blocks.get(this.key(re, place))!;
    const attributes = this.attributes(re);
    const shown = attributes.filter((a) => !a.hidden);
    const { spots, halign } = labelSpots(re.libraryDef!, re.element, place, Math.max(1, shown.length), this.labelFs);
    // Turns are clockwise on the screen and counter-clockwise in the file.
    w.insert(LAYER_ELEMENTS, b.name, worldToDxf(place.at), {
      scale: place.scale ?? 1,
      mirror: !!place.mirror && !b.mirror,
      rotation: (360 - place.rot + b.rot) % 360,
    });
    const ink = w.setColor(undefined);
    attributes.forEach((a) => {
      const i = shown.indexOf(a);
      w.attrib(LAYER_LABELS, spots[Math.max(0, i)], a.tag, a.value, this.labelFs, halign, !!a.hidden);
    });
    w.setColor(ink);
    w.endInsert(LAYER_ELEMENTS);
  }
}

export async function downloadDxf(
  model: InternalModel,
  filename = 'diagram.dxf',
  opts?: DxfExportOptions,
): Promise<void> {
  const dxf = buildExportDxf(model, opts);
  await saveFile(
    new Blob([dxf], { type: 'application/dxf;charset=utf-8' }),
    filename,
    'application/dxf',
  );
}

// -----------------------------------------------------------------------------
// SVG fragment → DXF entities
// -----------------------------------------------------------------------------

type Matrix = [number, number, number, number, number, number];
/** A placement, after the matrix of the SVG groups around what is drawn. */
type Frame = ResolvedPlacement & { matrix?: Matrix };

function withTransform(place: Frame, transform: string | null): Frame | null {
  if (!transform) return place;
  const n = /^\s*matrix\(([^)]*)\)\s*$/.exec(transform)?.[1].trim().split(/[\s,]+/).map(Number);
  const move = /^\s*translate\(([^)]*)\)\s*$/.exec(transform)?.[1].trim().split(/[\s,]+/).map(Number);
  const [a, b, c, d, e, f] = n?.length === 6 ? n : move ? [1, 0, 0, 1, move[0], move[1] ?? 0] : [NaN];
  if (![a, b, c, d, e, f].every(Number.isFinite)) return null;
  const [A, B, C, D, E, F] = place.matrix ?? [1, 0, 0, 1, 0, 0];
  return {
    ...place,
    matrix: [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F],
  };
}
const frameScale = ({ scale = 1, matrix: m }: Frame): number =>
  scale * (m ? Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) : 1);

function emitLibrarySvg(
  w: DxfWriter,
  svg: string,
  place: Frame,
): void {
  // Wrap so DOMParser sees a single root element.
  const wrapped = `<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`;
  const doc = new DOMParser().parseFromString(wrapped, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.querySelector('parsererror')) return;
  emitChildren(w, root, place);
}

function emitChildren(
  w: DxfWriter,
  parent: Element,
  place: Frame,
): void {
  for (const el of Array.from(parent.children)) {
    const tag = el.tagName.toLowerCase();
    switch (tag) {
      case 'g':
        // A plain grouping wrapper (document-defined symbols commonly put
        // their whole drawing in one to share stroke/fill), or one with a
        // matrix, as some of the shipped symbols have. Other transforms are
        // left out rather than drawn in the wrong place.
        {
          const inner = withTransform(place, el.getAttribute('transform'));
          if (inner) emitChildren(w, el, inner);
        }
        break;
      case 'line':
        emitLine(w, el, place);
        break;
      case 'polyline':
        emitPoly(w, el, place, false);
        break;
      case 'polygon':
        emitPoly(w, el, place, true);
        break;
      case 'rect':
        emitRect(w, el, place);
        break;
      case 'circle':
        emitCircle(w, el, place);
        break;
      case 'ellipse':
        emitEllipse(w, el, place);
        break;
      case 'path':
        emitPath(w, el, place);
        break;
      case 'text':
        emitText(w, el, place);
        break;
      default:
        break;
    }
  }
}

function emitLine(
  w: DxfWriter,
  el: Element,
  place: Frame,
): void {
  const x1 = numAttr(el, 'x1');
  const y1 = numAttr(el, 'y1');
  const x2 = numAttr(el, 'x2');
  const y2 = numAttr(el, 'y2');
  const a = worldToDxf(localToWorld([x1, y1], place));
  const b = worldToDxf(localToWorld([x2, y2], place));
  w.line(w.symbolLayer, a, b);
}

function emitPoly(
  w: DxfWriter,
  el: Element,
  place: Frame,
  closed: boolean,
): void {
  const pts = parsePoints(el.getAttribute('points') ?? '');
  if (pts.length < 2) return;
  const out = pts.map((p) => worldToDxf(localToWorld(p, place)));
  w.polyline(w.symbolLayer, out, closed);
  if (isInked(el)) w.fill(w.symbolLayer, out);
}

function emitRect(
  w: DxfWriter,
  el: Element,
  place: Frame,
): void {
  const x = numAttr(el, 'x');
  const y = numAttr(el, 'y');
  const ww = numAttr(el, 'width');
  const hh = numAttr(el, 'height');
  const corners: [number, number][] = [
    [x, y],
    [x + ww, y],
    [x + ww, y + hh],
    [x, y + hh],
  ];
  const out = corners.map((p) => worldToDxf(localToWorld(p, place)));
  w.polyline(w.symbolLayer, out, true);
  if (isInked(el)) w.fill(w.symbolLayer, out);
}

function emitCircle(
  w: DxfWriter,
  el: Element,
  place: Frame,
): void {
  const cx = numAttr(el, 'cx');
  const cy = numAttr(el, 'cy');
  const r = numAttr(el, 'r');
  const center = worldToDxf(localToWorld([cx, cy], place));
  w.circle(w.symbolLayer, center, r * frameScale(place));
  if (isInked(el)) w.dot(w.symbolLayer, center, r * frameScale(place));
}

function emitEllipse(
  w: DxfWriter,
  el: Element,
  place: Frame,
): void {
  const cx = numAttr(el, 'cx');
  const cy = numAttr(el, 'cy');
  const rx = numAttr(el, 'rx');
  const ry = numAttr(el, 'ry');
  if (Math.abs(rx - ry) < 1e-6) {
    emitCircleRaw(w, cx, cy, rx, place);
    if (isInked(el)) w.dot(w.symbolLayer, worldToDxf(localToWorld([cx, cy], place)), rx * frameScale(place));
    return;
  }
  sampleEllipse(w, cx, cy, rx, ry, place, isInked(el));
}

function emitCircleRaw(
  w: DxfWriter,
  cx: number,
  cy: number,
  r: number,
  place: Frame,
): void {
  const center = worldToDxf(localToWorld([cx, cy], place));
  w.circle(w.symbolLayer, center, r * frameScale(place));
}

function sampleEllipse(
  w: DxfWriter,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  place: Frame,
  inked: boolean,
): void {
  const pts: [number, number][] = [];
  for (let i = 0; i < ELLIPSE_SAMPLES; i++) {
    const t = (i / ELLIPSE_SAMPLES) * Math.PI * 2;
    pts.push(
      worldToDxf(
        localToWorld([cx + rx * Math.cos(t), cy + ry * Math.sin(t)], place),
      ),
    );
  }
  w.polyline(w.symbolLayer, pts, true);
  if (inked) w.fill(w.symbolLayer, pts);
}

function emitText(
  w: DxfWriter,
  el: Element,
  place: Frame,
): void {
  const x = numAttr(el, 'x');
  // Size and anchor inherit, as in SVG (a symbol may set them on a group).
  const fs =
    parseFloat(el.closest('[font-size]')?.getAttribute('font-size') ?? '') ||
    TEXT_FONT_SIZE_DEFAULT;
  const txt = (el.textContent ?? '').trim();
  if (!txt) return;
  // The baseline, also of text that is given by its middle or top.
  const by = /^(middle|central)$/.exec(el.closest('[dominant-baseline]')?.getAttribute('dominant-baseline') ?? '')
    ? (capHeight(txt) * fs) / 2
    : 0;
  const dy = el.getAttribute('dy') ?? '';
  const y = numAttr(el, 'y') + (parseFloat(dy) || 0) * (/em\s*$/.test(dy) ? fs : 1) + by;
  const p = worldToDxf(localToWorld([x, y], place));
  const authored = el.closest('[text-anchor]')?.getAttribute('text-anchor');
  const anchor: 'start' | 'middle' | 'end' =
    authored === 'middle' || authored === 'end' ? authored : 'start';
  // A mirrored symbol keeps its text readable, exactly as the canvas does
  // (`uprightSymbolText`): the anchor point mirrors with the symbol, the
  // justification swaps so the text occupies the mirrored box, and the
  // glyphs are NOT written backwards (no group-71 flag).
  // Unmirrored loose text keeps its historical left justification: single-line
  // DXF output is pinned byte-for-byte (tests/lib/sld-export-identity).
  const swap = { start: 'end', end: 'start', middle: 'middle' } as const;
  if (symbolTextUpsideDown(place.rot)) {
    // Turned 180° (also with a mirror): written upright instead, again as
    // the canvas does. The authored box now runs the other way from the
    // anchor and hangs below it, so the text is top-aligned there and its
    // justification swapped — unless a mirror already swapped it back.
    const halign = place.mirror ? anchor : swap[anchor];
    w.text(w.symbolLayer, p, txt, fs * frameScale(place), 0, false, halign, 'top');
    return;
  }
  const halign = place.mirror ? swap[anchor] : w.inBlock ? anchor : 'start';
  // place.rot is CCW in math frame (see transforms.ts); after flipping Y we
  // are in DXF's CCW frame, so the same numeric angle maps directly.
  w.text(w.symbolLayer, p, txt, fs * frameScale(place), place.rot, false, halign);
}

/** Whether the drawing fills this shape with ink. A pale fill is background:
 *  a solid of it would hide what lies on it. */
function isInked(el: Element): boolean {
  const own = (name: string) => el.closest(`[${name}]`)?.getAttribute(name)?.trim().toLowerCase();
  if (Number(own('fill-opacity') ?? 1) < 0.5) return false;
  const fill = own('fill') ?? 'black';
  const hex = /^#([\da-f]{3}|[\da-f]{6})$/.exec(fill)?.[1];
  if (!hex) return !/^(none|transparent|white|url|rgba?)/.test(fill);
  const [r, g, b] = (hex.length === 3 ? [...hex].map((c) => c + c) : hex.match(/../g)!).map((c) => parseInt(c, 16));
  return 0.3 * r + 0.59 * g + 0.11 * b < 128;
}

// -----------------------------------------------------------------------------
// SVG path (M / A subset) → sampled POLYLINE
// -----------------------------------------------------------------------------

function emitPath(
  w: DxfWriter,
  el: Element,
  place: Frame,
): void {
  const d = el.getAttribute('d') ?? '';
  const cmds = tokenizePath(d);
  if (cmds.length === 0) return;

  let pen: [number, number] | null = null;
  let buffer: [number, number][] = [];
  const flush = () => {
    if (buffer.length >= 2) {
      const out = buffer.map((p) => worldToDxf(localToWorld(p, place)));
      w.polyline(w.symbolLayer, out, false);
      if (isInked(el)) w.fill(w.symbolLayer, out);
    }
    buffer = [];
  };

  for (const c of cmds) {
    if (c.cmd === 'M') {
      flush();
      pen = [c.args[0], c.args[1]];
      buffer.push(pen);
    } else if (c.cmd === 'A' && pen) {
      const [rx, ry, , large, sweep, x2, y2] = c.args;
      const arc = arcEndpointToCenter(
        pen,
        [x2, y2],
        rx,
        ry,
        large !== 0,
        sweep !== 0,
      );
      if (arc) {
        // Skip the start point (already pushed by M or previous segment) and
        // sample the rest.
        for (let i = 1; i <= ARC_SAMPLES; i++) {
          const t = arc.theta1 + (arc.delta * i) / ARC_SAMPLES;
          buffer.push([
            arc.cx + rx * Math.cos(t),
            arc.cy + ry * Math.sin(t),
          ]);
        }
      } else {
        buffer.push([x2, y2]); // degenerate: straight line fallback
      }
      pen = [x2, y2];
    }
  }
  flush();
}

interface PathCmd {
  cmd: 'M' | 'A';
  args: number[];
}

function tokenizePath(d: string): PathCmd[] {
  const out: PathCmd[] = [];
  // Split by command letter while preserving the letter.
  const re = /([MmAa])([^MmAa]*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) {
    const cmd = m[1].toUpperCase() as 'M' | 'A';
    const nums = m[2]
      .trim()
      .split(/[\s,]+/)
      .filter((s) => s.length > 0)
      .map(Number);
    out.push({ cmd, args: nums });
  }
  return out;
}

interface ArcCenter {
  cx: number;
  cy: number;
  theta1: number;
  delta: number;
}

/**
 * SVG endpoint → center parametrization (W3C SVG 1.1 §F.6.5). Assumes
 * x-axis-rotation = 0 (verified across the element library).
 */
function arcEndpointToCenter(
  p1: [number, number],
  p2: [number, number],
  rx: number,
  ry: number,
  largeArc: boolean,
  sweep: boolean,
): ArcCenter | null {
  if (rx <= 0 || ry <= 0) return null;
  const [x1, y1] = p1;
  const [x2, y2] = p2;
  if (x1 === x2 && y1 === y2) return null;

  const x1p = (x1 - x2) / 2;
  const y1p = (y1 - y2) / 2;

  let RX = Math.abs(rx);
  let RY = Math.abs(ry);
  const r2x = RX * RX;
  const r2y = RY * RY;
  const lambda = (x1p * x1p) / r2x + (y1p * y1p) / r2y;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    RX *= s;
    RY *= s;
  }

  const sign = largeArc === sweep ? -1 : 1;
  const num = RX * RX * RY * RY - RX * RX * y1p * y1p - RY * RY * x1p * x1p;
  const den = RX * RX * y1p * y1p + RY * RY * x1p * x1p;
  const coef = sign * Math.sqrt(Math.max(0, num / den));

  const cxp = (coef * (RX * y1p)) / RY;
  const cyp = (coef * -(RY * x1p)) / RX;

  const cx = cxp + (x1 + x2) / 2;
  const cy = cyp + (y1 + y2) / 2;

  const angle = (ux: number, uy: number, vx: number, vy: number): number => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    let a = Math.acos(Math.max(-1, Math.min(1, dot / len)));
    if (ux * vy - uy * vx < 0) a = -a;
    return a;
  };

  const theta1 = angle(1, 0, (x1p - cxp) / RX, (y1p - cyp) / RY);
  let delta = angle(
    (x1p - cxp) / RX,
    (y1p - cyp) / RY,
    (-x1p - cxp) / RX,
    (-y1p - cyp) / RY,
  );
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  else if (sweep && delta < 0) delta += 2 * Math.PI;

  return { cx, cy, theta1, delta };
}

// -----------------------------------------------------------------------------
// Geometry helpers
// -----------------------------------------------------------------------------

function localToWorld(
  local: [number, number],
  place: Frame,
): [number, number] {
  const m = place.matrix;
  const p: [number, number] = m
    ? [m[0] * local[0] + m[2] * local[1] + m[4], m[1] * local[0] + m[3] * local[1] + m[5]]
    : local;
  return transformPoint(p, place);
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };

function pointsBox(pts: readonly (readonly [number, number])[]): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [x, y] of pts) {
    if (x < b.minX) b.minX = x;
    if (x > b.maxX) b.maxX = x;
    if (y < b.minY) b.minY = y;
    if (y > b.maxY) b.maxY = y;
  }
  return b;
}

/** World bounds of a placed symbol: its viewBox corners through the
 *  placement (the same measure `computeContentBbox` uses), or just its
 *  anchor when the viewBox is unreadable. */
function symbolBox(viewBox: string, place: ResolvedPlacement): Box {
  const n = viewBox.trim().split(/\s+/).map(Number);
  if (n.length !== 4 || n.some((v) => !Number.isFinite(v))) return pointsBox([place.at]);
  const [x, y, vw, vh] = n;
  return pointsBox(
    ([[x, y], [x + vw, y], [x, y + vh], [x + vw, y + vh]] as [number, number][]).map((c) =>
      transformPoint(c, place),
    ),
  );
}

/** A filled outline as triangles. */
function triangles(points: [number, number][]): [number, number][][] {
  const same = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
  const pts = points.filter((p, i) => !same(p, points[(i + 1) % points.length]));
  // An outline that comes back to a corner is two outlines.
  for (let i = 0; i < pts.length; i++) {
    const j = pts.findIndex((p, n) => n > i && same(p, pts[i]));
    if (j > 0) return [...triangles(pts.slice(i, j)), ...triangles([...pts.slice(0, i), ...pts.slice(j)])];
  }
  const cross = (a: [number, number], b: [number, number], c: [number, number]) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const area = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0);
  if (pts.length < 3 || Math.abs(area) < 1e-9) return [];
  const rest = area > 0 ? pts : [...pts].reverse();
  const out: [number, number][][] = [];
  while (rest.length > 2) {
    const ear = rest.findIndex((b, i) => {
      const [a, c] = [rest[(i + rest.length - 1) % rest.length], rest[(i + 1) % rest.length]];
      return (
        cross(a, b, c) >= 0 &&
        !rest.some((p) => p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0)
      );
    });
    if (ear < 0) break; // it crosses itself: the outline has to do
    const t = [rest[(ear + rest.length - 1) % rest.length], rest[ear], rest[(ear + 1) % rest.length]];
    if (cross(t[0], t[1], t[2]) > 1e-9) out.push(t);
    rest.splice(ear, 1);
  }
  return out;
}

function worldToDxf(p: readonly [number, number]): [number, number] {
  return [p[0], -p[1]];
}

function numAttr(el: Element, name: string): number {
  const v = parseFloat(el.getAttribute(name) ?? '');
  return Number.isFinite(v) ? v : 0;
}

function parsePoints(raw: string): [number, number][] {
  const nums = raw.trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < nums.length; i += 2) out.push([nums[i], nums[i + 1]]);
  return out;
}

// -----------------------------------------------------------------------------
// DXF writer — minimal ASCII (AC1009) emitter
// -----------------------------------------------------------------------------

class DxfWriter {
  private out: string[] = [];
  // Explicit field + assignment rather than a constructor parameter
  // property — embedding consumers (load-survey) compile this file
  // through their own tsconfig with `erasableSyntaxOnly: true`, which
  // rejects non-erasable TS syntax like ``private readonly precision``.
  private readonly precision: number;

  constructor(precision: number) {
    this.precision = precision;
  }

  /** Drawing extents, accumulated as entities are written. */
  private minX = Infinity;
  private minY = Infinity;
  private maxX = -Infinity;
  private maxY = -Infinity;
  /** Index in `out` reserved by `header()` for the extents group codes. */
  private extentsSlot = -1;

  private track(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (this.box) {
      const b = this.box;
      [b.minX, b.maxX, b.minY, b.maxY] = [Math.min(b.minX, x), Math.max(b.maxX, x), Math.min(b.minY, y), Math.max(b.maxY, y)];
      return;
    }
    if (x < this.minX) this.minX = x;
    if (x > this.maxX) this.maxX = x;
    if (y < this.minY) this.minY = y;
    if (y > this.maxY) this.maxY = y;
  }

  toString(): string {
    // Fill the slot `header()` reserved. A drawing with no finite geometry gets
    // no extents at all rather than a made-up rectangle — a wrong $EXTMIN is
    // worse than none, since it strands the viewport somewhere empty.
    if (this.extentsSlot >= 0 && Number.isFinite(this.minX)) {
      this.out[this.extentsSlot] =
        `9\n$EXTMIN\n10\n${this.fmt(this.minX)}\n20\n${this.fmt(this.minY)}\n30\n0\n` +
        `9\n$EXTMAX\n10\n${this.fmt(this.maxX)}\n20\n${this.fmt(this.maxY)}\n30\n0\n`;
    }
    return this.out.join('');
  }

  private g(code: number, value: string | number): void {
    this.out.push(`${code}\n${this.fmt(value)}\n`);
  }

  private fmt(v: string | number): string {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return '0';
      if (Number.isInteger(v)) return String(v);
      return v.toFixed(this.precision);
    }
    return v;
  }

  header(title?: string): void {
    this.g(0, 'SECTION');
    this.g(2, 'HEADER');
    this.g(9, '$ACADVER');
    this.g(1, 'AC1009');
    // R12 text is read in the file's code page, not UTF-8. Declaring one and
    // writing everything else as \U+XXXX escapes (see `sanitizeText`) keeps
    // the file pure ASCII, so no reader has a code page to guess wrong.
    this.g(9, '$DWGCODEPAGE');
    this.g(3, 'ANSI_1252');
    this.g(9, '$INSUNITS');
    this.g(70, 0);
    // Reserve a slot for $EXTMIN/$EXTMAX, filled in `toString()` once every
    // entity has been written. Without stored extents (and with no VPORT table)
    // a CAD app opens on a default window near the origin — SLDs commonly sit
    // at y = -700…0 and run past x = 1900, i.e. entirely off-screen, which is
    // the *other* thing a user means by "the export is blank".
    this.extentsSlot = this.out.length;
    this.out.push('');
    if (title) {
      this.g(9, '$PROJECTNAME');
      this.g(1, sanitizeText(title));
    }
    this.g(0, 'ENDSEC');
  }

  tables(layers: { name: string; color: number }[]): void {
    this.g(0, 'SECTION');
    this.g(2, 'TABLES');
    this.g(0, 'TABLE');
    this.g(2, 'LAYER');
    this.g(70, layers.length);
    for (const l of layers) {
      this.g(0, 'LAYER');
      this.g(2, l.name);
      this.g(70, 0);
      this.g(62, l.color);
      this.g(6, 'CONTINUOUS');
    }
    this.g(0, 'ENDTAB');
    // Text styles. With no STYLE table a reader falls back to STANDARD on
    // AutoCAD's `txt.shx`, a stroke font with almost nothing past ASCII: a
    // correctly escaped "3×95 mm²", Cyrillic or Greek label then shows as
    // "3?95 mm?". STANDARD on a TrueType font draws the Latin, Greek,
    // Cyrillic, Hebrew and Arabic every locale needs; Han and kana are not
    // in Arial, so text that carries them names a second style on a CJK font
    // (see `text()`).
    this.g(0, 'TABLE');
    this.g(2, 'STYLE');
    this.g(70, TEXT_STYLES.length);
    for (const st of TEXT_STYLES) {
      this.g(0, 'STYLE');
      this.g(2, st.name);
      this.g(70, 0);
      this.g(40, 0);
      this.g(41, 1);
      this.g(50, 0);
      this.g(71, 0);
      this.g(42, 2.5);
      this.g(3, st.font);
      this.g(4, '');
    }
    this.g(0, 'ENDTAB');
    this.g(0, 'ENDSEC');
  }

  beginEntities(): void {
    this.g(0, 'SECTION');
    this.g(2, 'ENTITIES');
  }

  endEntities(): void {
    this.g(0, 'ENDSEC');
    this.g(0, 'EOF');
  }

  /**
   * ACI colour applied to every entity written until it is cleared.
   *
   * Ambient rather than a per-call argument because a single symbol expands
   * into a whole family of emitters (line / polyline / rect / circle /
   * ellipse / path / text); threading a colour through all of them would put
   * the same parameter in seven signatures and guarantee one gets missed.
   * `undefined` omits group 62 entirely, so the entity inherits its layer
   * colour and an uncoloured diagram writes the bytes it always did.
   */
  private currentColor: number | undefined;

  /** Returns the colour it replaces. */
  setColor(aci: number | undefined): number | undefined {
    const was = this.currentColor;
    this.currentColor = aci;
    return was;
  }

  /** Emit the colour override, if any. Called right after the layer code,
   *  which is where readers expect group 62 on an entity. */
  private color(): void {
    if (this.currentColor !== undefined) this.g(62, this.currentColor);
  }

  // --- blocks ---

  /** Content of a block has no place in the drawing yet: its extents count
   *  where it is inserted. */
  private box: Box | null = null;
  private blockBoxes = new Map<string, Box>();

  get inBlock(): boolean {
    return this.box !== null;
  }
  get symbolLayer(): string {
    return this.inBlock ? LAYER_0 : LAYER_ELEMENTS;
  }

  beginBlocks(): void {
    this.g(0, 'SECTION');
    this.g(2, 'BLOCKS');
  }
  endBlocks(): void {
    this.g(0, 'ENDSEC');
  }

  beginBlock(name: string): void {
    this.g(0, 'BLOCK');
    this.g(8, LAYER_0);
    this.g(2, name);
    this.g(70, 2); // it has attributes
    this.g(10, 0);
    this.g(20, 0);
    this.g(30, 0);
    this.g(3, name);
    this.g(1, '');
    this.box = pointsBox([]);
    this.blockBoxes.set(name, this.box);
    this.setColor(0); // BYBLOCK
  }
  endBlock(): void {
    this.setColor(undefined);
    this.box = null;
    this.g(0, 'ENDBLK');
    this.g(8, LAYER_0);
  }

  /** Followed by its attributes and `endInsert`. */
  insert(
    layer: string,
    name: string,
    at: [number, number],
    { scale, mirror, rotation }: { scale: number; mirror: boolean; rotation: number },
  ): void {
    this.g(0, 'INSERT');
    this.g(8, layer);
    this.color();
    this.g(66, 1);
    this.g(2, name);
    this.g(10, at[0]);
    this.g(20, at[1]);
    this.g(30, 0);
    this.g(41, mirror ? -scale : scale);
    this.g(42, scale);
    this.g(43, scale);
    this.g(50, rotation);
    const b = this.blockBoxes.get(name);
    if (!b || !Number.isFinite(b.minX)) return;
    const turn = (rotation * Math.PI) / 180;
    const [cos, sin] = [Math.round(Math.cos(turn)), Math.round(Math.sin(turn))];
    for (const x of [b.minX, b.maxX]) {
      for (const y of [b.minY, b.maxY]) {
        const [sx, sy] = [x * (mirror ? -scale : scale), y * scale];
        this.track(at[0] + sx * cos - sy * sin, at[1] + sx * sin + sy * cos);
      }
    }
  }
  endInsert(layer: string): void {
    this.g(0, 'SEQEND');
    this.g(8, layer);
  }

  attdef(layer: string, p: [number, number], tag: string, fontSize: number, halign: HAlign, hidden: boolean): void {
    const ink = this.setColor(undefined);
    this.attribute('ATTDEF', layer, p, tag, '', fontSize, halign, hidden);
    this.setColor(ink);
  }
  attrib(layer: string, p: [number, number], tag: string, value: string, fontSize: number, halign: HAlign, hidden: boolean): void {
    this.attribute('ATTRIB', layer, p, tag, value, fontSize, halign, hidden);
    if (hidden) return;
    this.track(p[0], p[1]);
    this.track(p[0], p[1] + fontSize * capHeight(value));
  }
  private attribute(
    type: 'ATTDEF' | 'ATTRIB',
    layer: string,
    p: [number, number],
    tag: string,
    value: string,
    fontSize: number,
    halign: HAlign,
    hidden: boolean,
  ): void {
    this.g(0, type);
    this.g(8, layer);
    this.color();
    this.g(10, p[0]);
    this.g(20, p[1]);
    this.g(30, 0);
    this.g(40, fontSize * capHeight(value));
    this.g(1, sanitizeText(value));
    if (type === 'ATTDEF') this.g(3, tag);
    this.g(2, tag);
    this.g(70, hidden ? 1 : 0);
    if (CJK.test(value)) this.g(7, STYLE_CJK);
    if (halign !== 'start') {
      this.g(72, halign === 'middle' ? 1 : 2);
      this.g(11, p[0]);
      this.g(21, p[1]);
      this.g(31, 0);
    }
  }

  line(layer: string, p1: [number, number], p2: [number, number]): void {
    this.g(0, 'LINE');
    this.g(8, layer);
    this.color();
    this.g(10, p1[0]);
    this.g(20, p1[1]);
    this.g(30, 0);
    this.g(11, p2[0]);
    this.g(21, p2[1]);
    this.g(31, 0);
    this.track(p1[0], p1[1]);
    this.track(p2[0], p2[1]);
  }

  /**
   * Polyline, as R12 `POLYLINE` / `VERTEX` / `SEQEND`.
   *
   * This used to emit `LWPOLYLINE`, which is a bug that made every exported
   * file unopenable: the header declares `$ACADVER = AC1009` (R12), and
   * `LWPOLYLINE` did not exist until R14. A reader that honours the header
   * skips the entity — and since every wire and bus is one, the electrical
   * content simply vanished. A reader that goes by entity type instead hit a
   * `LWPOLYLINE` with no `AcDbEntity`/`AcDbPolyline` subclass markers (R13+
   * requires them) and rejected the whole file; `ezdxf` cannot even recover it.
   * Reported in the field as "dxf downloaded is blank".
   *
   * R12 is the right target — the rest of this writer is R12-shaped (no BLOCKS
   * section, no handles), so promoting `$ACADVER` instead would mean adding
   * handles to every entity. `POLYLINE` is R12's own polyline and is read by
   * everything from AutoCAD R12 to current.
   */
  polyline(layer: string, points: [number, number][], closed: boolean): void {
    if (points.length < 2) return;
    this.g(0, 'POLYLINE');
    this.g(8, layer);
    this.color();
    // 66 = "vertices follow", mandatory for POLYLINE; without it a reader has
    // no reason to expect the VERTEX records that come next.
    this.g(66, 1);
    this.g(70, closed ? 1 : 0);
    // Elevation point: structural, not geometry — deliberately not tracked.
    this.g(10, 0);
    this.g(20, 0);
    this.g(30, 0);
    for (const [x, y] of points) {
      this.g(0, 'VERTEX');
      this.g(8, layer);
      this.g(10, x);
      this.g(20, y);
      this.g(30, 0);
      this.track(x, y);
    }
    this.g(0, 'SEQEND');
    this.g(8, layer);
  }

  circle(layer: string, center: [number, number], radius: number): void {
    this.g(0, 'CIRCLE');
    this.g(8, layer);
    this.color();
    this.g(10, center[0]);
    this.g(20, center[1]);
    this.g(30, 0);
    this.g(40, radius);
    this.track(center[0] - radius, center[1] - radius);
    this.track(center[0] + radius, center[1] + radius);
  }

  /** A filled outline. R12 fills triangles. */
  fill(layer: string, outline: [number, number][]): void {
    for (const [a, b, c] of triangles(outline)) {
      this.g(0, 'SOLID');
      this.g(8, layer);
      this.color();
      // Three corners: the fourth repeats the third.
      [a, b, c, c].forEach(([x, y], i) => {
        this.g(10 + i, x);
        this.g(20 + i, y);
        this.g(30 + i, 0);
      });
    }
  }

  /**
   * A filled dot, written the way AutoCAD's own DONUT command writes one: a
   * closed two-vertex POLYLINE of half-circle bulges whose width equals its
   * centre-line radius, so it fills to the centre. R12 has no filled circle.
   */
  dot(layer: string, center: [number, number], radius: number): void {
    const [cx, cy] = center;
    const h = radius / 2;
    this.g(0, 'POLYLINE');
    this.g(8, layer);
    this.color();
    this.g(66, 1);
    this.g(70, 1);
    this.g(10, 0);
    this.g(20, 0);
    this.g(30, 0);
    this.g(40, radius);
    this.g(41, radius);
    for (const x of [cx - h, cx + h]) {
      this.g(0, 'VERTEX');
      this.g(8, layer);
      this.g(10, x);
      this.g(20, cy);
      this.g(30, 0);
      this.g(42, 1);
    }
    this.g(0, 'SEQEND');
    this.g(8, layer);
    this.track(cx - radius, cy - radius);
    this.track(cx + radius, cy + radius);
  }

  text(
    layer: string,
    p: [number, number],
    text: string,
    fontSize: number,
    rotationDeg: number,
    mirrorX: boolean,
    halign: 'start' | 'middle' | 'end' = 'start',
    /** `top`: the text hangs below `p` (group 73 = 3) instead of standing on it. */
    valign: 'baseline' | 'top' = 'baseline',
  ): void {
    const height = fontSize * capHeight(text);
    this.g(0, 'TEXT');
    this.g(8, layer);
    this.color();
    this.g(10, p[0]);
    this.g(20, p[1]);
    this.g(30, 0);
    this.g(40, height);
    this.g(1, sanitizeText(text));
    if (CJK.test(text)) this.g(7, STYLE_CJK);
    this.track(p[0], p[1]);
    this.track(p[0], valign === 'top' ? p[1] - height : p[1] + height);
    if (rotationDeg !== 0) this.g(50, rotationDeg);
    if (mirrorX) this.g(71, 2);
    if (halign !== 'start') {
      // Horizontal justification (group 72: 1 = center, 2 = right).
      this.g(72, halign === 'middle' ? 1 : 2);
    }
    if (valign === 'top') this.g(73, 3);
    if (halign !== 'start' || valign !== 'baseline') {
      // The anchor for justified text is the second alignment point (11/21).
      this.g(11, p[0]);
      this.g(21, p[1]);
      this.g(31, 0);
    }
  }
}

const STYLE_CJK = 'SLD_CJK';
/** STANDARD first: every TEXT without a group 7 uses it. */
const TEXT_STYLES = [
  { name: 'STANDARD', font: 'arial.ttf' },
  { name: STYLE_CJK, font: 'simsun.ttc' },
] as const;
/** Han, kana, Hangul, CJK punctuation and full-width forms. */
const CJK = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/;

/** Height of a capital, in font sizes, of the font its text is set in: Arial, or
 *  SimSun. A DXF text height is that of the capitals. */
const capHeight = (text: string): number => (CJK.test(text) ? 0.684 : 0.716);

function sanitizeText(s: string): string {
  // DXF group code 1 fields are line-delimited; strip newlines so a multi-line
  // annotation can't smuggle its own DXF directives. Also clamp length to
  // 250 chars (DXF R12 line limit) to be safe — before escaping, so a label is
  // never cut in the middle of an escape.
  //
  // Everything outside printable ASCII becomes AutoCAD's \U+XXXX escape. The
  // file used to carry raw UTF-8 under an R12 header, which AutoCAD reads in
  // the system code page: Cyrillic, Spanish accents and the "IΔ" of every RCD
  // came out as mojibake or "I?" (prod chat audit 2026-10-23→30). Characters
  // beyond the Basic Multilingual Plane have no \U+ form and become "?".
  const flat = s.replace(/[\r\n]+/g, ' ');
  let out = '';
  let n = 0;
  for (const ch of flat) {
    if (n++ >= 250) break;
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x20 && cp < 0x7f) out += ch;
    else if (cp > 0xffff) out += '?';
    else if (cp >= 0xa0) out += `\\U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
    else out += ' ';
  }
  return out;
}
