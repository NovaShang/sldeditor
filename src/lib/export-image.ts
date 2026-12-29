/**
 * Export the current diagram as a standalone SVG (or rasterized PNG). Builds
 * the SVG offline from `InternalModel` rather than scraping the live canvas
 * — this keeps UI chrome (selection halos, terminal hit rects, marquee,
 * etc.) out of the file and crops tightly around the actual content.
 *
 * Drawing sheets (`opts.sheets`) are drawn first, beneath everything, from
 * the same `sheetPrimitives` the canvas frame uses. A host exporting one
 * sheet as a page also passes `region` (the page) and `minStrokeWidth` (the
 * print floor) — see `export-sheets.ts`. Without those three options the
 * output is byte-for-byte what it was before sheets existed.
 */

import { compensateStrokes } from './symbol-scale';
import { uprightSymbolText } from './symbol-text';
import { saveFile } from './file-saver';
import { transformAttr } from '../canvas/transform-attr';
import { transformPoint, type InternalModel } from '../compiler';
import {
  annotationKind,
  type Annotation,
  type EllipseAnnotation,
  type EnclosureAnnotation,
  type LabelMode,
  type LineAnnotation,
  type RectAnnotation,
  type TableAnnotation,
  type TextAnnotation,
} from '../model';
import {
  ANNOTATION_FONT_SIZE as ANN_FONT_SIZE,
  annotationBBox,
  ellipseGeom,
  enclosureNamePlacement,
  lineAbsPoints,
  lineArrowHeads,
  RECT_LABEL_PAD,
  strokeDash,
  strokeW,
  TABLE_CELL_PAD_X,
  tableColEdges,
  tableRowEdges,
  tableSize,
  TINT_OPACITY,
} from './annotation-geom';
import { exportInk, PE_STRIPE } from './colors';
import {
  CONNECTION_DOT_R,
  connectionDots,
  wireLines,
  pinLabelFontSize,
  busNameBox,
  placeBusNames,
  placePinLabels,
  PE_STRIPE_DASHARRAY,
  busStrokeWidth,
} from './circuit-marks';
import { placeContactIndex } from './contact-index';
import { sheetRect, type Sheet, type TitleBlockShared } from '../model/sheet';
import { exportSheetPrimitives, type ExportRegion } from './export-sheets';
import {
  continuationSheetRefs,
  fallbackAnchor,
  labelBlockWidth,
  labelLineHeight,
  labelLines,
  labelOffsetOf,
  placeLabel,
  resolveLabelFontSize,
} from './element-labels';
import { outlinePdfText } from './text-outlines';
import { placeWireTexts, wireTextBox } from './wire-labels';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PADDING = 24;
const ANNOTATION_LINE_HEIGHT = 1.25;

export interface Bbox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ExportOptions {
  /** Title used as the suggested filename / SVG <title>. */
  title?: string;
  /** Background fill (`'transparent'` skips the rect). Default white. */
  background?: string;
  /** Element label visibility. Mirrors `DiagramFile.meta.labelMode`. Default 'all'. */
  labelMode?: LabelMode;
  /**
   * Element + wire label type size. Mirrors `DiagramFile.meta.labelFontSize`.
   * Default 7 (`LABEL_FONT_SIZE`); clamped to 5…32. Pass the document's value
   * or the export silently disagrees with the canvas.
   */
  labelFontSize?: number;
  /** Free annotations from `DiagramFile.annotations` — `InternalModel`
   *  doesn't carry them, so the caller passes them through. */
  annotations?: Annotation[];
  /** Drawing sheets (`DiagramFile.sheets`), drawn beneath everything and
   *  included in the content bounds. Array order numbers them "n of N". */
  sheets?: Sheet[];
  /** Shared title-block fields (`DiagramFile.meta.titleBlock`). */
  titleBlock?: TitleBlockShared;
  /**
   * Crop to exactly this world rect: it becomes the viewBox, with no
   * padding, and width/height match it. Content outside is still emitted and
   * simply clipped by the viewBox. Used to export one sheet as a page.
   */
  region?: ExportRegion;
  /**
   * Floor, in world units, for every ink stroke in the file — wires, buses,
   * symbol outlines, annotations, the sheet frame. For a sheet enlarged by
   * `s` the host passes `PRINT_STROKE_MIN_MM * s / MM_PER_UNIT` (see
   * `sheetMinStroke`) so lines don't print fainter than 0.25 mm once the
   * page is shrunk back onto paper. Label haloes are background-coloured
   * knock-outs, not ink, and are left alone.
   */
  minStrokeWidth?: number;
  /**
   * The SVG is on its way into a PDF set with the built-in fonts: signs they
   * lack (the Δ in a residual-current device, Ω, ≥, → …) are drawn as
   * outlines, placed for Helvetica, so the page can stay vector with real
   * text. Default false: an SVG file keeps its text whole.
   */
  pdfText?: boolean;
}

export function buildExportSvg(
  model: InternalModel,
  opts: ExportOptions = {},
): string {
  let x: number, y: number, w: number, h: number;
  if (opts.region) {
    ({ x, y, w, h } = opts.region);
  } else {
    const bbox = computeContentBbox(model, opts);
    x = Math.floor(bbox.minX - PADDING);
    y = Math.floor(bbox.minY - PADDING);
    w = Math.ceil(bbox.maxX + PADDING) - x;
    h = Math.ceil(bbox.maxY + PADDING) - y;
  }
  const bg = opts.background ?? '#FFFFFF';
  const sw = strokeFloor(opts.minStrokeWidth);

  const out: string[] = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(
    `<svg xmlns="${SVG_NS}" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}">`,
  );
  if (opts.title) out.push(`  <title>${escapeXml(opts.title)}</title>`);
  if (bg !== 'transparent') {
    out.push(
      `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${bg}"/>`,
    );
  }

  // Sheets — paper frames and title blocks, beneath the drawing.
  if (opts.sheets?.length) exportSheets(out, opts.sheets, opts.titleBlock, sw);

  // Wires first (rendered behind elements). The group keeps the default ink;
  // a coloured wire overrides `stroke` on its own polyline, so an uncoloured
  // diagram emits exactly the markup it did before colours existed.
  out.push(`  <g fill="none" stroke="black" stroke-width="${sw(1)}">`);
  for (const [id, lines] of wireLines(model)) {
    const r = model.wireRenders.get(id)!;
    if (r.path.length < 2) continue;
    for (const line of lines) {
      const pts = line.map(([px, py]) => `${px},${py}`).join(' ');
      const ink = r.color ? ` stroke="${exportInk(r.color)}"` : '';
      out.push(`    <polyline points="${pts}"${ink}/>`);
      // PE (IEC 60445 green-yellow): yellow stripes over the green base, the
      // way the conductor itself looks.
      if (r.color === 'green-yellow') {
        out.push(
          `    <polyline points="${pts}" stroke="${PE_STRIPE.light}" stroke-dasharray="${PE_STRIPE_DASHARRAY}"/>`,
        );
      }
    }
  }
  out.push('  </g>');

  // Buses.
  for (const { bus, geometry } of model.buses.values()) {
    const { axis, at, span } = geometry;
    const half = span / 2;
    const x1 = axis === 'x' ? at[0] - half : at[0];
    const y1 = axis === 'x' ? at[1] : at[1] - half;
    const x2 = axis === 'x' ? at[0] + half : at[0];
    const y2 = axis === 'x' ? at[1] : at[1] + half;
    const width = sw(busStrokeWidth(model.diagramType));
    out.push(
      `  <line id="${escapeXml(bus.id)}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${exportInk(bus.color)}" stroke-width="${width}" stroke-linecap="round" fill="none"/>`,
    );
    // A PE rail is striped like a PE wire.
    if (bus.color === 'green-yellow') {
      out.push(
        `  <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${PE_STRIPE.light}" stroke-width="${width}" stroke-dasharray="${PE_STRIPE_DASHARRAY}" fill="none"/>`,
      );
    }
  }

  // Connection dots: a dot tells a connection from a crossover.
  for (const { id, at } of connectionDots(model)) {
    out.push(`  <circle${id ? ` id="${escapeXml(id)}"` : ''} cx="${at[0]}" cy="${at[1]}" r="${CONNECTION_DOT_R}" fill="black"/>`);
  }

  // Devices.
  for (const re of model.elements.values()) {
    if (!re.libraryDef) continue;
    const place = model.layout.get(re.element.id);
    if (!place) continue;
    // Floor the symbol's authored widths BEFORE compensating for its scale:
    // authored widths are world widths, which is what the floor is measured in.
    // A stroke with no width of its own defaults to 1 local unit = `scale`
    // world units, so the group carries the floor down to those too.
    const s = place.scale ?? 1;
    const inherit =
      opts.minStrokeWidth !== undefined && opts.minStrokeWidth > s
        ? ` stroke-width="${roundUp(opts.minStrokeWidth / s)}"`
        : '';
    out.push(
      `  <g id="${escapeXml(re.element.id)}" transform="${transformAttr(place)}"${inherit}>`,
    );
    out.push(
      `    ${recolorSymbol(compensateStrokes(floorSymbolStrokes(uprightSymbolText(re.libraryDef.svg, place.mirror, place.rot), sw), place.scale), re.element.color)}`,
    );
    out.push('  </g>');
  }

  // Element structural labels (ID + showOnCanvas params). Matches
  // AnnotationLayer.tsx so the export reflects what users see on the canvas.
  // The halo (paint-order: stroke against the background color) keeps labels
  // readable when they cross wires or symbols.
  const labelMode: LabelMode = opts.labelMode ?? 'all';
  const labelFs = resolveLabelFontSize(opts.labelFontSize);
  const lineHeight = labelLineHeight(labelFs);
  if (labelMode !== 'off') {
    // Off-page connectors' "→ n/N" — the same derived line the canvas shows.
    const sheetRefs = continuationSheetRefs(model.elements.values(), model.layout, opts.sheets);
    const halo = bg === 'transparent' ? '#FFFFFF' : bg;
    out.push(
      `  <g fill="black" font-family="ui-sans-serif, system-ui, sans-serif" font-size="${labelFs}" paint-order="stroke" stroke="${halo}" stroke-width="2" stroke-linejoin="round">`,
    );
    for (const re of model.elements.values()) {
      const place = model.layout.get(re.element.id);
      if (!place || !re.libraryDef) continue;
      const lines = labelLines(re, labelMode, sheetRefs.get(re.element.id));
      if (lines.length === 0) continue;
      const anchor = re.libraryDef.label ?? fallbackAnchor(re.libraryDef, labelFs);
      const {
        world: [ax, ay],
        textAnchor,
        dy,
      } = placeLabel(
        anchor,
        re.libraryDef,
        place,
        lines.length,
        labelFs,
        labelOffsetOf(re.element),
      );
      for (let i = 0; i < lines.length; i++) {
        out.push(
          `    <text x="${ax}" y="${ay + dy + i * lineHeight}" text-anchor="${textAnchor}">${escapeXml(lines[i])}</text>`,
        );
      }
    }
    // Wire labels (phase designations etc.) — anchored mid-wire, same
    // font/halo treatment as element labels, but they DO take their wire's
    // ink where an element's structural label does not (see AnnotationLayer
    // for the reasoning: a device tag is identity, a wire label is the phase
    // the colour is coding).
    //
    // `fill` is emitted only when the wire is actually coloured, so an
    // uncoloured diagram still inherits the group's `fill="black"` and its
    // bytes are unchanged.
    for (const placed of placeWireTexts(model.wireRenders, labelFs)) {
      const color = model.wireRenders.get(placed.wireId)!.color;
      const ink = color ? ` fill="${exportInk(color)}"` : '';
      const turn = placed.upward ? ` transform="rotate(-90 ${placed.world[0]} ${placed.world[1]})"` : '';
      placed.lines.forEach((line, i) => {
        out.push(
          `    <text x="${placed.world[0]}" y="${placed.world[1] + i * placed.lineHeight}" text-anchor="${placed.textAnchor}"${ink}${turn}>${escapeXml(line)}</text>`,
        );
      });
    }
    out.push('  </g>');
    // Pin designations (circuit diagrams only — empty otherwise), smaller
    // than the device tags and with a thinner halo to match.
    const pins = placePinLabels(model, labelFs);
    if (pins.length > 0) {
      out.push(
        `  <g fill="black" font-family="ui-sans-serif, system-ui, sans-serif" font-size="${pinLabelFontSize(labelFs)}" paint-order="stroke" stroke="${halo}" stroke-width="1.5" stroke-linejoin="round">`,
      );
      for (const p of pins) {
        out.push(
          `    <text x="${p.x}" y="${p.y}" text-anchor="${p.anchor}">${escapeXml(p.text)}</text>`,
        );
      }
      out.push('  </g>');
    }
    // Path numbers and the contact index (`meta.contactIndex`).
    const index = placeContactIndex(model, labelFs);
    if (index.texts.length > 0) {
      out.push(`  <g stroke="black" stroke-width="0.5">`);
      for (const l of index.lines) out.push(`    <line x1="${l.x1}" y1="${l.y1}" x2="${l.x2}" y2="${l.y2}"/>`);
      out.push('  </g>');
      out.push(`  <g fill="black" font-family="ui-sans-serif, system-ui, sans-serif" font-size="${index.fontSize}">`);
      for (const n of index.texts) {
        out.push(
          `    <text x="${n.x}" y="${n.y}" text-anchor="${n.anchor}"${n.strong ? ' font-weight="600"' : ''}>${escapeXml(n.text)}</text>`,
        );
      }
      out.push('  </g>');
    }
    // Busbar and supply-rail names, in the element-label type.
    const rails = placeBusNames(model, labelFs, labelMode);
    if (rails.length > 0) {
      out.push(
        `  <g fill="black" font-family="ui-sans-serif, system-ui, sans-serif" font-size="${labelFs}" paint-order="stroke" stroke="${halo}" stroke-width="2" stroke-linejoin="round">`,
      );
      for (const n of rails) {
        const ink = n.color ? ` fill="${exportInk(n.color)}"` : '';
        out.push(
          `    <text x="${n.x}" y="${n.y}" text-anchor="${n.anchor}"${ink}>${escapeXml(n.text)}</text>`,
        );
      }
      out.push('  </g>');
    }
  }

  // Free annotations — decoration the user drew over the diagram. Rendering
  // mirrors FreeAnnotationLayer per type; geometry comes from the shared
  // annotation-geom helpers so canvas and export can't drift apart.
  const anns = opts.annotations ?? [];
  if (anns.length > 0) {
    const halo = bg === 'transparent' ? '#FFFFFF' : bg;
    const cellBg = bg === 'transparent' ? 'none' : bg;
    const fontAttrs = `font-family="ui-sans-serif, system-ui, sans-serif" paint-order="stroke" stroke="${halo}" stroke-width="2" stroke-linejoin="round"`;
    for (const ann of anns) {
      switch (annotationKind(ann)) {
        case 'rect':
          exportRect(out, ann as RectAnnotation, fontAttrs, sw);
          break;
        case 'ellipse':
          exportEllipse(out, ann as EllipseAnnotation, fontAttrs, sw);
          break;
        case 'enclosure':
          exportEnclosure(out, ann as EnclosureAnnotation, fontAttrs, sw);
          break;
        case 'line':
          exportLine(out, ann as LineAnnotation, sw);
          break;
        case 'table':
          exportTable(out, ann as TableAnnotation, cellBg, sw);
          break;
        default:
          exportText(out, ann as TextAnnotation, fontAttrs);
          break;
      }
    }
  }

  out.push('</svg>');
  const svg = out.join('\n');
  return opts.pdfText ? outlinePdfText(svg) : svg;
}

/**
 * Recolour an inlined library symbol.
 *
 * The canvas gets this for free: `styles.css` rewrites the library's literal
 * `black` / `#000000` to `currentColor` with attribute selectors, so setting
 * `color` on the group is enough. A standalone SVG file has no stylesheet, so
 * the export has to perform the identical substitution on the markup — same
 * three literals, same two attributes, so the two paths can't disagree about
 * which parts of a symbol are ink and which are deliberate (e.g. `fill="none"`
 * stays untouched).
 *
 * A default-coloured element returns the string unchanged, which is what keeps
 * pre-colour diagrams exporting byte-for-byte as before.
 */
function recolorSymbol(svg: string, color: Annotation['color']): string {
  if (!color || color === 'default') return svg;
  const ink = exportInk(color);
  return svg.replace(
    /(stroke|fill)="(black|#000|#000000)"/gi,
    (_m, attr: string) => `${attr}="${ink}"`,
  );
}

// ---- Stroke floor ----------------------------------------------------------

/** Maps an emitted stroke width to the width written to the file. */
type StrokeFloor = (w: number) => number;

/**
 * Identity without a floor — which is what keeps a floor-less export's bytes
 * unchanged — otherwise `max(w, floor)`, rounded UP so the written value
 * never lands a hair under the floor.
 */
function strokeFloor(min: number | undefined): StrokeFloor {
  if (min === undefined || !(min > 0)) return (w) => w;
  const floor = roundUp(min);
  return (w) => (w < floor ? floor : w);
}

function roundUp(n: number): number {
  return Math.ceil(n * 10000 - 1e-6) / 10000;
}

/** Library symbols carry plain numeric `stroke-width` attributes (see
 *  `compensateStrokes`), so the same exact string rewrite applies. */
function floorSymbolStrokes(svg: string, sw: StrokeFloor): string {
  return svg.replace(
    /stroke-width="([0-9.]+)"/g,
    (m, v: string) => {
      const w = Number(v);
      const f = sw(w);
      return f === w ? m : `stroke-width="${f}"`;
    },
  );
}

// ---- Sheets (mirror SheetLayer, via sheetPrimitives) ------------------------

/**
 * Border, inner border, title-block grid and text, all in black: a printed
 * frame is ink like the rest of the export, whatever the canvas theme. The
 * text gets no halo — nothing runs under a title block.
 */
function exportSheets(
  out: string[],
  sheets: Sheet[],
  shared: TitleBlockShared | undefined,
  sw: StrokeFloor,
): void {
  for (const p of exportSheetPrimitives(sheets, shared)) {
    out.push('  <g fill="none" stroke="black">');
    for (const r of p.rects) {
      out.push(
        `    <rect x="${num(r.x)}" y="${num(r.y)}" width="${num(r.w)}" height="${num(r.h)}" stroke-width="${roundUp(sw(r.stroke))}"/>`,
      );
    }
    for (const l of p.lines) {
      out.push(
        `    <line x1="${num(l.x1)}" y1="${num(l.y1)}" x2="${num(l.x2)}" y2="${num(l.y2)}" stroke-width="${roundUp(sw(l.stroke))}"/>`,
      );
    }
    out.push('  </g>');
    for (const i of p.images) {
      // `xlink:href`: what every reader of a standalone file knows.
      out.push(
        `  <image xmlns:xlink="http://www.w3.org/1999/xlink" x="${num(i.x)}" y="${num(i.y)}" width="${num(i.w)}" height="${num(i.h)}" xlink:href="${i.src}"/>`,
      );
    }
    if (p.texts.length > 0) {
      out.push('  <g fill="black" font-family="ui-sans-serif, system-ui, sans-serif">');
      for (const t of p.texts) {
        out.push(
          `    <text x="${num(t.x)}" y="${num(t.y)}" font-size="${num(t.size)}"${t.anchor ? ` text-anchor="${t.anchor}"` : ''}>${escapeXml(t.text)}</text>`,
        );
      }
      out.push('  </g>');
    }
  }
}

/** Sheet geometry is mm × 96/25.4 — long decimals that buy nothing.
 *  (Stroke widths round UP instead, so they never dip under the floor.) */
function num(n: number): number {
  return Math.round(n * 1000) / 1000;
}

// ---- Annotation emitters (mirror FreeAnnotationLayer) ---------------------

function exportText(out: string[], ann: TextAnnotation, fontAttrs: string): void {
  if (!ann.text) return;
  const fs = ann.fontSize ?? ANN_FONT_SIZE;
  const lines = ann.text.split('\n');
  out.push(`  <g fill="${exportInk(ann.color)}" ${fontAttrs}>`);
  for (let i = 0; i < lines.length; i++) {
    const y = ann.at[1] + fs * 0.85 + i * fs * ANNOTATION_LINE_HEIGHT;
    out.push(
      `    <text x="${ann.at[0]}" y="${y}" font-size="${fs}">${escapeXml(lines[i])}</text>`,
    );
  }
  out.push('  </g>');
}

function exportRect(
  out: string[],
  ann: RectAnnotation,
  fontAttrs: string,
  sw: StrokeFloor,
): void {
  const [x, y] = ann.at;
  const [w, h] = ann.size;
  const ink = exportInk(ann.color);
  if (ann.fill === 'tint') {
    out.push(
      `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ink}" fill-opacity="${TINT_OPACITY}"/>`,
    );
  }
  out.push(
    `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${ink}" stroke-width="${sw(strokeW(ann.strokeWidth))}"${dashAttr(ann.stroke ?? 'dashed')}/>`,
  );
  exportBoxLabel(out, ann, fontAttrs);
}

function exportEllipse(
  out: string[],
  ann: EllipseAnnotation,
  fontAttrs: string,
  sw: StrokeFloor,
): void {
  const { cx, cy, rx, ry } = ellipseGeom(ann);
  const ink = exportInk(ann.color);
  if (ann.fill === 'tint') {
    out.push(
      `  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${ink}" fill-opacity="${TINT_OPACITY}"/>`,
    );
  }
  out.push(
    `  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="${ink}" stroke-width="${sw(strokeW(ann.strokeWidth))}"${dashAttr(ann.stroke)}/>`,
  );
  exportBoxLabel(out, ann, fontAttrs);
}

function exportEnclosure(
  out: string[],
  ann: EnclosureAnnotation,
  fontAttrs: string,
  sw: StrokeFloor,
): void {
  const [x, y] = ann.at;
  const [w, h] = ann.size;
  const ink = exportInk(ann.color);
  if (ann.fill === 'tint') {
    out.push(
      `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${ink}" fill-opacity="${TINT_OPACITY}"/>`,
    );
  }
  out.push(
    `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${ink}" stroke-width="${sw(strokeW(ann.strokeWidth))}"${dashAttr(ann.stroke ?? 'dashed')}/>`,
  );
  const name = enclosureNamePlacement(ann);
  if (name) {
    out.push(`  <g fill="${ink}" ${fontAttrs}>`);
    out.push(
      `    <text x="${name.x}" y="${name.y}" font-size="${name.fontSize}" font-weight="bold">${escapeXml(name.text)}</text>`,
    );
    out.push('  </g>');
  }
}

function exportBoxLabel(
  out: string[],
  ann: RectAnnotation | EllipseAnnotation,
  fontAttrs: string,
): void {
  if (!ann.label) return;
  const [x, y] = ann.at;
  out.push(`  <g fill="${exportInk(ann.color)}" ${fontAttrs}>`);
  out.push(
    `    <text x="${x + RECT_LABEL_PAD}" y="${y + RECT_LABEL_PAD + ANN_FONT_SIZE * 0.85}" font-size="${ANN_FONT_SIZE}">${escapeXml(ann.label)}</text>`,
  );
  out.push('  </g>');
}

/** `stroke-dasharray` attribute, or '' for a solid stroke. */
function dashAttr(style: Parameters<typeof strokeDash>[0]): string {
  const d = strokeDash(style);
  return d ? ` stroke-dasharray="${d}"` : '';
}

function exportLine(out: string[], ann: LineAnnotation, sw: StrokeFloor): void {
  const pts = lineAbsPoints(ann);
  if (pts.length < 2) return;
  const ink = exportInk(ann.color);
  const ptsAttr = pts.map(([px, py]) => `${px},${py}`).join(' ');
  out.push(
    `  <polyline points="${ptsAttr}" fill="none" stroke="${ink}" stroke-width="${sw(strokeW(ann.strokeWidth))}"${dashAttr(ann.stroke)}/>`,
  );
  for (const tri of lineArrowHeads(pts, ann.arrow)) {
    out.push(
      `  <polygon points="${tri.map(([px, py]) => `${px},${py}`).join(' ')}" fill="${ink}"/>`,
    );
  }
}

function exportTable(
  out: string[],
  ann: TableAnnotation,
  cellBg: string,
  sw: StrokeFloor,
): void {
  const [x, y] = ann.at;
  const ink = exportInk(ann.color);
  const [w, h] = tableSize(ann);
  const colE = tableColEdges(ann);
  const rowE = tableRowEdges(ann);
  const fs = ann.fontSize ?? ANN_FONT_SIZE;
  if (cellBg !== 'none') {
    out.push(
      `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${cellBg}"/>`,
    );
  }
  let grid = '';
  for (let c = 1; c < ann.colWidths.length; c++) {
    grid += `M${x + colE[c]} ${y}V${y + h}`;
  }
  for (let r = 1; r < ann.rowHeights.length; r++) {
    grid += `M${x} ${y + rowE[r]}H${x + w}`;
  }
  if (grid) {
    out.push(`  <path d="${grid}" fill="none" stroke="${ink}" stroke-width="${sw(0.5)}"/>`);
  }
  out.push(
    `  <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${ink}" stroke-width="${sw(1)}"/>`,
  );
  const texts: string[] = [];
  for (let r = 0; r < ann.rowHeights.length; r++) {
    for (let c = 0; c < ann.colWidths.length; c++) {
      const value = ann.cells[r]?.[c] ?? '';
      if (value === '') continue;
      const tx = x + colE[c] + TABLE_CELL_PAD_X;
      const ty = y + rowE[r] + ann.rowHeights[r] / 2 + fs * 0.35;
      texts.push(
        `    <text x="${tx}" y="${ty}" font-size="${fs}">${escapeXml(value)}</text>`,
      );
    }
  }
  if (texts.length > 0) {
    out.push(
      `  <g fill="${ink}" font-family="ui-sans-serif, system-ui, sans-serif">`,
    );
    out.push(...texts);
    out.push('  </g>');
  }
}

export function computeContentBbox(model: InternalModel, opts: ExportOptions): Bbox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const update = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };

  for (const t of model.terminals.values()) update(t.world[0], t.world[1]);
  for (const rj of model.junctions.values()) update(rj.world[0], rj.world[1]);
  for (const re of model.elements.values()) {
    const place = model.layout.get(re.element.id);
    const lib = re.libraryDef;
    if (!place || !lib) continue;
    const vb = parseViewBox(lib.viewBox);
    if (!vb) {
      update(place.at[0], place.at[1]);
      continue;
    }
    const corners: Array<[number, number]> = [
      [vb.x, vb.y],
      [vb.x + vb.w, vb.y],
      [vb.x, vb.y + vb.h],
      [vb.x + vb.w, vb.y + vb.h],
    ];
    for (const c of corners) {
      const [wx, wy] = transformPoint(c, place);
      update(wx, wy);
    }
  }
  for (const { geometry } of model.buses.values()) {
    const { axis, at, span } = geometry;
    const half = span / 2;
    if (axis === 'x') {
      update(at[0] - half, at[1]);
      update(at[0] + half, at[1]);
    } else {
      update(at[0], at[1] - half);
      update(at[0], at[1] + half);
    }
  }
  for (const r of model.wireRenders.values()) {
    for (const [x, y] of r.path) update(x, y);
  }

  // Element labels — labels can extend past the symbol's viewBox, especially
  // multi-line ones with showOnCanvas params.
  const labelMode = opts.labelMode ?? 'all';
  const labelFs = resolveLabelFontSize(opts.labelFontSize);
  const lineHeight = labelLineHeight(labelFs);
  if (labelMode !== 'off') {
    const sheetRefs = continuationSheetRefs(model.elements.values(), model.layout, opts.sheets);
    for (const re of model.elements.values()) {
      const place = model.layout.get(re.element.id);
      if (!place || !re.libraryDef) continue;
      const lines = labelLines(re, labelMode, sheetRefs.get(re.element.id));
      if (lines.length === 0) continue;
      const anchor = re.libraryDef.label ?? fallbackAnchor(re.libraryDef, labelFs);
      const {
        world: [ax, ay],
        textAnchor: align,
        dy,
      } = placeLabel(
        anchor,
        re.libraryDef,
        place,
        lines.length,
        labelFs,
        labelOffsetOf(re.element),
      );
      const w = labelBlockWidth(lines, labelFs);
      const h = lines.length * lineHeight;
      const x0 = align === 'middle' ? ax - w / 2 : align === 'end' ? ax - w : ax;
      update(x0, ay + dy - labelFs);
      update(x0 + w, ay + dy + h);
    }
    // Wire labels — offset perpendicular from the wire, so they can extend
    // past the polyline's own bbox.
    for (const placed of placeWireTexts(model.wireRenders, labelFs)) {
      if (placed.part === 'cable') {
        const b = wireTextBox(placed, labelFs, labelBlockWidth);
        update(b.x1, b.y1);
        update(b.x2, b.y2);
        continue;
      }
      const [lx, ly] = placed.world;
      const w = labelBlockWidth(placed.lines, labelFs);
      const x0 = placed.textAnchor === 'middle' ? lx - w / 2 : lx;
      update(x0, ly - labelFs);
      update(x0 + w, ly + (placed.lines.length - 1) * placed.lineHeight);
    }
    // Pin designations (circuit diagrams only).
    const pinFs = pinLabelFontSize(labelFs);
    for (const p of placePinLabels(model, labelFs)) {
      const w = labelBlockWidth([p.text], pinFs);
      const x0 = p.anchor === 'end' ? p.x - w : p.x;
      update(x0, p.y - pinFs);
      update(x0 + w, p.y);
    }
    for (const b of placeContactIndex(model, labelFs).boxes) {
      update(b.minX, b.minY);
      update(b.maxX, b.maxY);
    }
    // Busbar and rail names.
    for (const n of placeBusNames(model, labelFs, labelMode)) {
      const b = busNameBox(n, labelFs);
      update(b.x0, b.y0);
      update(b.x1, b.y1);
    }
  }

  // Free annotations — can sit anywhere on the canvas. Bounds come from the
  // shared per-type bbox helper (text uses the same width heuristic as the
  // canvas halo).
  for (const ann of opts.annotations ?? []) {
    if (annotationKind(ann) === 'text' && !(ann as TextAnnotation).text)
      continue;
    const b = annotationBBox(ann);
    update(b.minX, b.minY);
    update(b.maxX, b.maxY);
  }

  // Sheets — a frame is content: the whole-canvas export must show every
  // page border, not crop through one.
  for (const s of opts.sheets ?? []) {
    const r = sheetRect(s);
    update(r.x, r.y);
    update(r.x + r.w, r.y + r.h);
  }

  if (minX === Infinity) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }
  return { minX, minY, maxX, maxY };
}

function parseViewBox(
  s: string,
): { x: number; y: number; w: number; h: number } | null {
  const parts = s.trim().split(/\s+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return null;
  return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function downloadSvg(
  model: InternalModel,
  filename = 'diagram.svg',
  opts?: ExportOptions,
): Promise<void> {
  const xml = buildExportSvg(model, opts);
  // No await before this: the saver runs inside the user's click.
  await saveFile(
    new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }),
    filename,
    'image/svg+xml',
  );
}

/** What browsers take as one picture: the longest side and all pixels. Chrome
 *  and Firefox, Safari on a computer, an older phone. */
const PICTURE_LIMITS: readonly (readonly [side: number, pixels: number])[] = [
  [32767, 200e6],
  [16384, 67e6],
  [8192, 16.7e6],
];

/** Pixels per unit within a limit, never more than asked for. */
export const pngScale = (w: number, h: number, wanted: number, [side, pixels]: readonly [number, number]): number =>
  Math.min(wanted, side / w, side / h, Math.sqrt(pixels / (w * h)));

/**
 * Saves the drawing as a PNG. `scale` is in pixels per unit, 2 by default. A
 * drawing too large for one picture at that size comes out smaller: `scale`
 * in the answer is what it got, `smaller` whether that is less than asked for.
 * Fails with an error named `PictureTooLarge` when the browser makes no
 * picture of it at any size. `onSave` is called when the picture is made; if it
 * throws, nothing is saved.
 */
export async function downloadPng(
  model: InternalModel,
  filename = 'diagram.png',
  opts?: ExportOptions & { scale?: number; onSave?: () => void },
): Promise<{ scale: number; smaller: boolean }> {
  const xml = buildExportSvg(model, opts);
  const wanted = opts?.scale ?? 2;

  const url = URL.createObjectURL(
    new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }),
  );
  try {
    const img = await loadImage(url);
    let last = 0;
    for (const limit of PICTURE_LIMITS) {
      const scale = pngScale(img.naturalWidth, img.naturalHeight, wanted, limit);
      if (scale === last) continue;
      last = scale;
      const blob = await pictureOf(img, scale, opts?.background);
      if (!blob) continue;
      opts?.onSave?.();
      await saveFile(blob, filename, 'image/png');
      return { scale, smaller: scale < wanted };
    }
    throw Object.assign(new Error('The drawing is too large for one picture.'), { name: 'PictureTooLarge' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Null when it is more than this browser can draw. */
async function pictureOf(img: HTMLImageElement, scale: number, background: string | undefined): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // Safari gives an empty picture instead of an error.
    ctx.fillRect(canvas.width - 1, canvas.height - 1, 1, 1);
    if (!ctx.getImageData(canvas.width - 1, canvas.height - 1, 1, 1).data[3]) return null;
    ctx.clearRect(canvas.width - 1, canvas.height - 1, 1, 1);
    if (background && background !== 'transparent') {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  } catch {
    return null;
  } finally {
    // A phone has little room for such pictures: let go of it at once.
    canvas.width = canvas.height = 0;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('failed to load SVG into image'));
    img.src = src;
  });
}
