/**
 * What a sheet draws — outer border, inner border, title block and its text —
 * as plain world-coordinate primitives. The canvas layer and every exporter
 * (SVG / PNG / PDF / DXF) render from this one function, so the frame on
 * screen and the frame on paper can never disagree.
 */

import { layoutCellText } from './title-text';
import {
  COMPANY_MIN_ROWS,
  UNITS_PER_MM,
  clampSheetScale,
  sheetMarginMm,
  sheetRect,
  titleBlockLogo,
  titleBlockSize,
  type Sheet,
  type TitleBlockCell,
  type TitleBlockField,
  type TitleBlockShared,
} from './sheet';

export interface SheetRectPrim {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Stroke width, world units. */
  stroke: number;
}
export interface SheetLinePrim {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: number;
}
export interface SheetTextPrim {
  x: number;
  /** Baseline. */
  y: number;
  text: string;
  /** Font size, world units. */
  size: number;
  /** `'label'` = field name (muted), `'value'` = what the user typed. */
  role: 'label' | 'value';
  /** `x` is the middle of the text. Absent: its start. */
  anchor?: 'middle';
}
export interface SheetImagePrim {
  x: number;
  y: number;
  w: number;
  h: number;
  src: string;
}
/** A value cell of the title block: what a click on it edits. */
export interface SheetCellPrim {
  field: TitleBlockCell;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SheetPrimitives {
  /** Outer border (index 0) and inner border (index 1). */
  rects: SheetRectPrim[];
  /** Title block outline and grid. */
  lines: SheetLinePrim[];
  texts: SheetTextPrim[];
  /** The logo, when the title block has one. */
  images: SheetImagePrim[];
  /** Value cells, in Tab order. */
  cells: SheetCellPrim[];
  /** Title block outline, world units — the clickable "title block" area. */
  titleBlock: { x: number; y: number; w: number; h: number };
}

/** Field names, already translated by the caller. */
export type SheetFieldLabels = Record<TitleBlockField, string>;

/** Title-block rows: [left field, right field]; `sheetNo` spans the last row. */
const ROWS: [TitleBlockField, TitleBlockField | null][] = [
  ['project', 'client'],
  ['title', 'number'],
  ['designer', 'checker'],
  ['date', 'scaleText'],
  ['sheetNo', null],
];

/**
 * @param labels   built-in field names, translated by the caller; the
 *                 document's own captions (`shared.labels`) win over them.
 * @param sheetOf  the "sheet n of N" text, already formatted by the caller.
 */
export function sheetPrimitives(
  sheet: Sheet,
  shared: TitleBlockShared | undefined,
  labels: SheetFieldLabels,
  sheetOf: string,
): SheetPrimitives {
  const r = sheetRect(sheet);
  const k = UNITS_PER_MM * clampSheetScale(sheet.scale);
  const m = sheetMarginMm(sheet.paper) * k;
  const size = titleBlockSize(sheet.paper);
  const thick = 0.5 * k; // ≈ 0.5 mm printed
  const thin = 0.25 * k;

  const rects: SheetRectPrim[] = [
    { x: r.x, y: r.y, w: r.w, h: r.h, stroke: thin },
    { x: r.x + m, y: r.y + m, w: r.w - 2 * m, h: r.h - 2 * m, stroke: thick },
  ];

  // The rows that print: hidden fields drop out, a row left with one field
  // gives it the whole row (as `sheetNo` always has), an empty row goes and
  // the block shrinks towards the bottom border. With nothing hidden this is
  // ROWS unchanged, and the primitives below come out exactly as they did
  // before fields could be hidden.
  const hidden = new Set(shared?.hidden ?? []);
  const rows = ROWS.map((row) => row.filter((f): f is TitleBlockField => !!f && !hidden.has(f))).filter(
    (row) => row.length > 0,
  );

  const logo = titleBlockLogo(shared);
  const company = shared?.company?.trim();
  const colsMm = [...size.cols];
  // The company field stands left of the rest. Where the paper is too narrow
  // for both (A4 and Letter upright), the value cells give way.
  const companyW = logo || company ? size.company * k : 0;
  const over = colsMm.reduce((a, b) => a + b, 0) + companyW / k - (r.w - 2 * m) / k;
  if (companyW > 0 && over > 0) {
    colsMm[1] -= over / 2;
    colsMm[3] -= over / 2;
  }

  const cols = colsMm.map((c) => c * k);
  const tw = cols.reduce((a, b) => a + b, 0);
  const rh = size.row * k;
  const th = rh * rows.length;
  const tx = r.x + r.w - m - tw;
  const ty = r.y + r.h - m - th;
  const colX = [tx, tx + cols[0], tx + cols[0] + cols[1], tx + cols[0] + cols[1] + cols[2]];

  const lines: SheetLinePrim[] = [];
  if (rows.length > 0) {
    // Outline (top and left; right/bottom are the inner border).
    lines.push({ x1: tx, y1: ty, x2: tx + tw, y2: ty, stroke: thick });
    lines.push({ x1: tx, y1: ty, x2: tx, y2: ty + th, stroke: thick });
  }
  for (let i = 1; i < rows.length; i++) {
    lines.push({ x1: tx, y1: ty + i * rh, x2: tx + tw, y2: ty + i * rh, stroke: thin });
  }
  // Column rules, one line per run of rows that has the column: the label
  // rule runs the full height; the two right-hand rules only through rows
  // with two fields (a one-field row's value spans the rest).
  for (let c = 1; c < 4; c++) {
    const has = (row: TitleBlockField[]) => c === 1 || row.length === 2;
    for (let i = 0; i < rows.length; i++) {
      if (!has(rows[i]) || (i > 0 && has(rows[i - 1]))) continue;
      let end = i;
      while (end + 1 < rows.length && has(rows[end + 1])) end++;
      lines.push({ x1: colX[c], y1: ty + i * rh, x2: colX[c], y2: ty + (end + 1) * rh, stroke: thin });
    }
  }

  const value = (f: TitleBlockField): string => {
    if (f === 'sheetNo') return sheet.sheetNo?.trim() || sheetOf;
    if (f === 'project' || f === 'client' || f === 'designer' || f === 'checker') return shared?.[f] ?? '';
    return sheet[f] ?? '';
  };
  const caption = (f: TitleBlockField): string => shared?.labels?.[f]?.trim() || labels[f];
  const pad = 1.5 * k;
  const labelSize = size.label * k;
  const valueSize = size.value * k;
  const texts: SheetTextPrim[] = [];
  const cells: SheetCellPrim[] = [];
  const images: SheetImagePrim[] = [];

  const ch = rh * Math.max(rows.length, COMPANY_MIN_ROWS);
  const cx = tx - companyW + (rows.length === 0 ? tw : 0);
  const cy = r.y + r.h - m - ch;
  if (companyW > 0) {
    lines.push({ x1: cx, y1: cy, x2: cx + companyW, y2: cy, stroke: thick });
    lines.push({ x1: cx, y1: cy, x2: cx, y2: cy + ch, stroke: thick });
    if (rows.length > 0 && ch > th) {
      lines.push({ x1: tx, y1: cy, x2: tx, y2: ty, stroke: thick });
    }
    cells.push({ field: 'company', x: cx, y: cy, w: companyW, h: ch });
    const gap = 2 * k;
    const room = ch - 2 * gap;
    const name = company
      ? layoutCellText(company, companyW - 2 * gap, logo ? room * 0.4 : room, valueSize * (logo ? 1 : 1.2), { lines: logo ? 2 : 4 })
      : [];
    const step = (name[0]?.size ?? 0) * 1.2;
    const nameH = name.length * step;
    if (logo) {
      const boxH = room - (name.length ? nameH + gap / 2 : 0);
      const f = Math.min((companyW - 2 * gap) / logo.w, boxH / logo.h);
      const [w, h] = [logo.w * f, logo.h * f];
      images.push({ x: cx + (companyW - w) / 2, y: cy + gap + (boxH - h) / 2, w, h, src: logo.src });
    }
    const top = logo ? cy + ch - gap - nameH : cy + (ch - nameH) / 2;
    name.forEach((l, i) =>
      texts.push({ x: cx + companyW / 2, y: top + i * step + l.size * 0.95, text: l.text, size: l.size, role: 'value', anchor: 'middle' }),
    );
  }

  rows.forEach((row, i) => {
    const y = ty + i * rh;
    row.forEach((f, j) => {
      const c = j * 2;
      const name = caption(f);
      // The document's own captions can be any length.
      const said = shared?.fit && shared.labels?.[f] ? layoutCellText(name, cols[c] - 2 * pad, rh, labelSize, { last: 0.82 }) : [{ text: name, size: labelSize }];
      said.forEach((l, n) =>
        texts.push({
          x: colX[c] + pad,
          y: y + rh / 2 + valueSize * 0.35 + (n - (said.length - 1) / 2) * l.size * 1.15,
          text: l.text,
          size: l.size,
          role: 'label',
        }),
      );
      const w = (row.length === 1 ? tx + tw : colX[c + 2] ?? tx + tw) - colX[c + 1];
      cells.push({ field: f, x: colX[c + 1], y, w, h: rh });
      const v = value(f);
      if (!v) return;
      const set = shared?.fit ? layoutCellText(v, w - 2 * pad, rh, valueSize) : [{ text: v, size: valueSize }];
      const step = set[0].size * 1.15;
      set.forEach((l, n) =>
        texts.push({
          x: colX[c + 1] + pad,
          y: y + rh / 2 + l.size * 0.35 + (n - (set.length - 1) / 2) * step,
          text: l.text,
          size: l.size,
          role: 'value',
        }),
      );
    });
  });

  const bx = companyW > 0 ? cx : tx;
  const by = companyW > 0 ? Math.min(cy, ty) : ty;
  return {
    rects,
    lines,
    texts,
    images,
    cells,
    titleBlock: { x: bx, y: by, w: r.x + r.w - m - bx, h: r.y + r.h - m - by },
  };
}
