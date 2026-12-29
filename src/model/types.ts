import type { LibraryEntry } from './library';
import type { Binding, Tag } from './binding';
import type { Sheet, TitleBlockShared } from './sheet';
import type { UnsureSpot } from './unsure';

export type DiagramVersion = '1';
export type ElementId = string;
export type PinName = string;
export type NodeId = string;
export type BusId = ElementId;
export type JunctionId = ElementId;
export type WireId = string;
/** "elementId.pinName" — dotted form for device pins. */
export type TerminalRef = `${ElementId}.${PinName}`;
/**
 * A wire endpoint. Either a device terminal ("X.Y") or a bare **node** id —
 * a bus id or a junction id. Disambiguated by the presence of a `.`: dotted is
 * always a device pin, bare is a node resolved against `buses` then `junctions`
 * (node ids share one namespace, so the two never collide).
 */
export type WireEnd = TerminalRef | BusId | JunctionId;
export type ParamValue = number | string | boolean;
export type LabelMode = 'off' | 'id' | 'all';

/**
 * Who created an item. Absent = drawn by a person, which is what every
 * document written before this field existed means. `'ai'` = created by an AI
 * assistant working through the host's API — the host stamps it; the editor's
 * own tools never do.
 *
 * Records CREATION only: editing an AI-made item keeps the mark, while a
 * copy the user pastes is theirs (copying drops it). Pure metadata — it is
 * never drawn, never affects compile/connectivity/diagnostics, and never
 * reaches an SVG/PNG/PDF/DXF export; it only travels in the JSON document.
 */
export type Provenance = 'ai';

/**
 * Which graphical standard a drawing renders its symbols in.
 *
 * A drawing is IEC *or* ANSI — never a mix — so this is a document setting,
 * not a per-element one. Absent = `iec`, which is what every diagram written
 * before this field existed renders as.
 *
 * Switching it changes only how symbols are DRAWN. Terminal coordinates,
 * connectivity, wiring and layout are identical in both, by construction: a
 * variant may not declare its own terminals (see `LibraryVariant`). Flipping
 * the standard on a finished drawing must never move or re-route anything.
 */
export type SymbolStandard = 'iec' | 'ansi';

export interface DiagramFile {
  version: DiagramVersion;
  meta?: DiagramMeta;
  /** Devices only. Buses live in `buses`. */
  elements: Element[];
  /** Bus collection. Each bus is a hyperedge node, not an element. */
  buses?: Bus[];
  /**
   * Junction collection. A junction is a free-standing point connection node —
   * a first-class peer to `Bus` (it has geometry but no span). Wires meeting at
   * a junction share one electrical node, so junctions back free point-to-point
   * wiring without abusing buses.
   */
  junctions?: Junction[];
  /** Binary line segments between two endpoints (terminal pin, bus, or junction). */
  wires?: Wire[];
  /** Device placements only. Bus geometry lives in `Bus.layout`. */
  layout?: Record<ElementId, Placement>;
  /** Free annotations (text / rect / line / table). Typeless = text. */
  annotations?: Annotation[];
  /**
   * Symbol definitions that live in THIS document rather than in the built-in
   * library. Same `LibraryEntry` contract as a built-in, so a custom kind is a
   * real device everywhere it matters: it compiles, wires up, joins
   * connectivity nodes, reports diagnostics, and exports to DXF through
   * exactly the paths a built-in does — no parallel rendering or export
   * machinery exists for it, by design.
   *
   * Embedded rather than referenced on purpose. A diagram travels: public
   * `/v/:id` links, forks, downloaded files. A reference would mean the
   * recipient opens a drawing full of kinds they cannot resolve. A user-level
   * library is a catalogue you copy FROM, never a dependency you point AT.
   *
   * Ids are namespaced (`custom:…`) so they cannot collide with a built-in and
   * read as custom at a glance.
   */
  customKinds?: LibraryEntry[];
  /**
   * Data points this drawing refers to. Optional, descriptive only — an
   * index for authoring UIs (dropdowns, units, enum values). A binding may
   * name a tag that is not declared here.
   */
  tags?: Tag[];
  /**
   * Element/bus property ← tag bindings, evaluated by `<OneLineViewer>`
   * against a host `TagSource`. The editor keeps them verbatim (round-trip)
   * and only drops a binding when its target element is deleted.
   */
  bindings?: Binding[];
  /**
   * Drawing sheets (paper frames with a title block), in page order: array
   * index + 1 is the "sheet n of N" number. Presentation only — the compiler
   * ignores them. Absent = a frameless drawing, exported as before.
   */
  sheets?: Sheet[];
}

/**
 * What kind of drawing this document is. Absent → `sld`.
 *
 * - `sld`: single-line diagram — one line stands for all phases; buses,
 *   feeders and ratings. Everything written before this field existed.
 * - `circuit`: IEC circuit diagram (Stromlaufplan) — the main circuit drawn
 *   multi-line (L1/L2/L3/N/PE) next to the control circuit (coils, contacts,
 *   push-buttons) between two supply rails. Pin designations (A1/A2, 13/14,
 *   95/96…) are shown, wire numbers are by potential, auto-layout is off.
 *
 * A per-DOCUMENT choice, like `symbolStandard`: the two drawing conventions
 * contradict each other (one line = three phases vs one line = one
 * conductor), so a document follows one of them throughout. Hosts use it to
 * pick the AI's rules, the library catalog, the health checks and templates.
 */
export type DiagramType = 'sld' | 'circuit';

export interface DiagramMeta {
  title?: string;
  description?: string;
  author?: string;
  createdAt?: string;
  updatedAt?: string;
  labelMode?: LabelMode;
  /**
   * Type size for element + wire labels, in canvas units. Document-level:
   * "make the labels readable on an A4 print" is a per-drawing decision, so
   * there is deliberately no per-element override.
   *
   * Absent → 7 (`LABEL_FONT_SIZE`), which is what every diagram written before
   * this field existed renders at. Values are clamped to
   * `LABEL_FONT_SIZE_MIN…MAX` (5–32, the same range the free-text annotation
   * picker offers) by every renderer.
   */
  labelFontSize?: number;
  /**
   * Graphical standard for the symbols. Absent → `iec`.
   *
   * Requested as "give selection of symbol variation. in example for Circuit
   * breaker, we can select either to use IEC symbol or ANSI" — and it is a
   * per-DRAWING choice because that is how the choice is actually made: a
   * drawing follows one standard throughout, and a sheet mixing an IEC breaker
   * with an ANSI one is a mistake, not a feature.
   */
  symbolStandard?: SymbolStandard;
  /** Single-line diagram or circuit diagram — see `DiagramType`. Absent → `sld`. */
  diagramType?: DiagramType;
  /**
   * Health-check issues the user marked as intentional ("这是有意的"), by
   * stable issue id (see `health/check.ts`). Kept in the document so the
   * marker stays gone for everyone who opens it, and so dismissals travel
   * with the file. Absent = nothing dismissed.
   */
  healthDismissed?: string[];
  /**
   * Title-block fields every sheet shares (project, client, designer,
   * checker): typed once, printed on every page. Per-sheet fields (title,
   * number, date) live on each `Sheet`.
   */
  titleBlock?: TitleBlockShared;
  /**
   * Draw a small arc ("hop") where two wires cross without connecting.
   * Absent / false → the look every drawing had before this setting existed:
   * the canvas breaks the "under" wire at a crossing and exports draw a plain
   * cross. A per-DOCUMENT choice because a sheet that hops some crossings and
   * not others reads as two conventions at once.
   *
   * Which wire hops: the vertical one at a horizontal/vertical crossing; for
   * any other pair, the one later in `wires`. Junction dots and tees (a wire
   * ending on another) never hop — only strictly interior crossings do.
   */
  wireHops?: boolean;
  /**
   * Circuit diagrams: number the current paths and print under each coil where
   * its contacts are ("NO 2, 5 | NC 3"), see `lib/contact-index.ts`. Absent /
   * false = not printed, as in every drawing from before this field; a new
   * circuit diagram has it on. No meaning on a single-line diagram.
   */
  contactIndex?: boolean;
  /**
   * How automatic wires (those without a `path`) find their way.
   *
   * - absent: every one runs the plain way, straight or with one corner,
   *   whatever lies under it. This is how all documents were drawn before the
   *   field existed, and how a document without it is drawn for good.
   * - `'around'`: a wire whose plain way would cross a symbol, a foreign pin
   *   or another net's conductor goes round it. Wires marked
   *   `route: 'plain'` are left out.
   *
   * The editor adds it with the first edit after which the two differ, and
   * marks the wires that were there and not touched (`compiler/wire-routing`),
   * so opening a document never moves a line. A document written by a program
   * and loaded as a file has to set it to get the routing.
   */
  wireRouting?: 'around';
  /**
   * Places of the picture this was drawn from that could not be read for
   * certain (see `model/unsure.ts`). Written by a host that reads pictures.
   * Whoever does not know the field loses nothing: what was drawn there is an
   * ordinary value. Absent = none.
   */
  unsure?: UnsureSpot[];
}

export interface Element {
  id: ElementId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  /** LibraryEntry.id (see src/element-library/). */
  kind: LibraryEntry['id'] | (string & {});
  name?: string;
  note?: string;
  params?: Record<string, ParamValue>;
  /**
   * The params with `showOnCanvas: 'listed'` that are printed beside this device, by
   * name. The editor adds one when it is filled in. Absent in files from
   * before such params existed: nothing is printed that was not there then.
   */
  labelParams?: string[];
  /**
   * The params the editor works out and keeps up to date, by name ("In",
   * "size"). The value itself is in `params` like any other, so whoever does
   * not know this field reads the drawing just as well. A name leaves the list
   * when somebody sets that param by hand. Absent = everything was entered.
   */
  autoParams?: string[];
  /**
   * Of the incoming device of a board on another sheet: the device of the
   * circuit that feeds it, where the drawing itself does not connect the two.
   * An id that is not in the document counts as not known.
   */
  fedFrom?: ElementId;
  state?: Record<string, ParamValue>;
  /**
   * Ink colour of the symbol. Purely presentational — it never reaches the
   * compiler, connectivity or diagnostics. Absent = theme ink.
   */
  color?: DiagramColor;
  /**
   * User nudge for the structural label block, in WORLD units, applied on top
   * of the anchor the library declares. Absent = the library's own placement,
   * which is what every diagram written before this field existed renders.
   *
   * World space, not library space, because this is set by dragging the label
   * on the canvas: it must stay exactly where it was dropped, including after
   * the symbol is rotated or mirrored. It moves the block only — the text
   * alignment still follows the side of the symbol the anchor sits on.
   */
  labelOffset?: [number, number];
  /**
   * The same, chosen by the editor when a longer label was entered and its
   * usual place was taken. The label then keeps its place beside the symbol,
   * whatever is moved. `labelOffset` goes before it.
   */
  labelPlace?: [number, number];
  /**
   * Hide this element's label block (name/ID and params) everywhere — canvas,
   * SVG/PNG/PDF and DXF. Absent = shown, governed by `meta.labelMode` like
   * every other element.
   *
   * Per element because the document-wide `labelMode` cannot express the ask
   * it came from: a user wanted the tag gone from one cable marker while
   * every breaker kept its name. Clearing `name` does not do it — an empty
   * name falls back to the ID, which is the right default for everything else.
   */
  labelHidden?: boolean;
  /**
   * Per-instance pin designations, keyed by terminal id — overrides the
   * library default (`LibraryTerminal.label`). The second auxiliary contact of
   * a contactor is 23/24, not the library's 13/14; a push-button wired as a
   * stop uses 11/12. An empty string hides that pin's designation. Absent =
   * the library's own labels.
   */
  pinLabels?: Record<string, string>;
}

export interface Bus {
  id: BusId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  name?: string;
  note?: string;
  /** Declared by the `busbar` library entry: `Un` (kV), `In` (A), `Icw` (kA). */
  params?: Record<string, ParamValue>;
  /**
   * The params with `showOnCanvas: 'listed'` that are printed beside this bar, by
   * name. The editor adds one when it is filled in. Absent in files from
   * before such params existed: nothing is printed that was not there then.
   */
  labelParams?: string[];
  /**
   * Print the busbar's name and rated voltage beside it, on canvas and in
   * every export. The editor sets it on each busbar it creates; a host that
   * creates busbars should too.
   *
   * Absent means no on a single-line diagram: drawings made before this field
   * existed had their busbars labelled by hand, and must not gain a second
   * label. On a circuit diagram a rail's name always shows unless this is
   * `false`.
   */
  showName?: boolean;
  /**
   * Where the user dragged the label to, in WORLD units from its first-choice
   * spot at the start of the bar. Absent = placed automatically, on whichever
   * side is free. With it the label keeps its place beside the bar, whatever
   * is drawn around it.
   */
  labelOffset?: [number, number];
  /** If absent, auto-layout computes geometry. */
  layout?: BusLayout;
  /** Ink colour. Colour-coding busbars was the single most-asked-for use. */
  color?: DiagramColor;
}

export interface BusLayout {
  at: [number, number];
  span: number;
  rot?: 0 | 90 | 180 | 270;
}

export interface Junction {
  id: JunctionId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  name?: string;
  note?: string;
  params?: Record<string, ParamValue>;
  /** If absent, auto-layout computes the point (midpoint of wire neighbors). */
  layout?: JunctionLayout;
}

export interface JunctionLayout {
  at: [number, number];
}

export interface Wire {
  id: WireId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  ends: [WireEnd, WireEnd];
  /** Optional manual route path. Absent → auto-route. */
  path?: [number, number][];
  /**
   * `'plain'`: keep the plain automatic way, across whatever it crosses, in a
   * document with `meta.wireRouting: 'around'`. Marks lines of an older
   * document that nobody has touched since; gone as soon as the wire, or a
   * device it ends on, is changed. No meaning together with `path`.
   */
  route?: 'plain';
  /**
   * Optional display label rendered at the wire's midpoint (e.g. phase
   * designations "L1" / "L2" / "L3" / "N" / "PE"). Pure decoration — has no
   * effect on routing or connectivity.
   */
  label?: string;
  /** What the line is made of: `cable` (type) and `size` (cores and
   *  cross-section), see `WIRE_PARAMS`. */
  params?: Record<string, ParamValue>;
  /**
   * The params with `showOnCanvas: 'listed'` that are printed beside this line, by
   * name. The editor adds one when it is filled in. Absent in files from
   * before such params existed: nothing is printed that was not there then.
   */
  labelParams?: string[];
  /**
   * The params the editor works out and keeps up to date, by name ("In",
   * "size"). The value itself is in `params` like any other, so whoever does
   * not know this field reads the drawing just as well. A name leaves the list
   * when somebody sets that param by hand. Absent = everything was entered.
   */
  autoParams?: string[];
  /** Where the editor put the cable's text when it was entered. */
  cablePlace?: CablePlace;
  /** Ink colour. Presentational only — routing and connectivity ignore it. */
  color?: DiagramColor;
}

/** The place of a cable's text on its wire. It goes along with the wire. */
export interface CablePlace {
  /** Which stretch of the wire, from its start. */
  run: number;
  /** How far along it the middle of the text is, 0 to 1 from its top or left
   *  end, and units to add to that. */
  t: number;
  d?: number;
  /** From the line to the baseline next to it; negative is left or above. */
  off: number;
  /** 'middle' above or below a level stretch, 'start' or 'end' beside an
   *  upright one. */
  anchor: 'start' | 'middle' | 'end';
  /** Runs up along an upright stretch. */
  upward?: boolean;
  /** Wrapped to lines of so many characters. */
  chars?: number;
}

export interface Placement {
  at: [number, number];
  rot?: 0 | 90 | 180 | 270;
  mirror?: boolean;
  /**
   * Size of the symbol relative to the library drawing. Absent → 1, which is
   * what every diagram written before this field existed renders at. Scales
   * the symbol AND its terminal positions (so wires still land on the pins);
   * line weight and label text size stay the drawing's own. Clamped to
   * `SYMBOL_SCALE_MIN…MAX` by every reader.
   */
  scale?: number;
}

/** Smallest / largest symbol size a placement may ask for. */
export const SYMBOL_SCALE_MIN = 0.25;
export const SYMBOL_SCALE_MAX = 4;

/** Clamp a stored `Placement.scale` to a usable factor (absent/invalid → 1). */
export function clampSymbolScale(s: unknown): number {
  if (typeof s !== 'number' || !Number.isFinite(s) || s <= 0) return 1;
  return Math.min(SYMBOL_SCALE_MAX, Math.max(SYMBOL_SCALE_MIN, s));
}

export type AnnotationId = string;

/**
 * Ink colour for anything drawn on the canvas — devices, buses, wires and
 * free annotations alike.
 *
 * A closed set of NAMES rather than free hex, because the canvas has a dark
 * theme: a literal colour cannot follow it, so a user who picked black would
 * watch their drawing disappear the moment they switched. Each name resolves
 * to a light/dark pair (and a DXF ACI index) in `lib/colors.ts`, so the same
 * choice reads correctly in both themes and survives export to CAD.
 *
 * `default` deliberately means "whatever ink the theme uses" — absent is the
 * same as `default`, which is why every colour field is optional and why a
 * diagram written before colours existed renders byte-identically.
 */
export type DiagramColor =
  | 'default'
  | 'red'
  | 'blue'
  | 'green'
  | 'amber'
  | 'gray'
  | 'violet'
  | 'pink'
  /** IEC 60445 L1. */
  | 'brown'
  /** IEC 60445 PE — rendered as green with yellow stripes on wires and
   *  rails (every output: canvas, SVG/PNG/PDF, DXF); plain green elsewhere. */
  | 'green-yellow';

/** Stroke style shared by rect / ellipse / line annotations. */
export type AnnotationStroke = 'solid' | 'dashed' | 'dotted';
/** Stroke weight for shape annotations, in nominal canvas units. */
export type AnnotationStrokeWidth = 1 | 2 | 3;
/** Rect fill: `tint` is a faint foreground wash that never occludes content. */
export type AnnotationFill = 'none' | 'tint';
/** Arrowheads on a line annotation (leader / callout use). */
export type LineArrow = 'none' | 'end' | 'both';

/**
 * Free annotations — decoration layered over the diagram, never part of the
 * electrical model. Discriminated on `type`; a missing `type` means `text`
 * (files written before rect/line/table existed carry bare text annotations).
 *
 * Every variant anchors at `at` so "move annotation" is uniformly "patch
 * `at`" — line points are stored *relative* to `at` for the same reason.
 */
export interface TextAnnotation {
  id: AnnotationId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  type?: 'text';
  at: [number, number];
  text: string;
  fontSize?: number;
  color?: DiagramColor;
}

/**
 * Rectangle — plain box or a labeled group frame (dashed box around a
 * cabinet / section). Purely decorative: it never owns the elements inside
 * it, and its interior is click-transparent so content stays selectable.
 */
export interface RectAnnotation {
  id: AnnotationId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  type: 'rect';
  at: [number, number];
  size: [number, number];
  /** Default `dashed` — the group-frame convention. */
  stroke?: AnnotationStroke;
  /** Default 1. */
  strokeWidth?: AnnotationStrokeWidth;
  /** Default `none`. */
  fill?: AnnotationFill;
  /** Default `default` (theme ink). */
  color?: DiagramColor;
  /** Optional caption drawn inside the top-left corner. */
  label?: string;
}

/**
 * Ellipse / circle — the shape the rect tool could never stand in for.
 *
 * Anchored by its BOUNDING BOX (`at` = top-left, `size` = w×h) rather than
 * centre+radii, so every box-shaped affordance already written for rects —
 * the 8 resize grips, the drag-to-draw gesture, the bbox helpers, marquee
 * hit-testing — applies unchanged. Shift while drawing constrains to a circle.
 */
export interface EllipseAnnotation {
  id: AnnotationId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  type: 'ellipse';
  at: [number, number];
  size: [number, number];
  /** Default `solid` — unlike a rect, an ellipse is a drawn shape, not a frame. */
  stroke?: AnnotationStroke;
  /** Default 1. */
  strokeWidth?: AnnotationStrokeWidth;
  /** Default `none`. */
  fill?: AnnotationFill;
  /** Default `default` (theme ink). */
  color?: DiagramColor;
  /** Optional caption drawn inside the top-left of the bounding box. */
  label?: string;
}

/** Straight/poly line, optionally arrowed (leader lines, dividers). */
export interface LineAnnotation {
  id: AnnotationId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  type: 'line';
  at: [number, number];
  /** ≥2 vertices, relative to `at`. */
  points: [number, number][];
  /** Default `solid`. */
  stroke?: AnnotationStroke;
  /** Default 1. */
  strokeWidth?: AnnotationStrokeWidth;
  /** Default `default` (theme ink). */
  color?: DiagramColor;
  /** Default `none`. */
  arrow?: LineArrow;
}

/** Freehand grid table; cells are plain single-line text. */
export interface TableAnnotation {
  id: AnnotationId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  type: 'table';
  at: [number, number];
  colWidths: number[];
  rowHeights: number[];
  /** `cells[row][col]`, sized `rowHeights.length × colWidths.length`. */
  cells: string[][];
  fontSize?: number;
  color?: DiagramColor;
}

/**
 * Enclosure — a panel, cabinet, junction box or any other physical housing,
 * drawn as a frame around the devices it contains and tagged with its name /
 * designation ("ADU panel", "=+A1"). The name sits just above the top-left
 * corner, outside the frame, so it never collides with what is inside.
 *
 * Membership is never stored. The frame owns nothing: dragging it moves only
 * the frame (so it can be fitted around a finished drawing without disturbing
 * it), and Alt-dragging it carries along whatever lies inside it at that
 * moment. Containment is geometric and decided at the start of the gesture,
 * so there is no membership list to fall out of date.
 */
export interface EnclosureAnnotation {
  id: AnnotationId;
  /** Who created it (see `Provenance`). Absent = the user. */
  by?: Provenance;
  type: 'enclosure';
  at: [number, number];
  size: [number, number];
  /** Name / designation tag. */
  name?: string;
  /** Default `dashed` — the enclosure convention. */
  stroke?: AnnotationStroke;
  /** Default 1. */
  strokeWidth?: AnnotationStrokeWidth;
  /** Default `none`. */
  fill?: AnnotationFill;
  /** Default `default` (theme ink). */
  color?: DiagramColor;
}

export type Annotation =
  | TextAnnotation
  | RectAnnotation
  | EllipseAnnotation
  | EnclosureAnnotation
  | LineAnnotation
  | TableAnnotation;

/** `type` of an annotation with the text default applied. */
export type AnnotationKind =
  | 'text'
  | 'rect'
  | 'ellipse'
  | 'enclosure'
  | 'line'
  | 'table';

/**
 * The box-anchored shapes. They share `at` + `size`, which is the whole reason
 * the resize grips and bbox code can treat them as one thing.
 */
export type BoxAnnotation = RectAnnotation | EllipseAnnotation | EnclosureAnnotation;

export function annotationKind(a: Annotation): AnnotationKind {
  return a.type ?? 'text';
}

export function isTextAnnotation(a: Annotation): a is TextAnnotation {
  return a.type === undefined || a.type === 'text';
}

/**
 * Loose patch type for `updateAnnotation` — a partial over the union of all
 * variant fields (minus identity). The store merge preserves the original
 * `type`, so a patch can only touch fields meaningful to that variant.
 */
export type AnnotationPatch = Partial<
  Omit<TextAnnotation, 'id' | 'type'> &
    Omit<RectAnnotation, 'id' | 'type'> &
    Omit<EllipseAnnotation, 'id' | 'type'> &
    Omit<EnclosureAnnotation, 'id' | 'type'> &
    Omit<LineAnnotation, 'id' | 'type'> &
    Omit<TableAnnotation, 'id' | 'type'>
>;
