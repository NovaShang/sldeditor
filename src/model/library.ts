import type { SymbolStandard, DiagramType } from './types';

/**
 * Schema for the element library: one JSON file per symbol under
 * `src/element-library/`, e.g. `breaker.json`. Frontends auto-discover via
 * `import.meta.glob('./*.json')`.
 *
 * `LibraryEntry.id` is the canonical value of `Element.kind` in DiagramFile.
 */

/** Cardinal direction a terminal faces; used by routing for the exit angle. */
export type Orientation = 'n' | 's' | 'e' | 'w';

/** Provenance of a library symbol. */
export type LibrarySource =
  | { kind: 'inline' }
  | { kind: 'elmt'; path: string; qetEnglishName?: string };

/** A connection point on a library element, in the element's local frame. */
export interface LibraryTerminal {
  /** Pin name, unique within the element. e.g. "t1", "t_left". */
  id: string;
  x: number;
  y: number;
  orientation: Orientation;
  /**
   * Pin designation printed next to the terminal on circuit diagrams
   * (IEC 60947 / EN 50005: coil A1/A2, auxiliary make 13/14, break 21/22,
   * overload 95/96, main poles 1/3/5 → 2/4/6). Absent = no designation.
   * Instances may override it (`Element.pinLabels`).
   */
  label?: string;
  /**
   * Kind of current on this terminal, where the device itself fixes it: the
   * two sides of an inverter, a PV module, a battery. Absent = depends on the
   * circuit (a breaker, a load) or not known. Named while wiring, and read by
   * the drawing check.
   */
  current?: 'ac' | 'dc';
}

/**
 * What an auxiliary connection point is for: `pe` = protective earth (the
 * enclosure / frame earthing), `n` = the neutral conductor.
 */
export type TerminalRole = 'pe' | 'n';

/**
 * A protective-earth or neutral connection point of a device — see
 * `LibraryEntry.auxTerminals`. Addressed exactly like a main terminal
 * (`<elementId>.t_pe`), its `label` is the designation ("PE" / "N").
 */
export interface LibraryAuxTerminal extends LibraryTerminal {
  role: TerminalRole;
}

/** Stretch behavior, e.g. for busbar segments. */
export interface LibraryStretchable {
  axis: 'x' | 'y';
  minLength: number;
  /** Length at scale 1.0 along the stretch axis. */
  naturalSpan: number;
}

/**
 * State flag declared by a library entry. State lives on `Element.state`
 * (a flat record), not on per-kind shorthand fields, so adding a new kind
 * does not require TypeScript changes.
 *
 * Example: a breaker entry declares `[{ name: 'open', type: 'boolean', default: false }]`,
 * a fuse declares `[{ name: 'blown', type: 'boolean', default: false }]`.
 */
export interface LibraryStateField {
  /** Field key on `Element.state`. */
  name: string;
  type: 'boolean' | 'number' | 'string';
  default?: boolean | number | string;
  /** Optional human label for property panels. */
  label?: string;
}

/**
 * Parameter schema declared by a library entry. Drives the property panel:
 * declared keys render with their human label + unit; any extra keys present
 * on `Element.params` (not in the schema) still render generically so JSON
 * authors can add custom fields without library updates.
 */
export interface LibraryParamField {
  /** Field key on `Element.params`. */
  name: string;
  type: 'boolean' | 'number' | 'string';
  default?: boolean | number | string;
  /** Human label (Chinese in v0). Falls back to `name` when omitted. */
  label?: string;
  /** Display-only unit suffix, e.g. "kV", "MVA", "Ω". */
  unit?: string;
  /** When true, the value (with unit) appears as a structural label on the
   *  canvas next to the symbol — see `AnnotationLayer`. Off by default.
   *
   *  `'listed'`: only on an object that lists this param in `labelParams`.
   *  For every param declared after drawings with this symbol existed: files
   *  carry undeclared params under all sorts of names, and a new declaration
   *  must not print them. Filling a param in lists it (see `store.dispatch`). */
  showOnCanvas?: boolean | 'listed';
  /** What the label prints, `{}` standing for the value with its unit:
   *  `uk={}` → "uk=6%". Default: the value with its unit. */
  format?: string;
  /** Always written in `unit`: a short-circuit power is given in MVA however
   *  small, a CT burden in VA. */
  oneUnit?: boolean;
  /** Printed in the unit it reads best in, down as well as up: 0.48 kV as
   *  "480V", 12000 V as "12kV". On a param with `showOnCanvas: true`, only for
   *  a value entered since (`isPrintedAnew` in `lib/param-labels.ts`). */
  autoUnit?: boolean;
  /**
   * The rule for IEC and ANSI: switching a drawing's standard changes symbols
   * and notation, never what a rating claims.
   *
   *  - One quantity written two ways is ONE param, and `ansi` has the American
   *    notation: uk=6% / 6%Z, Sk=500MVA / 500MVAsc, cosφ=0.8 / 0.8PF, 28A /
   *    28A FLA (both the nameplate current).
   *  - A rating that comes from the tests of one standard is a param OF THAT
   *    STANDARD (`standard`), even where the other has a cousin: Up and VPR,
   *    Uc and MCOV, Icw and SCCR, gG and class J, T2 and Type 2. No value is
   *    ever turned into the other. The panel offers those of the drawing's own
   *    standard plus any that has a value, and a value prints the same on both.
   */
  ansi?: Partial<Pick<LibraryParamField, 'format' | 'autoUnit' | 'follows'>>;
  standard?: SymbolStandard;
  /** A conductor's cross-section, as text that says its own unit; a number
   *  without one is in mm² on an IEC drawing, AWG or kcmil on an ANSI one. */
  conductor?: SymbolStandard;
  /** The values to choose from, for a `string` param with a closed set
   *  (a breaker's trip curve: B, C, D, K, Z). */
  options?: string[];
  /** Name of the param this one is printed in front of, as one marking: trip
   *  curve `C` with `In` 16 reads "C16". Alone, it prints as it is. */
  prefixes?: string;
  /** Name of the param this one is printed behind, in the same line: type `A`
   *  of a residual current of 30 mA reads "30mA A". Alone, or where this is
   *  empty, it prints in a line of its own, by its `format`. */
  follows?: string;
}

/**
 * Where a structural-label block (element ID + showOnCanvas params) anchors
 * relative to the element's local frame. Used by `AnnotationLayer`.
 */
export interface LibraryLabelAnchor {
  x: number;
  y: number;
  /** SVG `text-anchor`; defaults to `'start'` when omitted. */
  anchor?: 'start' | 'middle' | 'end';
}

/**
 * An alternate DRAWING of a symbol under another graphical standard — same
 * device, same pins, different picture.
 *
 * It carries artwork and frame only. Terminals, params, state and category
 * are deliberately absent and always come from the base entry: a variant that
 * could move a pin would mean flipping the document's standard re-routes the
 * wiring, which is not a rendering change any more. The build script enforces
 * that every variant's frame still contains the base entry's terminals.
 */
export interface LibraryVariant {
  /** SVG viewBox for this drawing. May differ from the base entry's. */
  viewBox: string;
  width: number;
  height: number;
  /** Inner SVG fragment, no `<svg>` wrapper. */
  svg: string;
  /** Pin digits, split out exactly as on the base entry. */
  terminalLabelsSvg?: string;
  /**
   * Label anchor for this drawing. Falls back to the base entry's when
   * omitted — present because a variant with a wider body needs the label
   * pushed clear of it.
   */
  label?: LibraryLabelAnchor;
  /** Where the drawing comes from. Kept so a symbol is always traceable. */
  source: LibraryVariantSource;
}

/** Provenance of a variant drawing — the standard and the clause within it. */
export interface LibraryVariantSource {
  /** e.g. "IEEE Std 315-1975 (ANSI Y32.2-1975)". */
  standard: string;
  /** Clause number within that standard, e.g. "9.4.4". */
  clause: string;
  /** The clause's own caption, verbatim. */
  title?: string;
}

/**
 * One symbol entry in the element library — the contents of a single
 * `src/element-library/<id>.json` file.
 */
export interface LibraryEntry {
  /** Library-scoped ID, kebab-case. Referenced by `Element.kind`. */
  id: string;
  /** Display name (Chinese in v0). */
  name: string;
  /** Palette grouping; consumers group entries by this for the side panel. */
  category: string;
  description?: string;
  /**
   * Extra words the palette search matches — what people type for this
   * symbol that its name does not say ("lamp", "timer", "MCB", "E-stop").
   * Any language; matched in every UI language.
   */
  keywords?: string[];
  /** SVG viewBox. The element's hotspot/origin is at local (0, 0). */
  viewBox: string;
  width: number;
  height: number;
  /** Inner SVG fragment, no `<svg>` wrapper. */
  svg: string;
  /**
   * Terminal-number glyphs (pin digits, e.g. the breaker's "1"/"2") split out
   * of `svg` at build time. Canvas-only wiring affordance: `ElementLayer`
   * renders them in a `.ole-terminal-labels` group that CSS reveals only
   * while the wire/place tool is active or the element is selected. Exports
   * (SVG / PNG / DXF) never include them.
   */
  terminalLabelsSvg?: string;
  terminals: LibraryTerminal[];
  /**
   * Protective-earth (PE) and neutral (N) connection points, kept apart from
   * `terminals` on purpose.
   *
   * On a single-line diagram PE and N are implied, so these pins are
   * unobtrusive by construction: they sit on the symbol's own outline (inside
   * its frame, so adding them changed no viewBox), draw nothing, and only
   * show up once a wire is attached to them. Every heuristic that reads
   * `terminals` — auto-layout's pin counts, drop-on-bus, insert-on-wire,
   * series deletion — therefore never sees them, and a document that does
   * not wire them renders exactly as before. What does see them: the
   * compiler (wire ends resolve, `TerminalGeometry.role` is set), the wire
   * and place tools, the exports (the wire is an ordinary wire), and the
   * health check, which keeps PE/N nets out of the supply walk.
   *
   * Convention: PE on the right of the body facing east, N on the left facing
   * west. Use `allTerminals(entry)` to iterate main and auxiliary pins alike.
   */
  auxTerminals?: LibraryAuxTerminal[];
  stretchable?: LibraryStretchable;
  /**
   * The device sits IN a conductor: every pole is a switching or protective
   * element current passes straight through (contacts, push-buttons,
   * switches, fuses, breakers, overload elements, terminals). Deleting one on
   * a circuit diagram closes the conductor back up. Absent on everything that
   * sits ACROSS a supply instead — coils, lamps, motors, sources, meters,
   * arresters — where closing the gap would draw a short.
   */
  series?: boolean;
  /**
   * State fields this kind accepts on `Element.state`. Omitted = no state.
   * Used by the property panel and validators; not enforced at TS compile time.
   */
  state?: LibraryStateField[];
  /**
   * Parameter fields this kind declares on `Element.params`. Used by the
   * property panel to render labeled / unit-suffixed inputs. Not enforced
   * at TS compile time. Extras (keys present on `Element.params` but not in
   * this list) still render generically.
   */
  params?: LibraryParamField[];
  /** Anchor for the structural label block (ID + showOnCanvas params). When
   *  omitted, `AnnotationLayer` falls back to the right edge of the viewBox. */
  label?: LibraryLabelAnchor;
  /**
   * Alternate drawings of this same device under other graphical standards,
   * keyed by `SymbolStandard`. The entry's own artwork is the `iec` drawing,
   * so only non-IEC keys ever appear here. Absent = the symbol is drawn the
   * same way under every standard, which is the case for most of the library
   * (IEEE 315 marks a large share of its symbols as IEC-harmonised).
   */
  variants?: Partial<Record<Exclude<SymbolStandard, 'iec'>, LibraryVariant>>;
  /**
   * Drawing types this symbol belongs to (palette + AI catalog filtering).
   * Absent = both. Multi-pole power symbols (3-pole breaker, contactor main
   * poles, 3-phase motor with U/V/W) are `['circuit']`; symbols that only make
   * sense as single-line overview blocks may be `['sld']`. Palette search
   * applies the same filter as browsing.
   */
  diagramTypes?: DiagramType[];
  source: LibrarySource;
}

/** Main terminals followed by the PE / N auxiliary ones (see `auxTerminals`). */
export function allTerminals(
  entry: Pick<LibraryEntry, 'terminals' | 'auxTerminals'>,
): readonly LibraryTerminal[] {
  return entry.auxTerminals?.length ? [...entry.terminals, ...entry.auxTerminals] : entry.terminals;
}

/** The PE / N role of a pin, or undefined for a main terminal / unknown pin. */
export function terminalRole(
  entry: Pick<LibraryEntry, 'auxTerminals'> | undefined,
  pin: string,
): TerminalRole | undefined {
  return entry?.auxTerminals?.find((t) => t.id === pin)?.role;
}

/** What a pin is for besides the main circuit: a PE / N pin, a pole designated
 *  so, or a gate. */
export function roleOfPin(entry: LibraryEntry | undefined, pin: string): TerminalRole | 'gate' | null {
  const role = terminalRole(entry, pin);
  if (role) return role;
  const label = entry?.terminals.find((t) => t.id === pin)?.label?.toUpperCase();
  if (label === 'PE' || label === 'N') return label === 'PE' ? 'pe' : 'n';
  return pin === 't_g' ? 'gate' : null;
}
