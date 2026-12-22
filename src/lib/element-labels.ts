/**
 * Structural label helpers shared by the canvas annotation layer and the
 * SVG / DXF exporters. Keeping these in one place ensures the three surfaces
 * stay byte-identical: what the user sees on the canvas is what lands in the
 * exported file.
 */

import { formatParamValue } from './power-units';
import type { ResolvedElement, ResolvedPlacement } from '../compiler';
import type { ElementId, LabelMode, LibraryEntry, LibraryLabelAnchor } from '../model';
import { sheetIndexAt, type Sheet } from '../model/sheet';
import { continuationKey, isContinuation } from './kind-families';

/** Vertical step between stacked label lines at `LABEL_FONT_SIZE`, in canvas units. */
export const LABEL_LINE_HEIGHT = 9;

/** Default font size for element structural labels, in canvas units. */
export const LABEL_FONT_SIZE = 7;

/**
 * Bounds for `DiagramMeta.labelFontSize`. Same range the free-text annotation
 * picker offers (`FontSizeRow` in PropertyPanel) — users were reaching for
 * floating text purely to get type big enough to read on an A4 print, so the
 * two knobs should span the same sizes.
 */
export const LABEL_FONT_SIZE_MIN = 5;
export const LABEL_FONT_SIZE_MAX = 32;

/**
 * Resolve `DiagramMeta.labelFontSize` into a usable size. Absent (or garbage)
 * falls back to `LABEL_FONT_SIZE`, so a diagram written before the setting
 * existed renders byte-identically. Out-of-range values — only reachable by
 * hand-editing the JSON, the UI clamps already — are clamped rather than
 * trusted, in every renderer.
 */
export function resolveLabelFontSize(size?: number): number {
  if (typeof size !== 'number' || !Number.isFinite(size)) return LABEL_FONT_SIZE;
  return Math.min(LABEL_FONT_SIZE_MAX, Math.max(LABEL_FONT_SIZE_MIN, size));
}

/**
 * Vertical step between stacked label lines at a given font size. Scales with
 * the type (a fixed step would let multi-line labels collide as soon as the
 * font grows past it) and reproduces `LABEL_LINE_HEIGHT` exactly at the
 * default size.
 */
export function labelLineHeight(fontSize: number = LABEL_FONT_SIZE): number {
  return (fontSize * LABEL_LINE_HEIGHT) / LABEL_FONT_SIZE;
}

/**
 * Split an element's name into label lines. The name is free text the user
 * types into the in-place editor, and pressing Enter there inserts a line
 * break — an equipment tag is routinely two or three rows ("QF1" over
 * "630A/25kA"), and before this the newline survived into `Element.name` but
 * SVG collapsed it, so the label silently ran together on one line.
 *
 * Blank lines are dropped rather than rendered as gaps: a trailing Enter is
 * an accident, not a request for whitespace.
 */
export function nameLines(name: string | undefined, fallbackId: string): string[] {
  const lines = (name ?? '')
    .split(/\r\n|\r|\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  return lines.length > 0 ? lines : fallbackId ? [fallbackId] : [];
}

/**
 * @param sheetRef  a derived "→ n/N" line for an off-page connector (see
 *   `continuationSheetRefs`). Shown where its `target` param would be — only
 *   at 'all', like the param it stands in for.
 */
export function labelLines(re: ResolvedElement, mode: LabelMode, sheetRef?: string): string[] {
  if (re.element.labelHidden) return [];
  const lines: string[] = nameLines(re.element.name, re.element.id);
  if (mode !== 'all') return lines;
  const params = re.element.params ?? {};
  const fields = re.libraryDef?.params ?? [];
  const given = (name: string) => {
    const v = params[name];
    return v === undefined || v === null || v === '' ? undefined : v;
  };
  for (const p of fields) {
    if (!p.showOnCanvas) continue;
    const v = given(p.name);
    if (v === undefined) continue;
    // Printed with the value it goes in front of: "C16", the way the device
    // itself is marked, rather than "16A" and a loose "C".
    if (p.prefixes && given(p.prefixes) !== undefined) continue;
    const front = fields.find((q) => q.prefixes === p.name && q.showOnCanvas);
    const prefix = front && given(front.name);
    lines.push(prefix !== undefined ? `${prefix}${v}` : formatParamValue(v, p.unit));
  }
  if (sheetRef) lines.push(sheetRef);
  return lines;
}

/**
 * Where each off-page connector's partner is, as a label line: "→ 2/3" =
 * "continues on sheet 2 of 3". Keyed by element id; display-only, never
 * written to `params`.
 *
 * Why derived: the drawing-sheets design (2026-10) puts a project's pages
 * side by side on one canvas, and a user who split one drawing over four
 * pages had to type every connector's destination by hand — and retype it
 * whenever a page was reordered. Two connectors with the same name are
 * already one conductor (the compiler merges them), so the page of the other
 * end is known; writing it out is the cross-reference a drawing office would
 * add.
 *
 * Only when it adds information: the drawing has sheets, the connector has
 * no typed `target` (the user's own text always wins), and the partner sits
 * on a DIFFERENT sheet — a partner on the same page, or off every page, says
 * nothing a page number could. Several partners on several pages list each
 * page once, in page order ("→ 2/4, 3/4").
 */
export function continuationSheetRefs(
  elements: Iterable<ResolvedElement>,
  layout: ReadonlyMap<ElementId, ResolvedPlacement>,
  sheets: readonly Sheet[] | undefined,
): Map<ElementId, string> {
  const out = new Map<ElementId, string>();
  if (!sheets?.length) return out;
  const total = sheets.length;
  const byKey = new Map<string, { re: ResolvedElement; sheet: number }[]>();
  for (const re of elements) {
    if (!isContinuation(re.element.kind)) continue;
    const key = continuationKey(re.element.name);
    const at = layout.get(re.element.id)?.at;
    if (!key || !at) continue;
    const list = byKey.get(key) ?? [];
    list.push({ re, sheet: sheetIndexAt(sheets, at) });
    byKey.set(key, list);
  }
  for (const group of byKey.values()) {
    if (group.length < 2) continue;
    for (const { re, sheet } of group) {
      const typed = re.element.params?.target;
      if (typed !== undefined && typed !== null && String(typed).trim() !== '') continue;
      const pages = [
        ...new Set(
          group
            .filter((o) => o.re !== re && o.sheet >= 0 && o.sheet !== sheet)
            .map((o) => o.sheet),
        ),
      ].sort((a, b) => a - b);
      if (pages.length === 0) continue;
      out.set(re.element.id, `→ ${pages.map((i) => `${i + 1}/${total}`).join(', ')}`);
    }
  }
  return out;
}

export function fallbackAnchor(
  lib: LibraryEntry,
  fontSize: number = LABEL_FONT_SIZE,
): LibraryLabelAnchor {
  const vb = parseViewBox(lib.viewBox);
  if (!vb) return { x: 0, y: 0, anchor: 'start' };
  // Anchor at the symbol's right edge, vertically centered. The small
  // +fontSize/3 nudges the text baseline so a single line sits visually
  // centered on the symbol's mid-height rather than hanging below it — it
  // tracks the type size, so the centering survives a larger label font.
  return {
    x: vb.x + vb.w + 2,
    y: vb.y + vb.h / 2 + fontSize / 3,
    anchor: 'start',
  };
}

/**
 * Project the library-local anchor through the element's placement so the
 * label lands next to the symbol regardless of rotation/mirror, but the text
 * itself stays upright (we never rotate the label group).
 */
export function anchorWorld(
  anchor: LibraryLabelAnchor,
  place: ResolvedPlacement,
): [number, number] {
  const s = place.scale ?? 1;
  let x = anchor.x * s;
  let y = anchor.y * s;
  if (place.mirror) x = -x;
  switch (place.rot) {
    case 90:
      [x, y] = [-y, x];
      break;
    case 180:
      [x, y] = [-x, -y];
      break;
    case 270:
      [x, y] = [y, -x];
      break;
    default:
      break;
  }
  return [x + place.at[0], y + place.at[1]];
}

/** Fully-resolved label block placement for one element. */
export interface PlacedLabel {
  /** World position of the anchor point. */
  world: [number, number];
  /** Effective SVG `text-anchor` after accounting for rotation/mirror. */
  textAnchor: 'start' | 'middle' | 'end';
  /**
   * Baseline offset of the *first* line relative to `world[1]`. Line `i`
   * renders at `world[1] + dy + i * labelLineHeight(fontSize)`.
   */
  dy: number;
}

/**
 * Place a label block next to a (possibly rotated/mirrored) symbol. The
 * declared anchor position rotates with the placement (`anchorWorld`), but
 * text stays upright — so the *alignment* must rotate too, or a right-side
 * `start` label ends up running back across the symbol body at rot 180, and
 * across the wire at rot 90/270.
 *
 * We classify which side of the symbol the anchor landed on (dominant axis
 * of the centre→anchor vector, pushed through mirror+rotation) and align the
 * block so it extends *away* from the symbol:
 *   +x → 'start'   −x → 'end'
 *   +y → 'middle', first baseline dropped below the anchor
 *   −y → 'middle', lines stacked upward so the block ends at the anchor
 * At rot 0 / no mirror this reproduces the declared anchor exactly.
 *
 * `offset` is the user's own nudge (`Element.labelOffset`), applied last and
 * in WORLD space: the user dragged the block to a spot on the canvas, so it
 * belongs where they dropped it — rotating the symbol afterwards must not
 * fling the label somewhere else. It shifts position only; the alignment
 * stays whatever the placement computed.
 */
export function placeLabel(
  anchor: LibraryLabelAnchor,
  lib: LibraryEntry,
  place: ResolvedPlacement,
  lineCount: number,
  fontSize: number = LABEL_FONT_SIZE,
  offset?: [number, number],
): PlacedLabel {
  const world = anchorWorld(anchor, place);
  if (offset) {
    world[0] += offset[0];
    world[1] += offset[1];
  }
  const declared = anchor.anchor ?? 'start';

  // Outward vector: viewBox centre → anchor, in library space, then through
  // the placement's mirror+rotation (direction only — no translation).
  const vb = parseViewBox(lib.viewBox);
  let ox = anchor.x - (vb ? vb.x + vb.w / 2 : 0);
  let oy = anchor.y - (vb ? vb.y + vb.h / 2 : 0);
  if (place.mirror) ox = -ox;
  switch (place.rot) {
    case 90:
      [ox, oy] = [-oy, ox];
      break;
    case 180:
      [ox, oy] = [-ox, -oy];
      break;
    case 270:
      [ox, oy] = [oy, -ox];
      break;
    default:
      break;
  }

  // Degenerate anchor at the symbol centre — keep the declared alignment.
  if (Math.abs(ox) < 1e-6 && Math.abs(oy) < 1e-6) {
    return { world, textAnchor: declared, dy: 0 };
  }

  if (Math.abs(ox) >= Math.abs(oy)) {
    // Label sits beside the symbol: flow the text away horizontally, first
    // baseline at the anchor (matches historical rot-0 behavior).
    return { world, textAnchor: ox >= 0 ? 'start' : 'end', dy: 0 };
  }
  if (oy > 0) {
    // Below the symbol: centre the block and drop the first baseline clear
    // of the anchor point (which sits on the symbol's outer edge).
    return { world, textAnchor: 'middle', dy: fontSize };
  }
  // Above the symbol: centre the block and stack extra lines upward so the
  // whole block stays clear of the symbol.
  return {
    world,
    textAnchor: 'middle',
    dy: -(lineCount - 1) * labelLineHeight(fontSize),
  };
}

/**
 * Width of a rendered label block, in canvas units. A guess (~0.55em per
 * character, the same constant `FreeAnnotationLayer` uses) rather than a
 * measurement, because the exporters have no DOM to measure in and the
 * canvas hit target must agree with the exported bbox.
 */
export function labelBlockWidth(lines: string[], fontSize: number): number {
  let max = 0;
  for (const l of lines) {
    const w = l.length * fontSize * 0.55;
    if (w > max) max = w;
  }
  return Math.max(20, max);
}

/** World-space rectangle of one rendered element label block. */
export interface LabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Full-width characters (CJK ideographs, kana, hangul, full-width forms) set
 * about one em wide — nearly twice the 0.55em `labelBlockWidth` assumes, so a
 * Chinese name measured that way comes out at half its drawn length.
 */
const WIDE_CHAR =
  /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꥠ-꥿가-힣豈-﫿︰-﹏＀-｠￠-￦]/;

/** Drawn width of a label block, counting full-width characters as 1em. */
function labelTextWidth(lines: string[], fontSize: number): number {
  let max = 0;
  for (const l of lines) {
    let em = 0;
    for (const ch of l) em += WIDE_CHAR.test(ch) ? 1 : 0.55;
    if (em * fontSize > max) max = em * fontSize;
  }
  return max;
}

/**
 * Where every element's label text is drawn, as world rectangles — anchored
 * exactly as the canvas and the exporters place it, so a host checking for
 * label collisions sees the text the user sees. Elements with no label
 * (hidden, or `mode: 'off'`) are absent. Width is a per-character estimate
 * (no DOM), counting full-width CJK characters as one em; unlike
 * `labelBlockWidth` there is no 20-unit minimum, which is a click target
 * rather than ink.
 */
export function elementLabelBoxes(
  model: {
    elements: ReadonlyMap<ElementId, ResolvedElement>;
    layout: ReadonlyMap<ElementId, ResolvedPlacement>;
  },
  opts: { labelMode?: LabelMode; labelFontSize?: number; sheets?: readonly Sheet[] } = {},
): Map<ElementId, LabelBox> {
  const out = new Map<ElementId, LabelBox>();
  const mode = opts.labelMode ?? 'all';
  if (mode === 'off') return out;
  const fs = resolveLabelFontSize(opts.labelFontSize);
  const lineHeight = labelLineHeight(fs);
  const sheetRefs = continuationSheetRefs(model.elements.values(), model.layout, opts.sheets);
  for (const re of model.elements.values()) {
    const place = model.layout.get(re.element.id);
    if (!place || !re.libraryDef) continue;
    const lines = labelLines(re, mode, sheetRefs.get(re.element.id));
    if (lines.length === 0) continue;
    const anchor = re.libraryDef.label ?? fallbackAnchor(re.libraryDef, fs);
    const {
      world: [ax, ay],
      textAnchor: align,
      dy,
    } = placeLabel(anchor, re.libraryDef, place, lines.length, fs, re.element.labelOffset);
    const w = labelTextWidth(lines, fs);
    const x1 = align === 'middle' ? ax - w / 2 : align === 'end' ? ax - w : ax;
    // Ink, not line boxes: ascender above the first baseline, descender below
    // the last — the space between stacked blocks is not a collision.
    const top = ay + dy - 0.8 * fs;
    const bottom = ay + dy + (lines.length - 1) * lineHeight + 0.25 * fs;
    out.set(re.element.id, { x1, y1: top, x2: x1 + w, y2: bottom });
  }
  return out;
}

function parseViewBox(
  s: string,
): { x: number; y: number; w: number; h: number } | null {
  const parts = s.trim().split(/\s+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return null;
  return { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
}
