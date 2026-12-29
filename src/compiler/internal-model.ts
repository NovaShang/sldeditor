/**
 * Runtime-only model (`InternalModel`) — what the renderer consumes. Compiled
 * from `DiagramFile`; never serialized. Indexed for O(1) per-element lookup.
 */

import type {
  Annotation,
  Bus,
  BusId,
  DiagramType,
  Element,
  ElementId,
  Junction,
  JunctionId,
  LibraryEntry,
  NodeId,
  Orientation,
  Placement,
  Sheet,
  TerminalRef,
  TerminalRole,
  WireEnd,
} from '../model';
import { clampSymbolScale } from '../model';
import { LIBRARY } from './library-index';

/** Element + the resolved library record for its `kind`. */
export interface ResolvedElement {
  element: Element;
  /** Undefined if `kind` is unknown to the library — render as placeholder. */
  libraryDef?: LibraryEntry;
}

/** Placement after defaults applied (rot=0, mirror=false). Devices only. */
export interface ResolvedPlacement {
  at: [number, number];
  rot: 0 | 90 | 180 | 270;
  mirror: boolean;
  /** Symbol size factor, already clamped. Optional so the many literal
   *  placements built by auto-layout stay valid; absent = 1. */
  scale?: number;
}

/** Bus geometry resolved at compile time. `axis` derived from `rot`. */
export interface BusGeometry {
  at: [number, number];
  span: number;
  rot: 0 | 90 | 180 | 270;
  axis: 'x' | 'y';
}

export interface ResolvedBus {
  bus: Bus;
  geometry: BusGeometry;
}

export interface ResolvedJunction {
  junction: Junction;
  /** Canvas coordinate of the point node. */
  world: [number, number];
  /**
   * How many wire ends terminate at this junction. Drives the solder-dot
   * convention: a visible dot is only *required* where 3+ conductors meet
   * (T / cross). Degree ≤ 2 is a corner or pass-through — no dot needed, and
   * a dot there would falsely read as a tap. The renderer hides low-degree
   * dots until the user interacts; export omits them entirely.
   */
  degree: number;
}

export interface TerminalGeometry {
  ref: TerminalRef;
  elementId: ElementId;
  pin: string;
  /** Canvas coordinates (after rot/mirror/translate). */
  world: [number, number];
  /** Cardinal direction the terminal exits in canvas frame. */
  orientation: Orientation;
  /** Set on a PE / N auxiliary pin (`LibraryEntry.auxTerminals`). */
  role?: TerminalRole;
}

export interface ConnectivityNode {
  id: NodeId;
  /** Mixed: device terminal refs (`X.Y`) and bare bus ids (`X`). */
  terminals: WireEnd[];
}

/** Compile-time issue. Non-fatal; renderer keeps drawing. */
export interface Diagnostic {
  /** Stable code (`E001`..`W999`). */
  code: string;
  severity: 'error' | 'warning';
  message: string;
  /** JSON Pointer pointing into the source DiagramFile, when applicable. */
  pointer?: string;
}

/**
 * Per-wire rendered path. One polyline per visible wire in the diagram.
 * Selection / hit-test / user-route override all key on `wireId`.
 */
export interface WireRender {
  wireId: import('../model').WireId;
  path: [number, number][];
  /** True if this came from `Wire.path` (user-edited); false = auto-routed. */
  userEdited?: boolean;
  /** Display label carried over from `Wire.label` (phase designation etc.). */
  label?: string;
  /** What `Wire.params` prints, apart from the label: "YJV22 4×95 mm²". */
  cable?: string;
  /** Where that text is (`label-room.ts`); absent when labels are off. */
  cableAt?: import('../lib/wire-labels').PlacedWireLabelBlock;
  /** `Wire.cablePlace` it was worked out from, or would be stored as. */
  cablePlace?: import('../model').CablePlace;
  /** Ink colour carried over from `Wire.color`. Same pass-through as `label`:
   *  the canvas and the exporters both read the compiled model, so copying it
   *  here keeps them from disagreeing about a wire's colour. */
  color?: import('../model').DiagramColor;
  /**
   * What to DRAW when it differs from `path`: the path with wire-crossing
   * hops sampled in. Present only when the document has `meta.wireHops` on
   * and this wire hops somewhere. `path` stays the logical route — hit
   * testing, labels, editing and connectivity never see the arcs.
   */
  drawn?: [number, number][];
}

export interface InternalModel {
  elements: Map<ElementId, ResolvedElement>;
  buses: Map<BusId, ResolvedBus>;
  junctions: Map<JunctionId, ResolvedJunction>;
  terminals: Map<TerminalRef, TerminalGeometry>;
  nodes: Map<NodeId, ConnectivityNode>;
  layout: Map<ElementId, ResolvedPlacement>;
  /** Rendered polyline per wire id. */
  wireRenders: Map<import('../model').WireId, WireRender>;
  /** Automatic wires whose plain route is not clear, whichever way they are
   *  drawn. Absent for documents that draw every wire plain. */
  unclear?: ReadonlySet<import('../model').WireId>;
  /** The net each drawn wire is part of. */
  wireNodes: Map<import('../model').WireId, NodeId>;
  /** The document has `meta.wireHops` on. */
  hops?: true;
  terminalToNode: Map<WireEnd, NodeId>;
  elementToTerminals: Map<ElementId, TerminalRef[]>;
  diagnostics: Diagnostic[];
  /**
   * The kinds this document can resolve: the built-in library plus its own
   * `customKinds`, merged once per compile.
   *
   * It lives here because `getLibraryEntry` is a module-level lookup and a
   * custom kind is per-document — a global function has no way to know which
   * drawing is asking. Everything that needs to resolve a kind (the palette,
   * the place ghost, the property panel, the agent's geometry checks) already
   * holds the compiled model, so putting the merged view on it means one
   * source of truth instead of each consumer doing its own merge and drifting.
   */
  library: ReadonlyMap<string, LibraryEntry>;
  /**
   * The document's drawing type (`diagramTypeOf(diagram)`), carried here for
   * the same reason as `library`: the renderers and exporters only receive
   * the compiled model, and circuit diagrams draw differently (pin
   * designations, solder dots at device pins and bus taps, PE stripes). A
   * host calling `buildExportSvg(internal)` gets the right drawing without
   * having to pass the type along.
   */
  diagramType: DiagramType;
  /** Set when the document prints its contact index (`meta.contactIndex`),
   *  with what the exporters need to place it. */
  contactIndex?: { sheets?: readonly Sheet[]; annotations?: readonly Annotation[] };
}

export function emptyInternalModel(): InternalModel {
  return {
    elements: new Map(),
    buses: new Map(),
    junctions: new Map(),
    terminals: new Map(),
    nodes: new Map(),
    layout: new Map(),
    wireRenders: new Map(),
    wireNodes: new Map(),
    terminalToNode: new Map(),
    elementToTerminals: new Map(),
    diagnostics: [],
    library: LIBRARY,
    diagramType: 'sld',
  };
}

export function resolvePlacement(p?: Placement): ResolvedPlacement {
  return {
    at: p?.at ?? [0, 0],
    rot: p?.rot ?? 0,
    mirror: p?.mirror ?? false,
    ...(p?.scale !== undefined && clampSymbolScale(p.scale) !== 1
      ? { scale: clampSymbolScale(p.scale) }
      : {}),
  };
}

export function busAxisFromRot(rot: 0 | 90 | 180 | 270): 'x' | 'y' {
  return rot === 90 || rot === 270 ? 'y' : 'x';
}
