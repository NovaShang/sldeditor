/**
 * Drawing sheets (图纸页): a paper-sized frame with a title block, placed on
 * the same canvas as the drawing. A project can hold several, side by side,
 * and each exports as its own page.
 *
 * Why sheets are a model object and not annotations: SmartSLD used to build
 * the frame from three plain annotations (two rects and a table). Users then
 * hit every limit of that at once (2026-09/10 chats): a marquee over the
 * devices dragged the frame along, the title block could only be edited cell
 * by cell, nothing could export "just page 2", and a drawing larger than A4
 * could not be put "into the frame" the way CAD does with a plot scale.
 *
 * Scale, the one idea to hold on to: a sheet never moves or shrinks the user's
 * drawing. When the drawing is bigger than the paper, the FRAME grows on the
 * canvas (`scale` 1.5 = the sheet is drawn 1.5× paper size) and the export
 * shrinks the whole page back onto the paper — CAD's plot scale. Everything
 * the frame draws itself (border, title block, its text) grows with it, so it
 * prints at the same physical size on every sheet.
 *
 * Units: a canvas unit is a CSS px at 96 dpi, 1 unit = 25.4/96 mm — the same
 * convention the old annotation frame used, so its sizes carry over.
 */

import { regionOf } from './region';
import type { Annotation, DiagramFile } from './types';

export type PaperId =
  | 'a4' | 'a3' | 'a2' | 'a1'
  | 'letter' | 'legal' | 'tabloid' | 'ansi-c' | 'ansi-d' | 'ansi-e'
  | 'arch-b' | 'arch-c' | 'arch-d' | 'arch-e1' | 'arch-e';
/** Papers people choose between: ISO 216 A sizes, the US ANSI sizes (Letter
 *  and Tabloid are A and B) and the US architectural ones. */
export type PaperSeries = 'iso' | 'ansi' | 'arch';
export type SheetOrientation = 'landscape' | 'portrait';

export interface Sheet {
  id: string;
  paper: PaperId;
  orientation: SheetOrientation;
  /** Top-left corner of the sheet's outer border, world units. */
  at: [number, number];
  /**
   * Frame enlargement: the sheet is drawn `scale`× paper size on the canvas
   * and printed back at 1×. Absent → 1. Clamped to SHEET_SCALE_MIN…MAX.
   */
  scale?: number;
  /** Per-sheet title-block fields. */
  title?: string;
  number?: string;
  date?: string;
  /** Free text for the title block's "scale" cell (e.g. "NTS"). The frame
   *  enlargement above is NOT written here: on a schematic it is a plot
   *  factor, not a drawing scale, and printing "1:1.5" would mislead. */
  scaleText?: string;
  /** Typed over the automatic "2 of 5" (an "E-101"). Absent = automatic. */
  sheetNo?: string;
}

/** A picture in the title block. It is stored in the drawing itself, so it is
 *  there wherever the drawing is opened; see `titleBlockLogo`. */
export interface TitleBlockLogo {
  /** `data:image/png;base64,…` or jpeg. Nothing else is drawn. */
  src: string;
  /** Pixel size, for its proportions. */
  w: number;
  h: number;
}

/** Title-block fields shared by every sheet of the document (`meta.titleBlock`). */
export interface TitleBlockShared {
  project?: string;
  client?: string;
  designer?: string;
  checker?: string;
  /** Whose drawing it is. With this or a logo the title block has one more
   *  field, on its left; without either it is as it always was. */
  company?: string;
  logo?: TitleBlockLogo;
  /**
   * Text too long for its cell is set smaller, then on two lines. Set by the
   * first edit of a title block, so that one nobody touches keeps its look.
   */
  fit?: boolean;
  /**
   * Captions that replace the built-in, translated field names on every
   * sheet — "Elaborado por" for "Designed". Absent or empty = built-in.
   */
  labels?: Partial<Record<TitleBlockField, string>>;
  /**
   * Fields left off every sheet's title block. A field whose row partner is
   * hidden takes the whole row; a row with both hidden is dropped and the
   * block gets shorter. Absent = every field shown.
   */
  hidden?: TitleBlockField[];
}

/** Per-sheet title-block field names (on `Sheet`). */
export const SHEET_OWN_FIELDS = ['title', 'number', 'date', 'scaleText'] as const;
/** Shared title-block field names (on `meta.titleBlock`). */
export const SHEET_SHARED_FIELDS = ['project', 'client', 'designer', 'checker'] as const;
export type SheetOwnField = (typeof SHEET_OWN_FIELDS)[number];
export type SheetSharedField = (typeof SHEET_SHARED_FIELDS)[number];
/** Every field of the title block, in the order it prints (row by row). */
export const TITLE_BLOCK_FIELDS = [
  'project',
  'client',
  'title',
  'number',
  'designer',
  'checker',
  'date',
  'scaleText',
  'sheetNo',
] as const;
/** A title-block field: the typed ones plus the automatic "sheet n of N". */
export type TitleBlockField = (typeof TITLE_BLOCK_FIELDS)[number];

/** What can be typed into on the sheet itself, in Tab order. */
export type TitleBlockCell = TitleBlockField | 'company';

export function isTitleBlockField(v: unknown): v is TitleBlockField {
  return typeof v === 'string' && (TITLE_BLOCK_FIELDS as readonly string[]).includes(v);
}

/**
 * `tb` with its field settings cleaned: captions trimmed, empty ones and
 * unknown field names dropped, `hidden` de-duplicated in print order, and
 * both left out when nothing remains — so a document that never used them
 * keeps no trace of them.
 */
export function normalizeTitleBlockFields(tb: TitleBlockShared): TitleBlockShared {
  const out: TitleBlockShared = { ...tb };
  const labels: Partial<Record<TitleBlockField, string>> = {};
  for (const [k, v] of Object.entries(tb.labels ?? {})) {
    if (isTitleBlockField(k) && typeof v === 'string' && v.trim()) labels[k] = v.trim();
  }
  if (Object.keys(labels).length) out.labels = labels;
  else delete out.labels;
  const hidden = TITLE_BLOCK_FIELDS.filter((f) => (tb.hidden ?? []).includes(f));
  if (hidden.length) out.hidden = hidden;
  else delete out.hidden;
  return out;
}

// ── paper ────────────────────────────────────────────────────────────────

export const UNITS_PER_MM = 96 / 25.4;
export const MM_PER_UNIT = 25.4 / 96;

const IN = 25.4;

/** Everything a paper decides about a sheet. */
interface PaperSpec {
  label: string;
  series: PaperSeries;
  /** Landscape [width, height], mm. Portrait swaps them. */
  mm: readonly [number, number];
  title: TitleBlockSize;
}

interface TitleBlockSize {
  /** Column widths, mm: label, value, label, value. */
  cols: readonly [number, number, number, number];
  row: number;
  /** Text sizes, mm (font size, not cap height). */
  label: number;
  value: number;
  /** Width of the company field, when there is one. */
  company: number;
}

/** 180 mm wide, as ISO 7200 has it. */
const TITLE_ISO: TitleBlockSize = { cols: [20, 70, 20, 70], row: 7, label: 2.2, value: 3, company: 40 };
/** ASME Y14.1, Fig. 5-1 (sizes A to C): 6.25 x 2.00 in. Values 0.12 in high. */
const TITLE_US_SMALL: TitleBlockSize = {
  cols: [0.75 * IN, 2.375 * IN, 0.75 * IN, 2.375 * IN], row: 0.4 * IN, label: 2.2, value: 0.12 * IN, company: 1.5 * IN,
};
/** Fig. 5-2 (size D and larger): 7.62 x 2.50 in. */
const TITLE_US_LARGE: TitleBlockSize = {
  cols: [0.94 * IN, 2.87 * IN, 0.94 * IN, 2.87 * IN], row: 0.5 * IN, label: 2.75, value: 0.15 * IN, company: 2 * IN,
};

const iso = (label: string, w: number, h: number): PaperSpec => ({ label, series: 'iso', mm: [w, h], title: TITLE_ISO });
const us = (label: string, series: PaperSeries, wIn: number, hIn: number): PaperSpec => ({
  label,
  series,
  mm: [wIn * IN, hIn * IN],
  title: hIn >= 22 ? TITLE_US_LARGE : TITLE_US_SMALL,
});

const PAPERS: Record<PaperId, PaperSpec> = {
  a4: iso('A4', 297, 210),
  a3: iso('A3', 420, 297),
  a2: iso('A2', 594, 420),
  a1: iso('A1', 841, 594),
  letter: us('Letter', 'ansi', 11, 8.5),
  legal: us('Legal', 'ansi', 14, 8.5),
  tabloid: us('Tabloid', 'ansi', 17, 11),
  'ansi-c': us('ANSI C', 'ansi', 22, 17),
  'ansi-d': us('ANSI D', 'ansi', 34, 22),
  'ansi-e': us('ANSI E', 'ansi', 44, 34),
  'arch-b': us('ARCH B', 'arch', 18, 12),
  'arch-c': us('ARCH C', 'arch', 24, 18),
  'arch-d': us('ARCH D', 'arch', 36, 24),
  'arch-e1': us('ARCH E1', 'arch', 42, 30),
  'arch-e': us('ARCH E', 'arch', 48, 36),
};
const spec = (paper: PaperId): PaperSpec => PAPERS[paper] ?? PAPERS.a4;
const byPaper = <T>(get: (s: PaperSpec) => T) =>
  Object.fromEntries(Object.entries(PAPERS).map(([id, s]) => [id, get(s)])) as Record<PaperId, T>;

export const PAPER_MM: Record<PaperId, readonly [number, number]> = byPaper((s) => s.mm);
/** ISO first, each series from small to large. */
export const PAPER_ORDER: readonly PaperId[] = Object.keys(PAPERS) as PaperId[];
export const PAPER_LABEL: Record<PaperId, string> = byPaper((s) => s.label);

export function isPaperId(v: unknown): v is PaperId {
  return typeof v === 'string' && Object.hasOwn(PAPERS, v);
}
export const paperSeries = (paper: PaperId): PaperSeries => spec(paper).series;
/** US papers are measured in inches, and so is what is printed on them. */
export const isInchPaper = (paper: PaperId): boolean => spec(paper).series !== 'iso';

/** "11 × 17 in", "297 × 420 mm": the short side first, as both are said. */
export function paperSizeText(paper: PaperId): string {
  const [long, short] = spec(paper).mm;
  return isInchPaper(paper) ? `${+(short / IN).toFixed(2)} × ${+(long / IN).toFixed(2)} in` : `${short} × ${long} mm`;
}

/** The papers of a series, small to large; those larger than `paper` follow
 *  it. Legal is as high as Letter, so it is not a step up. */
export function largerPapers(paper: PaperId): PaperId[] {
  const same = PAPER_ORDER.filter((p) => paperSeries(p) === paperSeries(paper) && (p !== 'legal' || paper === 'legal'));
  return same.slice(same.indexOf(paper));
}

/** The paper series to offer first: that of the sheets the drawing has, else
 *  US papers for ANSI symbols and where Letter is what printers hold. */
export function defaultPaperSeries(d: DiagramFile): PaperSeries {
  const last = d.sheets?.[d.sheets.length - 1];
  if (last) return paperSeries(last.paper);
  return d.meta?.symbolStandard === 'ansi' || usesLetterPaper() ? 'ansi' : 'iso';
}

/** Every series, the default one first. */
export function paperSeriesOrder(d: DiagramFile): PaperSeries[] {
  const first = defaultPaperSeries(d);
  const all: PaperSeries[] = first === 'iso' ? ['iso', 'ansi', 'arch'] : ['ansi', 'arch', 'iso'];
  return [first, ...all.filter((s) => s !== first)];
}

/** Countries on Letter paper (Unicode CLDR, paperSize US-Letter). */
const LETTER_REGIONS = new Set(['US', 'CA', 'MX', 'BZ', 'CL', 'CO', 'CR', 'GT', 'NI', 'PA', 'PH', 'PR', 'SV', 'VE']);

/** Whether printers here hold Letter paper (`regionOf`). */
export function usesLetterPaper(languages?: readonly string[], timeZone?: string): boolean {
  const region = regionOf(languages, timeZone);
  return region !== undefined && LETTER_REGIONS.has(region);
}

/** Border inset on ISO paper, mm. 10 all round is the common minimum on ISO
 *  5457 sheets. */
export const SHEET_MARGIN_MM = 10;
/** Border inset of any paper, mm: on US sizes 0.50 in (ASME Y14.1, Table 4-1). */
export const sheetMarginMm = (paper: PaperId): number => (isInchPaper(paper) ? 0.5 * IN : SHEET_MARGIN_MM);
/** Gap between sheets placed side by side, mm (times the sheet's scale). */
export const SHEET_GAP_MM = 20;

/**
 * Below 1 the frame is drawn smaller than the paper and the export blows the
 * page back up: a small drawing then prints large instead of sitting in a
 * corner of an A4. Only "fit drawing to sheet" goes there — adding a sheet
 * or "nice" fitting never shrinks a frame below paper size.
 */
export const SHEET_SCALE_MIN = 0.5;
export const SHEET_SCALE_MAX = 20;
/** Enlargements offered when fitting a frame to a drawing, so the user sees
 *  "1 : 1.5", not "1 : 1.4373". */
export const NICE_SCALES = [1, 1.25, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20] as const;

export function clampSheetScale(s: unknown): number {
  if (typeof s !== 'number' || !Number.isFinite(s) || s <= 0) return 1;
  return Math.min(SHEET_SCALE_MAX, Math.max(SHEET_SCALE_MIN, s));
}

/** Paper size in mm, oriented. */
export function paperMm(paper: PaperId, orientation: SheetOrientation): [number, number] {
  const [long, short] = spec(paper).mm;
  return orientation === 'portrait' ? [short, long] : [long, short];
}

/** The sheet's outer border on the canvas: `{ x, y, w, h }`, world units. */
export function sheetRect(sheet: Sheet): { x: number; y: number; w: number; h: number } {
  const [wmm, hmm] = paperMm(sheet.paper, sheet.orientation);
  const s = clampSheetScale(sheet.scale);
  return { x: sheet.at[0], y: sheet.at[1], w: wmm * UNITS_PER_MM * s, h: hmm * UNITS_PER_MM * s };
}

/** "1 : 1.5" style; a frame smaller than the paper reads "2 : 1". */
export function formatSheetScale(scale: number | undefined): string {
  const s = clampSheetScale(scale);
  const fmt = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
  return s < 1 ? `${fmt(1 / s)} : 1` : `1 : ${fmt(s)}`;
}

// ── title block geometry (mm at scale 1, bottom-right of the inner border) ──

/** Sizes of the title block on a paper; the constants are those of ISO paper. */
export const titleBlockSize = (paper: PaperId): TitleBlockSize => spec(paper).title;
/** Column widths: label, value, label, value. */
export const TITLE_COLS_MM = TITLE_ISO.cols;
export const TITLE_ROW_MM = TITLE_ISO.row;
export const TITLE_ROWS = 5;
export const TITLE_W_MM = TITLE_COLS_MM.reduce((a, b) => a + b, 0);
export const TITLE_H_MM = TITLE_ROW_MM * TITLE_ROWS;
/** Text sizes inside the title block, mm (font size, not cap height). */
export const TITLE_LABEL_FONT_MM = TITLE_ISO.label;
export const TITLE_VALUE_FONT_MM = TITLE_ISO.value;
/** The company field stands at least this many rows high. */
export const COMPANY_MIN_ROWS = 3;

/** Longest `TitleBlockLogo.src` that is drawn and stored, characters. A logo
 *  prints about 36 mm wide; at 300 dpi that takes 10 to 30 KB. */
export const LOGO_MAX_CHARS = 64 * 1024;

/** The logo to draw, or nothing: a file may hold anything under this name, and
 *  a shared drawing must not make its reader load something from elsewhere. */
export function titleBlockLogo(tb: TitleBlockShared | undefined): TitleBlockLogo | undefined {
  const l = tb?.logo;
  return l && typeof l.src === 'string' && l.w > 0 && l.h > 0 && l.src.length <= LOGO_MAX_CHARS &&
    /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(l.src)
    ? l
    : undefined;
}

/**
 * The drawing area a sheet leaves for content: inside the inner border and
 * above the title block band (world units). Used to fit a frame around a
 * drawing so nothing lands under the title block.
 */
export function sheetContentArea(sheet: Sheet): { x: number; y: number; w: number; h: number } {
  const r = sheetRect(sheet);
  const k = UNITS_PER_MM * clampSheetScale(sheet.scale);
  const m = sheetMarginMm(sheet.paper) * k;
  const title = titleBlockSize(sheet.paper).row * TITLE_ROWS;
  return { x: r.x + m, y: r.y + m, w: r.w - 2 * m, h: r.h - 2 * m - (title + 5) * k };
}

/** The inner border and the title block in its corner, world units. */
export function sheetFrame(sheet: Sheet): Record<'frame' | 'title', { x: number; y: number; w: number; h: number }> {
  const r = sheetRect(sheet);
  const k = UNITS_PER_MM * clampSheetScale(sheet.scale);
  const m = sheetMarginMm(sheet.paper) * k;
  const frame = { x: r.x + m, y: r.y + m, w: r.w - 2 * m, h: r.h - 2 * m };
  const { cols, row } = titleBlockSize(sheet.paper);
  const [w, h] = [cols.reduce((a, b) => a + b, 0) * k, row * TITLE_ROWS * k];
  return { frame, title: { x: frame.x + frame.w - w, y: frame.y + frame.h - h, w, h } };
}

// ── legibility ───────────────────────────────────────────────────────────

/** Label font size the editor uses when `meta.labelFontSize` is absent. */
export const DEFAULT_LABEL_FONT = 7;
/**
 * Printed text below this font size (mm) is flagged. 1.8 mm is the smallest
 * nominal size in ISO 3098; the editor's default 7-unit labels print at
 * 1.85 mm on a 1:1 sheet, so a plain sheet is fine and the warning appears
 * exactly when a frame is enlarged and the labels shrink on paper.
 */
export const PRINT_TEXT_MIN_MM = 1.8;
/** A printed height as it is said for that paper: "1.8 mm", "0.07 in (1.8 mm)".
 *  Rounded down, so that 1.79 never reads as the 1.8 it misses. */
export function printedSizeText(mm: number, paper: PaperId, locale?: string): string {
  const fmt = (v: number, digits: number) =>
    new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(
      Math.floor(v * 10 ** digits + 1e-6) / 10 ** digits,
    );
  const metric = `${fmt(mm, 1)} mm`;
  const text = isInchPaper(paper) ? `${fmt(mm / IN, 2)} in (${metric})` : metric;
  // Kept in one piece inside a line that runs from right to left.
  return /^(ar|he|fa)\b/.test(locale ?? '') ? `\u2066${text}\u2069` : text;
}
/** What "enlarge labels for print" aims for (common minimum on drawings). */
export const PRINT_TEXT_TARGET_MM = 2.5;
/** Thinnest printed line the export keeps (mm). */
export const PRINT_STROKE_MIN_MM = 0.25;

/** Printed size (mm) of text `fontUnits` tall on a sheet at `scale`. */
export function printedMm(fontUnits: number, scale: number | undefined): number {
  return (fontUnits * MM_PER_UNIT) / clampSheetScale(scale);
}

/** Label font size (units) that prints at the target size on this sheet. */
export function labelFontForPrint(scale: number | undefined): number {
  return Math.ceil((PRINT_TEXT_TARGET_MM * clampSheetScale(scale)) / MM_PER_UNIT);
}

// ── fitting ──────────────────────────────────────────────────────────────

/**
 * Smallest NICE_SCALES enlargement whose content area holds a box of
 * `w × h` world units on this paper. Beyond the list, the exact ratio.
 */
export function fitScale(
  w: number,
  h: number,
  paper: PaperId,
  orientation: SheetOrientation,
): number {
  const probe: Sheet = { id: '', paper, orientation, at: [0, 0], scale: 1 };
  const a = sheetContentArea(probe);
  const need = Math.max(w / a.w, h / a.h, 1);
  const nice = NICE_SCALES.find((s) => s >= need - 1e-9);
  return clampSheetScale(nice ?? Math.ceil(need));
}

/**
 * Clear paper (mm) "Fit drawing to sheet" keeps between the drawing's ink —
 * labels included — and the edge of the drawing area, so the outermost
 * busbar or label never touches the inner frame line or the title block.
 */
export const FIT_MARGIN_MM = 3;

/**
 * The exact enlargement at which a box of `w × h` world units fills this
 * paper's drawing area — the larger of the two ratios, rounded UP to 1/100
 * so the box still fits. Below 1 when the drawing is smaller than the paper
 * (it then prints enlarged), clamped to SHEET_SCALE_MIN…MAX.
 *
 * `marginMm` is clear paper kept on every side of the box. It is paper, not
 * drawing units, so in world units it grows with the enlargement; the scale
 * is solved with it directly: `w + 2·m·k·s ≤ W·k·s` ⇔ `s ≥ w / ((W − 2m)·k)`.
 *
 * Unlike `fitScale` there is no rounding to a nice step: on a schematic the
 * enlargement is a plot factor nobody reads off the sheet (it is not written
 * into the title block), and rounding 2.05 up to 2.5 would print everything
 * 18 % smaller than the paper allows.
 */
export function fillScale(
  w: number,
  h: number,
  paper: PaperId,
  orientation: SheetOrientation,
  marginMm = 0,
): number {
  if (!(w > 0) && !(h > 0)) return 1;
  const probe: Sheet = { id: '', paper, orientation, at: [0, 0], scale: 1 };
  const a = sheetContentArea(probe);
  const m = 2 * Math.max(0, marginMm) * UNITS_PER_MM;
  const aw = Math.max(1, a.w - m);
  const ah = Math.max(1, a.h - m);
  const need = Math.max((w > 0 ? w : 0) / aw, (h > 0 ? h : 0) / ah);
  return clampSheetScale(Math.ceil(need * 100 - 1e-6) / 100);
}

/** What `fitDrawingToSheet` settles on for one sheet. */
export interface SheetFit {
  orientation: SheetOrientation;
  scale: number;
  at: [number, number];
}

/**
 * Fit a drawing (world `box`) to a sheet of `paper`: the enlargement that
 * makes it fill the drawing area less `marginMm` of clear paper on every
 * side (`fillScale`), and the corner that centres it there. `orientation:
 * 'auto'` takes whichever of landscape / portrait lets the drawing print
 * larger (a tie keeps `prefer`). The drawing never moves — only the frame
 * does. `box` should be the drawing's ink, labels included.
 */
export function fitBoxToSheet(
  box: { minX: number; minY: number; maxX: number; maxY: number },
  paper: PaperId,
  orientation: SheetOrientation | 'auto',
  prefer: SheetOrientation = 'landscape',
  marginMm: number = FIT_MARGIN_MM,
): SheetFit {
  // +1 unit: `sheetAroundBox` rounds the corner to whole units, which can
  // push the box up to half a unit towards one edge and eat into the margin.
  const pad = marginMm > 0 ? 1 : 0;
  const w = box.maxX - box.minX + pad;
  const h = box.maxY - box.minY + pad;
  let o: SheetOrientation = orientation === 'auto' ? prefer : orientation;
  if (orientation === 'auto') {
    const other: SheetOrientation = prefer === 'landscape' ? 'portrait' : 'landscape';
    if (fillScale(w, h, paper, other, marginMm) < fillScale(w, h, paper, prefer, marginMm)) o = other;
  }
  const scale = fillScale(w, h, paper, o, marginMm);
  return { orientation: o, scale, at: sheetAroundBox(box, paper, o, scale) };
}

/**
 * The document label size (units) that keeps labels legible on a sheet at
 * `scale`, or `undefined` when `current` already prints at
 * PRINT_TEXT_MIN_MM or more. Never lower than `current`, capped at 32 (the
 * editor's largest label size) — past that, the paper is too small for the
 * drawing and no label size can help.
 */
export function legibleLabelFont(current: number, scale: number | undefined): number | undefined {
  if (printedMm(current, scale) >= PRINT_TEXT_MIN_MM) return undefined;
  const size = Math.min(32, Math.max(5, labelFontForPrint(scale)));
  return size > current ? size : undefined;
}

/**
 * Where a sheet goes so its content area is centred on `box` (world
 * `{ minX, minY, maxX, maxY }`).
 */
export function sheetAroundBox(
  box: { minX: number; minY: number; maxX: number; maxY: number },
  paper: PaperId,
  orientation: SheetOrientation,
  scale: number,
): [number, number] {
  const probe: Sheet = { id: '', paper, orientation, at: [0, 0], scale };
  const a = sheetContentArea(probe);
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  return [Math.round(cx - (a.x + a.w / 2)), Math.round(cy - (a.y + a.h / 2))];
}

/** A fresh `S<n>` id not used by any sheet. */
export function nextSheetId(sheets: readonly Sheet[] | undefined): string {
  const used = new Set((sheets ?? []).map((s) => s.id));
  let n = 1;
  while (used.has(`S${n}`)) n++;
  return `S${n}`;
}

/** Index of the sheet whose border contains the point, or -1. */
export function sheetIndexAt(sheets: readonly Sheet[] | undefined, p: readonly [number, number]): number {
  return (sheets ?? []).findIndex((s) => {
    const r = sheetRect(s);
    return p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h;
  });
}

// ── the old annotation frame ─────────────────────────────────────────────

/** Ids SmartSLD gave the three annotations of its pre-sheet frame. */
export const LEGACY_FRAME_IDS = { border: 'frame_border', inner: 'frame_inner', title: 'frame_title' } as const;

/**
 * Turn the old three-annotation frame into sheet 1, unchanged in place and
 * size, carrying over what was typed into its title table. Returns the input
 * untouched when there is nothing to migrate (no frame, or sheets already).
 *
 * The old table's rows were, in order: title, drawing no., date, scale,
 * drawn by (see SmartSLD's `drawing-frame.ts`); its sizes were exact ISO
 * paper at 1 unit = 1 CSS px.
 */
export function migrateLegacyFrame(d: DiagramFile): DiagramFile {
  if (d.sheets?.length) return d;
  const anns = d.annotations ?? [];
  const isoPapers = PAPER_ORDER.filter((p) => paperSeries(p) === 'iso');
  const border = anns.find((a) => a.id === LEGACY_FRAME_IDS.border) as
    | (Annotation & { type: 'rect'; size: [number, number] })
    | undefined;
  if (!border || (border as { type?: string }).type !== 'rect') return d;
  const [bw, bh] = border.size;
  let best: { paper: PaperId; orientation: SheetOrientation; err: number } | null = null;
  for (const paper of isoPapers) {
    for (const orientation of ['landscape', 'portrait'] as const) {
      const [w, h] = paperMm(paper, orientation).map((v) => v * UNITS_PER_MM);
      const err = Math.abs(w - bw) / w + Math.abs(h - bh) / h;
      if (!best || err < best.err) best = { paper, orientation, err };
    }
  }
  // Not one of ours (a user rect that happens to carry the id): leave it.
  if (!best || best.err > 0.05) return d;
  const title = anns.find((a) => a.id === LEGACY_FRAME_IDS.title) as
    | { cells?: string[][] }
    | undefined;
  const cell = (r: number) => {
    const v = title?.cells?.[r]?.[1];
    return typeof v === 'string' && v.trim() ? v : undefined;
  };
  const sheet: Sheet = {
    id: 'S1',
    paper: best.paper,
    orientation: best.orientation,
    at: [border.at[0], border.at[1]],
    ...(cell(0) ? { title: cell(0) } : {}),
    ...(cell(1) ? { number: cell(1) } : {}),
    ...(cell(2) ? { date: cell(2) } : {}),
    ...(cell(3) ? { scaleText: cell(3) } : {}),
  };
  const designer = cell(4);
  const drop = new Set<string>(Object.values(LEGACY_FRAME_IDS));
  return {
    ...d,
    sheets: [sheet],
    annotations: anns.filter((a) => !drop.has(a.id)),
    ...(designer
      ? { meta: { ...d.meta, titleBlock: { ...d.meta?.titleBlock, designer: d.meta?.titleBlock?.designer ?? designer } } }
      : {}),
  };
}
