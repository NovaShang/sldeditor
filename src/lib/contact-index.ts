/**
 * The contact index of a circuit diagram: the current paths numbered along the
 * drawing, and under each coil where its contacts are, NO on the left and NC
 * on the right. "5" is path 5 of this sheet; in a drawing of several sheets it
 * is "2.5", path 5 of sheet 2.
 *
 * On a sheet it keeps inside the frame and off the title block: closer to the
 * drawing or above it where there is no room below.
 *
 * Worked out once here for the canvas and every export. Only for documents
 * that ask for it (`meta.contactIndex`).
 */

import type { InternalModel } from '../compiler/internal-model';
import { targetBox } from '../health/present';
import { sheetFrame, sheetIndexAt, sheetRect, type Sheet } from '../model/sheet';
import { annotationBBox } from './annotation-geom';
import { pinLabelFontSize } from './circuit-marks';
import { devicesOf, drawingGrid, type Device, type DeviceContact, type PageGrid } from './operators';

export interface IndexText {
  text: string;
  /** Baseline anchor in world coordinates. */
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  /** Bold on the canvas and in SVG: a path number. */
  strong?: boolean;
  /** The coil it is about. */
  of?: string;
}

export interface ContactIndex {
  texts: IndexText[];
  lines: { x1: number; y1: number; x2: number; y2: number; of?: string }[];
  /** Its extent, one box per sheet, or per circuit where several stand above
   *  each other. */
  boxes: { minX: number; minY: number; maxX: number; maxY: number }[];
  fontSize: number;
}

/** Clear of the drawing, and between one row and the next, in font sizes. */
const AIR = 2.2;
/** The same where there is little room. */
const TIGHT = 1;
const ROW = 1.25;
const CHAR = 0.58;

const round = (n: number) => Math.round(n * 100) / 100;

/** "5", with several sheets "2.5", and "?.5" on none of them. */
export function contactPlace(c: Pick<DeviceContact, 'sheet' | 'column'>, sheets: number): string {
  if (c.column === null) return '';
  return sheets > 1 ? `${c.sheet ?? '?'}.${c.column}` : String(c.column);
}

export function placeContactIndex(m: InternalModel, labelFontSize: number): ContactIndex {
  const fs = pinLabelFontSize(labelFontSize);
  const out: ContactIndex = { texts: [], lines: [], boxes: [], fontSize: fs };
  const wanted = m.contactIndex;
  if (!wanted) return out;
  const { sheets, annotations = [] } = wanted;
  const count = sheets?.length ?? 0;
  const grid = drawingGrid(m, sheets);
  /** What is printed for each coil, and on which pages that points. */
  const tables: { coil: string; page: PageGrid; column: number; no: string[]; nc: string[] }[] = [];
  const named = new Set<PageGrid>();
  const list = (d: Device, forms: readonly string[]) =>
    d.contacts
      .filter((c) => forms.includes(c.form) && c.column !== null)
      .sort((a, b) => (a.sheet ?? 0) - (b.sheet ?? 0) || a.column! - b.column!)
      .map((c) => {
        named.add(grid.of.get(c.id)!.page);
        return contactPlace(c, count);
      });
  for (const d of devicesOf(m, sheets)) {
    // Whose contacts they are is not known.
    if (d.family !== 'coil' || d.clash) continue;
    const place = grid.of.get(d.operators[0]);
    // A changeover opens one way and closes the other.
    const [no, nc] = [list(d, ['no', 'co']), list(d, ['nc', 'co'])];
    if (!place || no.length + nc.length === 0) continue;
    named.add(place.page);
    tables.push({ coil: d.operators[0], page: place.page, column: place.column, no, nc });
  }

  const onPage = (page: PageGrid) => named.has(page) || grid.pages.some((p) => p.sheet === page.sheet && named.has(p));
  const drawn = grid.pages.flatMap((page) => {
    const box = onPage(page) ? inkOf(m, grid.of, page, sheets) : null;
    return box ? [{ page, box }] : [];
  });
  const notes = annotations.map((a) => annotationBBox(a));
  for (const { page, box } of drawn) {
    const own = tables.filter((t) => t.page === page);
    const rows = (t: (typeof tables)[number]) => Math.max(t.no.length, t.nc.length);
    // Several coils in one path stand below each other and say who they are.
    const inPath = new Map<number, typeof tables>();
    for (const t of own) inPath.set(t.column, [...(inPath.get(t.column) ?? []), t]);
    const before = page.before ?? 0;
    const height = (ts: typeof tables) =>
      ts.reduce((h, t) => h + (rows(t) + 1) * ROW * fs + (ts.length > 1 ? ROW * fs : 0) + 0.6 * fs, 0);

    /** A ladder: numbers before the rungs, the index after them, or at `x`. */
    const across = (x: number, anchor: 'start' | 'end'): Piece => {
      const { put, piece } = pen(fs);
      const left = box.minX - AIR * fs;
      page.at.forEach((y, i) => put(String(before + i + 1), left, y + 0.36 * fs, 'end', { strong: true }));
      for (const [column, ts] of inPath) {
        let y = page.at[column - before - 1] + 0.36 * fs - (ts.length - 1) * ROW * fs;
        for (const t of ts) {
          for (const [head, refs] of [['NO', t.no], ['NC', t.nc]] as const) {
            if (!refs.length) continue;
            put(`${head} ${refs.join(', ')}`, x, y, anchor, { of: t.coil });
            y += ROW * fs;
          }
        }
      }
      return piece();
    };
    const [x0, x1] = [Math.min(box.minX, ...page.at), Math.max(box.maxX, ...page.at)];
    /** Side by side: a row of numbers from `top` down, the index under it. */
    const along = (top: number): Piece => {
      const { put, rule, piece } = pen(fs);
      rule(x0, top, x1, top);
      page.at.forEach((x, i) => put(String(before + i + 1), x, top + 1.5 * fs, 'middle', { strong: true }));
      for (const [column, ts] of inPath) {
        const x = page.at[column - before - 1];
        let y = top + 1.5 * fs + 0.6 * fs;
        for (const t of ts) {
          if (ts.length > 1) {
            y += ROW * fs;
            const name = m.elements.get(t.coil)!.element.name!.split(/\r\n|\r|\n/)[0].trim();
            put(name, x, y - 0.3 * fs, 'middle', { of: t.coil });
          }
          const half = (refs: string[]) => (Math.max(2, ...refs.map((r) => r.length)) * CHAR + 0.8) * fs;
          const [l, r] = [half(t.no), half(t.nc)];
          const head = y + ROW * fs;
          put('NO', x - 0.4 * fs, head - 0.3 * fs, 'end', { of: t.coil });
          put('NC', x + 0.4 * fs, head - 0.3 * fs, 'start', { of: t.coil });
          rule(x - l, head, x + r, head, t.coil);
          for (let i = 0; i < rows(t); i++) {
            const line = head + (i + 1) * ROW * fs - 0.2 * fs;
            if (t.no[i]) put(t.no[i], x - 0.4 * fs, line, 'end', { of: t.coil });
            if (t.nc[i]) put(t.nc[i], x + 0.4 * fs, line, 'start', { of: t.coil });
          }
          const end = head + rows(t) * ROW * fs;
          rule(x, y + 0.2 * fs, x, end, t.coil);
          y = end + 0.6 * fs;
        }
      }
      return piece();
    };

    const sheet = page.sheet === null ? undefined : sheets?.[page.sheet - 1];
    const others = drawn.filter((o) => o.page !== page && o.page.sheet === page.sheet).map((o) => o.box);
    const taken = [...notes, ...others, ...out.boxes];
    const clear = (p: Piece) => (!sheet || isInFrame(p.box, sheet)) && !taken.some((b) => meet(b, p.box));
    let tries: Piece[];
    if (page.axis === 'y') {
      const left = box.minX - (AIR + 1 + String(before + page.at.length).length * CHAR) * fs;
      tries = [across(box.maxX + AIR * fs, 'start'), across(left, 'end')];
      // Notes never moved it aside.
      if (!sheet || isInFrame(tries[0].box, sheet)) tries.length = 1;
    } else {
      const deep = 2 * fs + Math.max(0, ...[...inPath.values()].map(height));
      /** Below what stands where it would go. */
      const below = (top: number, off: readonly Box[]) => {
        let piece = along(top);
        for (const b of [...off].sort((a, b) => a.minY - b.minY)) if (meet(b, piece.box)) piece = along(b.maxY + fs);
        return piece;
      };
      const near = box.maxY + AIR * fs;
      const tight = box.maxY + TIGHT * fs;
      tries = [below(near, notes), below(tight, notes), along(box.minY - AIR * fs - deep), along(box.minY - TIGHT * fs - deep), below(near, taken)];
    }
    // No room anywhere: where it belongs. The sheet says so (`indexRunsOver`).
    const best = tries.find(clear) ?? (others.length ? tries[tries.length - 1] : tries[0]);
    out.texts.push(...best.texts);
    out.lines.push(...best.lines);
    out.boxes.push(best.box);
  }
  return out;
}

type Box = ContactIndex['boxes'][number];
type Piece = Pick<ContactIndex, 'texts' | 'lines'> & { box: Box };

function pen(fs: number) {
  const texts: IndexText[] = [];
  const lines: ContactIndex['lines'] = [];
  return {
    put: (text: string, x: number, y: number, anchor: IndexText['anchor'], more: Partial<IndexText> = {}) =>
      void texts.push({ text, x: round(x), y: round(y), anchor, ...more }),
    rule: (x1: number, y1: number, x2: number, y2: number, coil?: string) =>
      void lines.push({ x1: round(x1), y1: round(y1), x2: round(x2), y2: round(y2), ...(coil && { of: coil }) }),
    piece: (): Piece => {
      const xs = [...texts.flatMap((t) => textSpan(t, fs)), ...lines.flatMap((l) => [l.x1, l.x2])];
      const ys = [...texts.flatMap((t) => [t.y - fs, t.y]), ...lines.flatMap((l) => [l.y1, l.y2])];
      return { texts, lines, box: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) } };
    },
  };
}

const meet = (a: Box, b: Box) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;

/** Inside the frame and off its title block. Beside the block there is room
 *  down to the frame, which the drawing itself is not asked to use. */
function isInFrame(b: Box, sheet: Sheet): boolean {
  const { frame: f, title } = sheetFrame(sheet);
  return b.minX >= f.x && b.minY >= f.y && b.maxX <= f.x + f.w && b.maxY <= f.y + f.h && !(b.maxX > title.x && b.maxY > title.y);
}

/** The index of what is on `sheet` had no room on it. */
export function indexRunsOver(m: InternalModel, sheet: Sheet, labelFontSize: number): boolean {
  if (!m.contactIndex) return false;
  const r = sheetRect(sheet);
  const on = { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h };
  return placeContactIndex(m, labelFontSize).boxes.some((b) => meet(b, on) && !isInFrame(b, sheet));
}

function textSpan(t: IndexText, fs: number): [number, number] {
  const w = t.text.length * CHAR * fs;
  const x = t.anchor === 'end' ? t.x - w : t.anchor === 'middle' ? t.x - w / 2 : t.x;
  return [x, x + w];
}

/** What is drawn on the page: devices, rails and wires. */
function inkOf(
  m: InternalModel,
  of: ReturnType<typeof drawingGrid>['of'],
  page: PageGrid,
  sheets: NonNullable<InternalModel['contactIndex']>['sheets'],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let box: { minX: number; minY: number; maxX: number; maxY: number } | null = null;
  const add = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
    box = box
      ? { minX: Math.min(box.minX, b.minX), minY: Math.min(box.minY, b.minY), maxX: Math.max(box.maxX, b.maxX), maxY: Math.max(box.maxY, b.maxY) }
      : { ...b };
  };
  const here = (p: readonly [number, number]) => {
    const i = sheetIndexAt(sheets, p);
    return (i < 0 ? null : i + 1) === page.sheet && (!page.band || (p[1] >= page.band[0] && p[1] < page.band[1]));
  };
  for (const id of m.elements.keys()) {
    const at = m.layout.get(id)?.at;
    if (of.has(id) ? of.get(id)!.page !== page : !at || !here(at)) continue;
    const b = targetBox(m, id);
    if (b) add(b);
  }
  for (const [id, { geometry }] of m.buses) if (here(geometry.at)) add(targetBox(m, id)!);
  for (const { path } of m.wireRenders.values()) {
    // The supply of the next circuit goes by outside.
    if (!path.length || !here(path[0]) || (page.band && !here(path[path.length - 1]))) continue;
    const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
    add({ minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) });
  }
  return box;
}
