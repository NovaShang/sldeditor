/**
 * The named ink palette: one place that decides what every `DiagramColor`
 * looks like on a light canvas, on a dark canvas, and in a DXF file.
 *
 * Why names instead of free hex (the Visio answer): the canvas has a dark
 * theme. A literal colour cannot follow it, so "black" would be invisible the
 * moment a user switched, and every drawing would have to be re-coloured by
 * hand. Names carry intent — "this feeder is red" — and each renderer resolves
 * intent to whatever reads correctly in its own medium.
 *
 * Palette size is deliberately small. Ten choices keep a drawing coherent
 * (a diagram with forty hand-picked hexes reads as noise), and they map onto
 * ACI indices, which is what CAD tools actually colour by. The one shared
 * index is `green-yellow`, which is `green` (ACI 3) plus explicit yellow
 * (ACI 2) stripe geometry on wires and rails — see `export-dxf.ts`.
 *
 * Deliberately absent: `white` (invisible on paper and on the light canvas)
 * and `black` (that is `default`, which also stays legible on the dark
 * canvas). `amber` is the orange.
 */

import type { DiagramColor } from '../model';

export interface ColorSpec {
  /** Canvas + export ink on a light background. */
  light: string;
  /** Canvas ink on a dark background. */
  dark: string;
  /**
   * AutoCAD Color Index. 7 is the "use the viewport's own foreground" entry,
   * which is why `default` maps to it — a default-coloured drawing keeps
   * behaving the way it always has when opened in CAD.
   */
  aci: number;
}

export const NAMED_COLORS: Record<DiagramColor, ColorSpec> = {
  // `light: 'black'` is exact, not approximate: every export path emitted the
  // literal string `black` before colours existed, and a diagram with no
  // colour fields has to keep producing byte-identical SVG.
  default: { light: 'black', dark: '#E5E7EB', aci: 7 },
  red: { light: '#C0392B', dark: '#FF6B6B', aci: 1 },
  blue: { light: '#1F6FEB', dark: '#58A6FF', aci: 5 },
  green: { light: '#197D3F', dark: '#4ADE80', aci: 3 },
  amber: { light: '#B45309', dark: '#FBBF24', aci: 30 },
  gray: { light: '#6B7280', dark: '#9CA3AF', aci: 8 },
  // Violet is common for control / DC / ELV circuits; ACI 190 is the violet
  // hue step (index 10 + 1.5° per index → 270°).
  violet: { light: '#7C3AED', dark: '#A78BFA', aci: 190 },
  pink: { light: '#DB2777', dark: '#F472B6', aci: 230 },
  // Phase colours (IEC 60445): L1 brown / N blue / PE green-yellow. Offered
  // in the general picker and, on circuit diagrams, as conductor presets
  // that set colour and designation together (`lib/conductors.ts`).
  brown: { light: '#8B4513', dark: '#C9814B', aci: 34 },
  // Base ink of the PE conductor; wire and rail renderers (canvas, SVG/PNG/
  // PDF export, DXF) overlay yellow stripes (`PE_STRIPE`) so the green-
  // yellow reads as such on paper. Symbols, annotations and text in
  // green-yellow are plain green: a striped glyph is unreadable.
  'green-yellow': { light: '#197D3F', dark: '#4ADE80', aci: 3 },
};

/** Stripe colour drawn over a `green-yellow` wire (IEC 60445 PE). */
export const PE_STRIPE = { light: '#E6B800', dark: '#FDE047' } as const;

/**
 * Palette order for pickers — `default` first, then the original six in their
 * old places (muscle memory), then the later additions, ending with the
 * IEC 60445 conductor colours.
 */
export const COLOR_ORDER: DiagramColor[] = [
  'default',
  'red',
  'amber',
  'green',
  'blue',
  'gray',
  'violet',
  'pink',
  'brown',
  'green-yellow',
];

function isNamed(c: string | undefined): c is DiagramColor {
  return c !== undefined && c in NAMED_COLORS;
}

/**
 * CSS class that paints an object in `c`, or `undefined` for the default.
 *
 * Returning `undefined` rather than a `ole-ink-default` class matters: the
 * canvas already inherits theme ink through `currentColor`, so an uncoloured
 * object keeps exactly the DOM it had before this feature — no extra class,
 * no extra specificity fight with the selection recolor.
 */
export function inkClass(c: DiagramColor | undefined): string | undefined {
  return isNamed(c) && c !== 'default' ? `ole-ink-${c}` : undefined;
}

/**
 * Ink for the SVG/PNG exporters. Always the LIGHT value: an export is a
 * document headed for paper, a CAD seat or an email, none of which inherit the
 * editor's theme. `default` resolves to the literal `black` the exporters
 * emitted before colours existed.
 */
export function exportInk(c: DiagramColor | undefined): string {
  return isNamed(c) ? NAMED_COLORS[c].light : 'black';
}

/**
 * ACI index for the DXF writer, or `undefined` when the entity should inherit
 * its layer colour. Group code 62 is omitted entirely in that case, so an
 * uncoloured diagram writes the same bytes it always did.
 */
export function dxfColor(c: DiagramColor | undefined): number | undefined {
  return isNamed(c) && c !== 'default' ? NAMED_COLORS[c].aci : undefined;
}
