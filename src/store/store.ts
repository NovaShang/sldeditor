/**
 * Zustand store — the single source of truth for the editor.
 *
 * Mutation rule: the only way to change `diagram` is `dispatch(mutator)`.
 * `dispatch` snapshots the previous diagram onto an undo stack, applies the
 * mutation, recompiles, and clears the redo stack. Targeted helpers
 * (`moveElements`, `addWire`, …) are thin wrappers around `dispatch`.
 *
 * Selection / tool / cursor state lives in the store too, but does *not*
 * participate in the undo stack — Figma convention: ephemeral UI state
 * doesn't pollute history.
 *
 * Viewport (pan/zoom) is deliberately *not* in the store: it lives on a DOM
 * ref to avoid React re-renders during gesture loops.
 */

import { emitGesture } from './gesture-events';
import { create, type StateCreator } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { persist } from 'zustand/middleware';
import {
  compile,
  keepWireRoutes,
  keptForEdit,
  asShown,
  settleLabelParams,
  settleLabels,
  settleWires,
  withRerouted,
  type InternalModel,
  type ResolvedPlacement,
  type BusGeometry,
} from '../compiler';
import type { FileSession } from '../lib/file-io';
import type { AnnotationDraft } from '../lib/annotation-geom';
import type {
  Annotation,
  AnnotationId,
  AnnotationPatch,
  Bus,
  BusId,
  BusLayout,
  DiagramColor,
  DiagramFile,
  DiagramMeta,
  DiagramType,
  Element,
  ElementId,
  EllipseAnnotation,
  EnclosureAnnotation,
  Junction,
  JunctionId,
  LineAnnotation,
  NodeId,
  Placement,
  RectAnnotation,
  TableAnnotation,
  TerminalRef,
  TextAnnotation,
  Wire,
  WireEnd,
  WireId,
} from '../model';
import {
  newAnnotationId,
  newBusId,
  newPlacedElement,
  wireIdFromEnds,
} from './id-allocator';
import { normalizePath } from '../model/wire-path';
import { arrange, type ArrangeOp } from './arrange';
import { autoArranged } from './auto-arrange';
import { beside, busReaching, duplicateOffset, pasteOffset, withCopies, type ClipboardData, type Copied } from './copies';
import { isBlankPage } from '../lib/blank-page';
import { keepPlaces } from './keep-places';
import { withKind, type KindChange } from './replace-kind';
import { showEditedBus } from './bus-label';
import { withoutJunctions } from './close-junctions';
import { DELETE_CLOSES_WIRE, healSeries } from './series';
import { annotationKind, clampSymbolScale } from '../model';
import { numberWiresByPotential } from '../model/wire-numbers';
import { hasContent, isCircuitDiagram } from '../model/diagram-type';
import { useHostActions } from '../hooks/use-host-actions';
import { t } from '../i18n';
import { setNamesFor } from '../i18n/library';
import {
  SHEET_GAP_MM,
  UNITS_PER_MM,
  DEFAULT_LABEL_FONT,
  clampSheetScale,
  fitScale,
  labelFontForPrint,
  migrateLegacyFrame,
  nextSheetId,
  normalizeTitleBlockFields,
  sheetAroundBox,
  sheetRect,
  type PaperId,
  type Sheet,
  type SheetOrientation,
  type SheetFit,
  type TitleBlockShared,
} from '../model/sheet';
import { computeContentBbox } from '../lib/export-image';
import { ENCLOSURE_CARRIES, sheetContentIds, withCarried } from '../canvas/sheet-hit';
import { familyOf } from '../lib/kind-families';
import { endOwner, translateManualWirePaths } from './group-move';
import { planSheetFit, sheetContentBox, type PrintPlan } from '../lib/print-check';
import { withJunction, withJunctionOnWire, withMergedJunction, withNewWire, withWireEnd, type WireEndSpec } from './connect-wire';
import { wireAt } from './crossing';
import { connectionAt, connectTouchingPins, mayGoOn } from './touching-pins';
import { pruneOrphanedJunctions } from './prune-junctions';
import { pruneStaleLayout } from '../model/stale-layout';
import { settleAuto } from './settle-auto';
import { settleUnsure } from '../model/unsure';
import { removeBindingsForTargets } from '../runtime/bindings';
import { TRIP_CONTACT_KINDS, nextContactPins, pinLabelsOnRename, pinLabelsWith } from '../lib/contact-numbers';
import { renamedTogether, withTag } from '../lib/operators';
import {
  DRAFT_KEY,
  DRAFT_VERSION,
  hasDiagramContent,
  loadDraft,
  peekDraft,
  pushBackup,
  pushOwnDraft,
  readBackup,
  saveDraft,
  saveTabDraft,
  startNewDraft,
} from './drafts';

const EMPTY_DIAGRAM: DiagramFile = { version: '1', elements: [] };
/** What every document goes through on its way into the editor. */
const normalizeLoaded = (d: DiagramFile): DiagramFile =>
  pruneStaleLayout(migrateLegacyFrame(d));
const HISTORY_LIMIT = 100;
/** Documents that were open in a store: put back by a host (its own undo),
 *  they come back line for line, not as an edit of what is open now. */
const seen = new WeakSet<DiagramFile>();
/** Documents that were arranged as a whole: their labels are placed anew. */
const arranged = new WeakSet<DiagramFile>();
const allArranged = (d: DiagramFile, internal: InternalModel): DiagramFile => {
  const out = autoArranged(d, internal);
  if (out !== d) arranged.add(out);
  return out;
};
/** Documents that came by `setDiagram` or from a file. */
const loadedDocs = new WeakSet<DiagramFile>();
export const isLoaded = (d: DiagramFile): boolean => loadedDocs.has(d);

const opened = (d: DiagramFile): DiagramFile => {
  seen.add(d);
  return d;
};
/**
 * Clone an item for the clipboard as the USER's: a pasted copy is something
 * the user made, whoever drew the original, so its `by` provenance mark is
 * dropped (see `Provenance` in model/types).
 */
function userCopy<T extends { by?: unknown }>(item: T): T {
  const cloned = structuredClone(item);
  delete cloned.by;
  return cloned;
}

const PASTE_OFFSET = 20;

function defaultTool(): ToolId {
  if (typeof window === 'undefined') return 'select';
  try {
    return window.matchMedia('(pointer: coarse)').matches ? 'pan' : 'select';
  } catch {
    return 'select';
  }
}

export type ToolId =
  | 'select'
  | 'pan'
  | 'circuit'
  | 'wire'
  | 'place'
  | 'busbar'
  | 'junction'
  | 'text'
  | 'rect'
  | 'ellipse'
  | 'enclosure'
  | 'line'
  | 'table';

/** Annotation body accepted by `insertAnnotation` (id minted by the store). */
export type NewAnnotation =
  | Omit<TextAnnotation, 'id'>
  | Omit<RectAnnotation, 'id'>
  | Omit<EllipseAnnotation, 'id'>
  | Omit<EnclosureAnnotation, 'id'>
  | Omit<LineAnnotation, 'id'>
  | Omit<TableAnnotation, 'id'>;

export type { WireEndSpec } from './connect-wire';

/** Live state of an in-progress wire drag (origin). */
/** See `EditorState.placeTemplate`. */
export interface PlaceTemplate {
  kind: string;
  /** Device tag as the device writes it, e.g. "-KM1". */
  tag: string;
  /** One contact on these numbers, the one that is still free. */
  pins?: Record<string, string>;
}

export interface WireDragFrom {
  /** The wire whose end `k` is being put elsewhere; absent for a new wire. */
  moves?: { wireId: WireId; k: 0 | 1 };
  spec: WireEndSpec;
  /** Anchor point for the preview line. */
  world: [number, number];
  /** Existing-end ref when the origin is a pin/bus/junction, else null. */
  ref: WireEnd | null;
}

export interface EditorState {
  // ---- Document --------------------------------------------------------
  diagram: DiagramFile;
  internal: InternalModel;
  fileSession: FileSession | null;

  // ---- Ephemeral UI state ---------------------------------------------
  activeTool: ToolId;
  placeKind: string | null;
  lastPlaceKind: string | null;
  wireFromTerminal: WireEnd | null;
  /** Canonical in-progress wire-drag origin (supports free-space starts). */
  wireDragFrom: WireDragFrom | null;
  placeFromTerminal: WireEnd | null;
  /**
   * Identity the next placement of `kind` takes: another contact of device
   * `tag`, with the device's next free terminal numbers (`armContact`).
   * Lives as long as the place tool stays armed with that kind.
   */
  placeTemplate: PlaceTemplate | null;
  busbarDrawStart: [number, number] | null;
  cursorSvg: [number, number] | null;
  /** Selected devices, buses and/or junctions (shared id namespace). */
  selection: ElementId[];
  /** Selected single wire (mutually exclusive with selection/selectedNode). */
  selectedWire: WireId | null;
  /** Selected ConnectivityNode — used for "select the whole electrical
   *  node" operations. Mutually exclusive with the others. */
  selectedNode: NodeId | null;
  /**
   * Selected free annotations. A *separate* channel from `selection` rather
   * than extra members in it: annotation ids live in their own namespace and
   * every consumer of `selection` (layout, rotate/mirror, wire endpoints,
   * auto-arrange) assumes element/bus/junction ids. The two coexist — a
   * marquee can produce a mixed selection and drag it as one — while wire and
   * node selection stay mutually exclusive with both.
   *
   * Annotation-only affordances (resize handles, the annotation property
   * panel, click-again-to-edit) are single-target by nature and key off
   * `soleSelectedAnnotation` rather than this list.
   */
  selectedAnnotations: AnnotationId[];
  /** The selected drawing sheet (its own channel: selecting a sheet clears
   *  the others and vice versa). */
  selectedSheet: string | null;
  editingAnnotation: AnnotationId | null;
  /** Table cell being edited (`[row, col]`), only with `editingAnnotation`. */
  editingCell: [number, number] | null;
  /** In-progress rect/line/table drag published by the drawing tools. */
  annotationDraft: AnnotationDraft | null;
  /**
   * Ephemeral geometry override rendered *instead of* the model annotation
   * with the same id — resize/vertex handles publish live previews here and
   * commit a single `updateAnnotation` on release, so a whole handle drag is
   * one undo entry (dispatching per pointermove would flood history).
   */
  annotationPreview: Annotation | null;
  editingElement: ElementId | null;
  /** View-only mode: disables every editing interaction and hides the editing
   *  chrome while keeping pan/zoom. Set via the OneLineEditor `readOnly` prop.
   *  Ephemeral — never persisted (see the storage wrapper below). */
  readOnly: boolean;

  // ---- History ---------------------------------------------------------
  past: DiagramFile[];
  future: DiagramFile[];

  // ---- Clipboard (ephemeral, not in history) --------------------------
  clipboard: ClipboardData | null;
  clipboardPasteIndex: number;

  // ---- Mutation API ----------------------------------------------------
  /** Replace the document: clears undo and forgets the open file, so the next
   *  save asks where to. The drawing it replaces goes to the draft backups.
   *  `template`: the document is a template, not the user's work; until its
   *  first edit it gives way without a place among them. */
  setDiagram: (diagram: DiagramFile, opts?: { template?: boolean }) => void;
  setFileSession: (session: FileSession | null) => void;
  loadDiagramFromFile: (diagram: DiagramFile, session: FileSession) => void;

  dispatch: (mutator: (d: DiagramFile) => DiagramFile, label?: string) => void;
  undo: () => void;
  redo: () => void;

  // ---- UI actions ------------------------------------------------------
  setActiveTool: (tool: ToolId, opts?: { placeKind?: string | null }) => void;
  setPlaceKind: (kind: string | null) => void;
  setWireFromTerminal: (ref: WireEnd | null) => void;
  setWireDragFrom: (from: WireDragFrom | null) => void;
  setPlaceFromTerminal: (ref: WireEnd | null) => void;
  setBusbarDrawStart: (pt: [number, number] | null) => void;
  setCursorSvg: (pt: [number, number] | null) => void;
  /**
   * Arm the place tool with another contact of the device `sourceId` belongs
   * to: the next click (or press on a pin) places a `kind` contact tagged
   * like the device, numbered with its next free terminal numbers.
   */
  armContact: (sourceId: ElementId, kind: string, pins?: Record<string, string>) => void;
  /**
   * Give the element just placed the armed template's identity (tag + next
   * free pins). Folded into the placement's own undo step: no history entry.
   */
  stampPlaced: (id: ElementId) => void;

  /**
   * Replace the element/bus/junction selection. `annIds` replaces the
   * annotation selection in the same update (the marquee commits both at
   * once); omitted, annotations are cleared unless `ids` is empty.
   */
  setSelection: (ids: ElementId[], annIds?: AnnotationId[]) => void;
  toggleInSelection: (id: ElementId) => void;
  clearSelection: () => void;
  setSelectedWire: (id: WireId | null) => void;
  setSelectedNode: (nodeId: NodeId | null) => void;
  /** Select exactly one annotation (replacing both selection channels). */
  setSelectedAnnotation: (id: AnnotationId | null) => void;
  /** Shift-click equivalent for annotations: add/remove without replacing. */
  toggleAnnotationInSelection: (id: AnnotationId) => void;
  setEditingAnnotation: (id: AnnotationId | null) => void;
  setEditingCell: (cell: [number, number] | null) => void;
  setAnnotationDraft: (draft: AnnotationDraft | null) => void;
  setAnnotationPreview: (preview: Annotation | null) => void;
  setEditingElement: (id: ElementId | null) => void;
  setReadOnly: (readOnly: boolean) => void;

  // ---- Clipboard actions ----------------------------------------------
  copySelection: () => void;
  /** Copy, then `deleteSelection`, with its answer. */
  cutSelection: () => boolean;
  /** Paste with the middle at `at`, or as near to it as there is room.
   *  Without `at`: a little right of and below the original, further each time.
   *  `grid`: the step positions stay on, 0 for none. */
  pasteClipboard: (opts?: { at?: [number, number]; grid?: number; pointed?: boolean }) => void;
  /** Another one of what is selected, beside it: in a row of feeders at the
   *  next place, on the same bus. Again after moving the copy: the same move
   *  once more. The clipboard stays as it is. */
  duplicateSelection: () => void;

  // ---- Auto-layout actions --------------------------------------------
  autoArrangeAll: () => void;
  autoArrangeSelection: () => void;
  fillUnplacedAll: () => void;
  fillUnplacedSelection: () => void;

  // ---- Document edit shortcuts ----------------------------------------
  /**
   * Translate elements / buses / junctions (and optionally annotations) in a
   * single dispatch, so one drag gesture is one undo entry. Manual wire
   * routes whose *both* endpoints are in `deltas` travel with the move (see
   * `translateManualWirePaths`).
   *
   * `connect`: this is a drop by hand, so pins it brings together are
   * connected in the same undo step (see `touching-pins`). Returns the points
   * where that happened.
   */
  moveElements: (
    deltas: ReadonlyMap<ElementId, [number, number]>,
    annotationDeltas?: ReadonlyMap<AnnotationId, [number, number]>,
    opts?: { connect?: boolean },
  ) => [number, number][];
  /**
   * Move everything selected (or the selected sheet with what is on it) by one
   * press of an arrow key. Presses in quick succession are one undo step.
   * Returns the points where pins met and were connected.
   */
  nudgeSelection: (dx: number, dy: number) => [number, number][];
  /** Align or distribute what is selected, in one undo step (see `arrange`).
   *  `grid`: the step positions stay on, 0 for none. */
  arrangeSelection: (op: ArrangeOp, grid?: number) => void;
  /** Delete everything selected — elements, buses, junctions *and*
   *  annotations — in one undo entry. The wire a device sat in is closed again
   *  unless `closeWires` says otherwise (default: `DELETE_CLOSES_WIRE`), and
   *  only where that is safe (`close-safe`). True when a wire was left open
   *  for that reason. A junction leaves the wires that run through it; one
   *  where nothing but different cables meet stays (`close-junctions`). */
  deleteSelection: (opts?: { closeWires?: boolean }) => boolean;
  /** Drop a single wire by id. */
  deleteSelectedWire: () => void;
  /** Drop every wire touching the currently selected ConnectivityNode. */
  deleteSelectedNode: () => void;
  rotateSelection: (deltaDegrees: 90 | -90 | 180) => void;
  mirrorSelection: () => void;
  /**
   * Recolour everything selected — elements, buses, the selected wire *and*
   * annotations — in one undo entry.
   *
   * Colour has been on the model since 0.21 and the agent could already set
   * it, but by hand it was one object at a time. The only user feedback of the
   * 2026-08-22→28 week was "I would like to multi select and change colour.
   * Changing item colour, by colour is hectic." Junctions are excluded because
   * they carry no `color` — they render as connection dots in theme ink.
   *
   * `'default'` DELETES the field rather than storing the word: a diagram with
   * no colours has to keep serialising exactly as it did before colours
   * existed, which the SVG/DXF exporters depend on.
   */
  setSelectionColor: (color: DiagramColor) => void;
  /**
   * Put the structural labels of every selected element back on the anchor
   * their library entry declares — the undo for a label the user dragged
   * somewhere they now regret. Dispatches nothing when no selected element
   * carries an offset, so it never contributes an empty undo step.
   */
  resetSelectionLabelOffset: () => void;
  /** Where the user dropped the label of an element or bus (`labelOffset`);
   *  undefined puts it back where it goes by itself. */
  setLabelOffset: (id: ElementId | BusId, offset: [number, number] | undefined) => void;
  /** Name a bus; undefined clears it. A label nobody has switched on or off
   *  comes on with the name (see `showEditedBus`). */
  renameBus: (id: BusId, name: string | undefined) => void;
  addElement: (
    kind: string,
    at: [number, number],
    extra?: Partial<Element>,
  ) => ElementId;
  addBus: (
    at: [number, number],
    span: number,
    rot?: 0 | 90 | 180 | 270,
  ) => BusId;
  /** Drop a free-standing junction (point connection node) at `at`. */
  /** A junction at `at`; with `onWire`, tapped into that wire there. It joins
   *  every wire through that spot. Where there is a connection point already
   *  the wires join that one, and its ref comes back. */
  addJunction: (at: [number, number], onWire?: WireId) => JunctionId;
  updateJunction: (id: JunctionId, patch: Partial<Junction>) => void;
  /** Move junction `id` onto wire `onWire` at `at`, where it joins every wire
   *  that runs there. */
  putJunctionOnWire: (id: JunctionId, onWire: WireId, at: [number, number]) => void;
  /**
   * Fold a junction into another connection point: every wire that ended at
   * the junction now ends at `target` (re-routed), and the junction goes. A
   * wire that would join `target` to itself, or duplicate an existing wire,
   * is dropped. One undo entry. This is what dropping a free wire end onto
   * a pin, a bus or another joint means — before it, the end only moved and
   * sat on the pin looking connected while it was not.
   */
  mergeJunctionInto: (id: JunctionId, target: WireEnd) => void;
  setSelectedSheet: (id: string | null) => void;
  /**
   * Add a sheet. The first one frames the existing drawing (enlarging the
   * frame when the drawing is bigger than the paper); later ones go to the
   * right of the last sheet, at its scale. Returns the new id and selects it.
   */
  addSheet: (paper: PaperId, orientation: SheetOrientation) => string;
  updateSheet: (id: string, patch: Partial<Omit<Sheet, 'id'>>) => void;
  /** Delete a sheet, and with `'delete'` what is drawn on it too (default: it
   *  stays on the canvas). One undo entry either way. */
  removeSheet: (id: string, contents?: 'keep' | 'delete') => void;
  /** Move a sheet one place earlier (-1) or later (+1) in page order. */
  reorderSheet: (id: string, dir: -1 | 1) => void;
  /** Move a sheet and everything drawn inside it, one undo entry. */
  moveSheet: (id: string, dx: number, dy: number) => void;
  /** Enlarge the frame (nice scale steps) so everything inside or overlapping
   *  it fits the drawing area; keeps the content where it is. */
  fitSheet: (id: string) => void;
  /**
   * Fit the drawing to the sheet: size and place the frame so what the sheet
   * holds fills its drawing area as fully as the paper allows — enlarged when
   * the drawing is bigger than the paper, shrunk below paper size (so it
   * prints larger) when it is smaller. The drawing itself never moves.
   * With a single sheet "what it holds" is the whole drawing, so things
   * left outside the frame are pulled in.
   *
   * `paper` switches the paper first; `orientation: 'auto'` picks the one the
   * drawing prints larger on (default: keep the sheet's); `labels` also
   * raises `meta.labelFontSize` when labels would print under
   * PRINT_TEXT_MIN_MM (never lowers it). One undo entry. Returns what it
   * settled on, or null when the sheet is missing or holds nothing.
   */
  fitDrawingToSheet: (
    id: string,
    opts?: { paper?: PaperId; orientation?: SheetOrientation | 'auto'; labels?: boolean },
  ) => (SheetFit & { paper: PaperId; labelFontSize?: number }) | null;
  /** Set the document label size so labels print at the target size on
   *  this sheet. */
  enlargeLabelsForPrint: (id: string) => void;
  /**
   * Put the drawing on paper the way `advisePrint` worked out: frame, paper
   * and label size, in one undo step. `id` names the sheet to change; without
   * it a sheet is added (or, when the drawing has one already, that one is
   * used). Returns the sheet's id.
   */
  applyPrintPlan: (plan: PrintPlan, id?: string) => string;
  updateTitleBlock: (patch: Partial<TitleBlockShared>) => void;
  /**
   * Switch the document between single-line and circuit diagram. Only the
   * meta flag changes — elements, wires and positions are untouched; what
   * follows the flag is how the drawing is rendered and checked. `sld` drops
   * the field so an untouched document serialises exactly as before.
   */
  setDiagramType: (type: DiagramType) => void;
  /**
   * Wire numbering for circuit diagrams, by POTENTIAL: every wire on one
   * electrical node gets the same number; nodes are numbered in reading order
   * (top→bottom, then left→right). Nodes on a named supply rail (bus) take
   * the rail's name and are not numbered; main-circuit nodes (touching a
   * multi-pole power symbol) go by their phase labels and are not numbered.
   * Numeric labels are replaced; a hand-written non-numeric label (L1, PE,
   * 24V…) is kept, and its node is then named by hand and not numbered
   * either (stale numbers on every unnumbered node are removed). One undo
   * step; none when nothing changes.
   * Returns how many nodes were numbered. See `model/wire-numbers.ts`.
   */
  numberWires: () => number;
  /** Append a wire between two endpoints (idempotent — duplicate is a no-op). */
  addWire: (a: WireEnd, b: WireEnd) => void;
  /**
   * Commit a freshly-drawn wire. Each end may be an existing connectable, a
   * new junction (free-space drop), or a tap that splits an existing wire —
   * all minted/split in one dispatch so the gesture is a single undo step.
   */
  connectWire: (
    from: WireEndSpec,
    to: WireEndSpec,
    /** A route for the new wire, drawn from `from` to `to` (e.g. a branch
     *  pulled out of a rail keeps its tap where the rail was pressed). */
    opts?: { path?: [number, number][] },
  ) => void;
  /** Replace a wire's manual route. `null` clears it → back to auto-route. */
  updateWirePath: (id: WireId, path: [number, number][] | null) => void;
  /** Take end `k` of a wire off what it is on and put it on `to`, as one undo
   *  step; the wire stays selected. False when it cannot end there. */
  reconnectWire: (id: WireId, k: 0 | 1, to: WireEndSpec) => boolean;
  /** Live `updateWirePath` while a grip is dragged; settle with `endGesture`. */
  previewWirePath: (id: WireId, path: [number, number][]) => void;
  /** Clear a wire's manual route (alias for `updateWirePath(id, null)`). */
  resetWirePath: (id: WireId) => void;
  /**
   * Draw these wires the automatic way again, round what they cross, in one
   * undo step: what the drawing check's button does. A route drawn by hand is
   * replaced. Wires with no clear way keep crossing.
   */
  rerouteWires: (ids: WireId[]) => void;
  /**
   * Patch a wire's decoration fields (label, colour). Route edits go through
   * `updateWirePath`; endpoints are immutable (delete + redraw instead).
   */
  updateWire: (id: WireId, patch: Partial<Pick<Wire, 'label' | 'color' | 'params' | 'labelParams'>>) => void;
  updateElement: (id: ElementId, patch: Partial<Element>) => void;
  /**
   * Make an element another kind in place, in one undo entry: id, name,
   * colour, position, the ratings and states both kinds have, and the wires
   * stay. Within a family (`lib/kind-families.ts`) the pins are the same ones
   * and the state goes; otherwise see `replace-kind.ts`. Returns how many
   * wires have no pin any more and end free, and which params went.
   */
  changeKind: (id: ElementId, kind: string) => { loose: number; removed: number; dropped: string[] };
  /**
   * Mark a health-check issue intentional (or undo that). Stored in
   * `meta.healthDismissed` so it travels with the document; one undo entry.
   */
  setHealthDismissed: (issueId: string, dismissed: boolean) => void;
  updatePlacement: (id: ElementId, patch: Partial<Placement>) => void;
  /** The same patch on several devices, in one undo step. */
  updatePlacements: (ids: readonly ElementId[], patch: Partial<Placement>) => void;
  /**
   * Live placement change during a drag (the symbol-size grips): the canvas,
   * wires and labels follow every move, but nothing reaches the undo stack
   * until `endGesture(true)` — so one drag is one undo entry. The document as
   * it was when the first preview landed is kept and restored on cancel.
   */
  previewPlacement: (id: ElementId, patch: Partial<Placement>) => void;
  /** Close a preview gesture: commit as ONE undo entry, or roll it back. */
  endGesture: (commit: boolean) => void;
  /** Document before the in-flight preview gesture, or null when idle. */
  gestureBase: DiagramFile | null;
  updateBus: (id: BusId, patch: Partial<BusLayout>) => void;
  /** Live `updateBus` while a grip is dragged; settle with `endGesture`. */
  previewBus: (id: BusId, patch: Partial<BusLayout>) => void;
  addAnnotation: (at: [number, number], text?: string) => AnnotationId;
  /** Append a fully-specified annotation (rect / line / table / text). */
  insertAnnotation: (ann: NewAnnotation) => AnnotationId;
  updateAnnotation: (id: AnnotationId, patch: AnnotationPatch) => void;
  deleteAnnotation: (id: AnnotationId) => void;
  /**
   * Drop a symbol this document defines.
   *
   * Refuses while anything is still placed, and says how many — removing the
   * definition out from under live elements would turn them into unresolvable
   * kinds, which is the one failure mode that makes a file unopenable rather
   * than merely wrong. Returns the blocking count, or 0 on success.
   */
  removeCustomKind: (kindId: string) => number;
}

/**
 * The state initialiser, shared by the singleton editor store below and by
 * `createEditorStore()`. Kept as one function so a private instance (the
 * read-only viewer) behaves byte-for-byte like the editor's — same compile,
 * same selection semantics — without a second implementation to drift.
 */

/** The document without these devices, buses, junctions and annotations, and
 *  without the wires, bindings and loose joints that go with them. */
function withoutObjects(
  d: DiagramFile,
  internal: InternalModel,
  ids: ReadonlySet<string>,
  annIds: ReadonlySet<AnnotationId>,
  closeWires = DELETE_CLOSES_WIRE,
  said: { leftOpen?: boolean } = {},
): DiagramFile {
  // A joint taken out leaves the wires that run through it.
  if (closeWires && [...ids].some((id) => internal.junctions.has(id))) {
    const { diagram, kept } = withoutJunctions(d, internal, ids);
    ids = new Set([...ids].filter((id) => !kept.includes(id)));
    if (diagram !== d && [...ids].some((id) => !internal.junctions.has(id))) internal = compile(diagram);
    d = diagram;
    if (ids.size + annIds.size === 0) return d;
  }
  // A device taken out of a conductor closes it back up, pole by pole — the
  // inverse of dropping one onto a wire.
  const healed = closeWires ? healSeries(d, internal, ids) : { wires: [], junctions: [], leftOpen: false };
  said.leftOpen = healed.leftOpen;
  if (healed.wires.length) d = keepPlaces(d, internal);
  const elements = d.elements.filter((e) => !ids.has(e.id));
  const buses = (d.buses ?? []).filter((b) => !ids.has(b.id));
  const junctions = [...(d.junctions ?? []).filter((j) => !ids.has(j.id)), ...healed.junctions];
  const wires = [
    ...(d.wires ?? []).filter(
      (w) => !ids.has(endOwner(w.ends[0])) && !ids.has(endOwner(w.ends[1])),
    ),
    ...healed.wires,
  ];
  // Annotations are a separate channel but share the gesture, so they go
  // in the same dispatch — one undo entry for the whole mixed selection.
  const annotations = annIds.size
    ? (d.annotations ?? []).filter((a) => !annIds.has(a.id))
    : d.annotations;
  // Also drop junctions left orphaned by the wires we just removed.
  const prunedJunctions = pruneOrphanedJunctions(d.wires ?? [], wires, junctions);
  const layout = d.layout
    ? Object.fromEntries(
        Object.entries(d.layout).filter(([k]) => !ids.has(k)),
      )
    : undefined;
  // A binding whose target is gone is dead weight the viewer would have to
  // skip forever, so it goes with the element.
  return removeBindingsForTargets(
    {
      ...d,
      elements,
      buses: buses.length ? buses : undefined,
      junctions: prunedJunctions.length ? prunedJunctions : undefined,
      wires: wires.length ? wires : undefined,
      layout: layout && Object.keys(layout).length ? layout : undefined,
      annotations: annotations?.length ? annotations : undefined,
    },
    ids,
  );
}

/**
 * Translate devices, buses, junctions and annotations by per-id deltas (the
 * body of `moveElements`, shared with `moveSheet` so a sheet and its contents
 * move in one undo entry).
 */
export function applyMoves(
  d: DiagramFile,
  internal: InternalModel,
  deltas: ReadonlyMap<ElementId, [number, number]>,
  annotationDeltas?: ReadonlyMap<AnnotationId, [number, number]>,
): DiagramFile {
  const layout = { ...(d.layout ?? {}) };
  const busPatches = new Map<BusId, [number, number]>();
  const junctionPatches = new Map<JunctionId, [number, number]>();
  for (const [id, delta] of deltas) {
    if (internal.buses.has(id)) {
      busPatches.set(id, delta);
      continue;
    }
    if (internal.junctions.has(id)) {
      junctionPatches.set(id, delta);
      continue;
    }
    const resolved = internal.layout.get(id);
    const base: Placement =
      layout[id] ?? (resolved ? compactPlacement(resolved) : { at: [0, 0] });
    layout[id] = {
      ...base,
      at: [base.at[0] + delta[0], base.at[1] + delta[1]],
    };
  }
  let buses = d.buses;
  if (busPatches.size > 0) {
    buses = (d.buses ?? []).map((b) => {
      const delta = busPatches.get(b.id);
      if (!delta) return b;
      const cur =
        b.layout ?? compactBusLayout(internal.buses.get(b.id)!.geometry);
      return {
        ...b,
        layout: {
          ...cur,
          at: [cur.at[0] + delta[0], cur.at[1] + delta[1]],
        },
      };
    });
  }
  let junctions = d.junctions;
  if (junctionPatches.size > 0) {
    junctions = (d.junctions ?? []).map((j) => {
      const delta = junctionPatches.get(j.id);
      if (!delta) return j;
      const at = j.layout?.at ?? internal.junctions.get(j.id)?.world ?? [0, 0];
      return { ...j, layout: { at: [at[0] + delta[0], at[1] + delta[1]] } };
    });
  }
  let annotations = d.annotations;
  if (annotationDeltas?.size && annotations) {
    annotations = annotations.map((a) => {
      const delta = annotationDeltas.get(a.id);
      if (!delta) return a;
      return {
        ...a,
        at: [a.at[0] + delta[0], a.at[1] + delta[1]] as [number, number],
      };
    });
  }
  // Manual wire routes follow the move only when the whole conductor is
  // inside it — see `translateManualWirePaths` for why this can't live in
  // the compiler.
  const wires = translateManualWirePaths(d.wires, deltas);
  return { ...d, layout, buses, junctions, wires, annotations };
}

/** `applyMoves`, with the pins that now meet connected: what a drag does when
 *  it ends, and what its preview shows. */
export function applyDrop(
  d: DiagramFile,
  internal: InternalModel,
  deltas: ReadonlyMap<ElementId, [number, number]>,
  annotationDeltas?: ReadonlyMap<AnnotationId, [number, number]>,
): ReturnType<typeof connectTouchingPins> {
  const moved = applyMoves(d, internal, deltas, annotationDeltas);
  return connectTouchingPins(internal, moved, [...deltas.keys()], { magnet: !annotationDeltas?.size });
}

/** World bounds of everything drawn (devices, labels, wires, annotations),
 *  sheets excluded; null for an empty drawing. */
function drawingBox(
  d: DiagramFile,
  internal: InternalModel,
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  if (internal.elements.size === 0 && internal.buses.size === 0 && !(d.annotations?.length)) return null;
  const b = computeContentBbox(internal, {
    annotations: d.annotations,
    labelMode: d.meta?.labelMode,
    labelFontSize: d.meta?.labelFontSize,
  });
  return Number.isFinite(b.minX) && b.maxX > b.minX ? b : null;
}

/** The text fields of a sheet: empty text clears them. */
const SHEET_TEXT = ['title', 'number', 'date', 'scaleText', 'sheetNo'] as const;

/** Today as the title block writes it. */
export function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** The document with a new sheet, its title block filled with what is certain:
 *  the project (the host knows its name), today's date and that a schematic has
 *  no scale. All of it is ordinary text, there to be changed. The first sheet
 *  has the name of the drawing, if it has one of its own. Otherwise a sheet has
 *  no title: it goes by its place among the others, which may change. */
export function withNewSheet(d: DiagramFile, sheet: Sheet): DiagramFile {
  const tb = d.meta?.titleBlock;
  const project = tb?.project ?? useHostActions.getState().projectName?.trim();
  const named = d.meta?.title?.trim();
  const title = !d.sheets?.length && named !== project ? named : undefined;
  const filled: Sheet = { ...sheet, ...(title ? { title } : {}), date: today(), scaleText: t('sheet.scaleNone') };
  return {
    ...d,
    sheets: [...(d.sheets ?? []), filled],
    // The look of sheets that are there already is not this one's business.
    ...(d.sheets?.length ? {} : { meta: { ...d.meta, titleBlock: { ...tb, ...(project ? { project } : {}), fit: true } } }),
  };
}

/** From its first edit on, a title block sets long text to fit its cell. */
const withFittedTitleBlock = (d: DiagramFile): DiagramFile =>
  d.meta?.titleBlock?.fit ? d : { ...d, meta: { ...d.meta, titleBlock: { ...d.meta?.titleBlock, fit: true } } };

/** The wires on one electrical node: what `deleteSelectedNode` takes away,
 *  and the count the right-click menu announces before it does. */
export function wiresOfNode(d: DiagramFile, internal: InternalModel, nodeId: NodeId): Wire[] {
  const members = new Set<WireEnd>(internal.nodes.get(nodeId)?.terminals ?? []);
  return (d.wires ?? []).filter((w) => members.has(w.ends[0]) || members.has(w.ends[1]));
}

/** What the last mutators made, by their result, and what became of it. */
const worked = new WeakMap<DiagramFile, { from: DiagramFile; to: { diagram: DiagramFile; internal: InternalModel } }>();

/** `diagram` after `mutator`, with its wires settled and compiled; null when
 *  that changed nothing. */
function edited(
  diagram: DiagramFile,
  internal: InternalModel,
  mutator: (d: DiagramFile) => DiagramFile,
): { diagram: DiagramFile; internal: InternalModel } | null {
  // The mutator gets the document with its wires' routing written down, so
  // whatever it adds is told apart from the lines that were there.
  const base = keptForEdit(diagram, internal);
  const made = mutator(base);
  if (made === base || made === diagram) return null;
  // Shown before it was made: what the preview worked out is what it gives.
  const known = worked.get(made);
  if (known?.from === diagram) return known.to;
  // A document that was open before comes back as it was.
  const mutated = seen.has(made) ? made : settleAuto(base, made);
  if (made !== mutated && arranged.has(made)) arranged.add(mutated);
  // Whatever the mutator removed takes its placement with it, even when it
  // came from a host that edits the document directly.
  const next = seen.has(mutated)
    ? { diagram: mutated, internal: compile(mutated) }
    : settleLabels(
        { diagram, internal },
        settleWires(
          diagram,
          internal,
          settleUnsure(base, pruneStaleLayout(settleLabelParams(base, asShown(internal, mutated))), (kind, param) =>
            internal.library.get(kind)?.params?.some((p) => p.name === param),
          ),
        ),
        arranged.has(mutated),
      );
  opened(next.diagram);
  worked.set(made, { from: diagram, to: next });
  return next;
}

/** `d` with a sheet and everything drawn on it moved. */
export function withSheetMoved(d: DiagramFile, internal: InternalModel, id: string, [dx, dy]: [number, number]): DiagramFile {
  const sheet = d.sheets?.find((sh) => sh.id === id);
  if (!sheet) return d;
  const { elements, annotations } = sheetContentIds(d, internal, sheet);
  const deltas = new Map<ElementId, [number, number]>(elements.map((e) => [e, [dx, dy]]));
  const annDeltas = new Map<AnnotationId, [number, number]>(annotations.map((a) => [a, [dx, dy]]));
  const moved = applyMoves(d, internal, deltas, annDeltas);
  return {
    ...moved,
    sheets: (moved.sheets ?? []).map((sh) =>
      sh.id === id ? { ...sh, at: [sh.at[0] + dx, sh.at[1] + dy] as [number, number] } : sh,
    ),
  };
}

/** What a copy of the selection takes: with an enclosure, what is in it, as
 *  when it is moved. */
const toCopy = (s: Pick<EditorState, 'diagram' | 'internal' | 'selection' | 'selectedAnnotations'>) =>
  ENCLOSURE_CARRIES
    ? withCarried(s.diagram, s.internal, s.selection, s.selectedAnnotations)
    : { elements: s.selection, annotations: s.selectedAnnotations };

/** The selection as a clipboard; null when nothing that can be copied is
 *  selected. */
function snapshot(
  diagram: DiagramFile,
  internal: InternalModel,
  selection: readonly ElementId[],
  selectedAnnotations: readonly AnnotationId[],
): ClipboardData | null {
  const sel = new Set(selection);
  const notes = new Set(selectedAnnotations);
  const placements: Record<ElementId, Placement> = {};
  const busLayouts: Record<BusId, BusLayout> = {};
  for (const id of selection) {
    const bus = internal.buses.get(id);
    const explicit = diagram.layout?.[id];
    const resolved = internal.layout.get(id);
    if (bus) busLayouts[id] = compactBusLayout(bus.geometry);
    else if (explicit) placements[id] = structuredClone(explicit);
    else if (resolved) placements[id] = compactPlacement(resolved);
  }
  // With its wires' routing written down, and what is in the document but not
  // on the drawing marked so: a copy looks like the original.
  const drawn = keepWireRoutes(diagram, internal);
  const used = new Set(diagram.elements.filter((e) => sel.has(e.id)).map((e) => e.kind));
  const kinds = (diagram.customKinds ?? []).filter((k) => used.has(k.id));
  const feeders = Object.fromEntries(
    diagram.elements.flatMap((e) => {
      const up = sel.has(e.id) && e.fedFrom ? internal.elements.get(e.fedFrom)?.element : undefined;
      return up ? [[up.id, { kind: up.kind, ...(up.name !== undefined ? { name: up.name } : {}) }]] : [];
    }),
  );
  const clip: ClipboardData = {
    elements: drawn.elements.filter((e) => sel.has(e.id)).map(userCopy),
    buses: (drawn.buses ?? []).filter((b) => sel.has(b.id)).map(userCopy),
    junctions: (diagram.junctions ?? [])
      .filter((j) => sel.has(j.id))
      .map((j) => {
        const cloned = userCopy(j);
        const world = internal.junctions.get(j.id)?.world;
        if (!cloned.layout && world) cloned.layout = { at: [world[0], world[1]] };
        return cloned;
      }),
    placements,
    busLayouts,
    wires: sel.size
      ? (drawn.wires ?? []).filter((w) => w.ends.every((e) => sel.has(endOwner(e)))).map(userCopy)
      : [],
    annotations: (diagram.annotations ?? []).filter((a) => notes.has(a.id)).map(userCopy),
    ...(kinds.length ? { kinds: structuredClone(kinds) } : {}),
    ...(Object.keys(feeders).length ? { feeders } : {}),
  };
  return clip.elements.length + clip.buses.length + clip.junctions.length + clip.annotations.length ? clip : null;
}

/** Where something stands, whatever it is. */
function placeOf(d: DiagramFile, m: InternalModel, id: string): readonly [number, number] | undefined {
  return (
    m.layout.get(id)?.at ??
    m.buses.get(id)?.geometry.at ??
    m.junctions.get(id)?.world ??
    d.annotations?.find((a) => a.id === id)?.at
  );
}

/** Presses of the arrow keys closer together than this are one undo step. */
const NUDGE_RUN_MS = 1000;

/**
 * The arrow presses that are still one step. They are not added up edit by
 * edit: each one moves the selection from where the run began, as a drag would,
 * so that what it passes on the way leaves no trace.
 */
interface NudgeRun {
  base: DiagramFile;
  baseModel: InternalModel;
  by: [number, number];
  /** What the last press left behind; anything else done since ends the run. */
  after: DiagramFile;
  of: string;
  at: number;
  /** It has a step on the undo stack (not when it is back where it began). */
  entered: boolean;
}

/** The selection without what undo or redo took away: a toolbar and a panel
 *  for devices that are gone would act on nothing. */
function stillSelected(
  s: EditorState,
  d: DiagramFile,
  m: InternalModel,
): Pick<EditorState, 'selection' | 'selectedAnnotations' | 'selectedWire' | 'selectedNode'> {
  const notes = new Set((d.annotations ?? []).map((a) => a.id));
  const there = (id: string) => m.elements.has(id) || m.buses.has(id) || m.junctions.has(id);
  const kept = <T,>(list: T[], has: (id: T) => boolean) => (list.every(has) ? list : list.filter(has));
  return {
    selection: kept(s.selection, there),
    selectedAnnotations: kept(s.selectedAnnotations, (id) => notes.has(id)),
    selectedWire: s.selectedWire && d.wires?.some((w) => w.id === s.selectedWire) ? s.selectedWire : null,
    selectedNode: s.selectedNode && m.nodes.has(s.selectedNode) ? s.selectedNode : null,
  };
}

const createEditorState: StateCreator<EditorState> = (set, get) => {
  let nudging: NudgeRun | null = null;
  /** The last duplicate: originals and copies, how far apart they were put, and
   *  whether that was a move of the user's done again. */
  let lastCopy: { of: ReadonlyMap<string, string>; by: [number, number]; again: boolean } | null = null;

  /** Put a copy down as one step and select it. `taps`: wires it shares with
   *  its original, to buses. */
  const put = (clip: ClipboardData, by: [number, number], taps: readonly Wire[] = []): ReadonlyMap<string, string> => {
    const { internal } = get();
    let made: Copied | null = null;
    get().dispatch((d) => {
      // A new feeder changes what auto-layout sees: what is drawn stays.
      let base = taps.length ? keepPlaces(d, internal) : d;
      const at = (end: WireEnd) => internal.terminals.get(end as TerminalRef)?.world ?? internal.junctions.get(end)?.world;
      const onBus = (list: readonly Wire[], bus: BusId) =>
        list.filter((w) => w.ends.includes(bus)).flatMap((w) => {
          const p = at(w.ends[w.ends[0] === bus ? 1 : 0]);
          return p ? [p] : [];
        });
      for (const bus of new Set(taps.flatMap((w) => w.ends.filter((e) => internal.buses.has(e))))) {
        const now = onBus(taps, bus).map(([x, y]): [number, number] => [x + by[0], y + by[1]]);
        base = busReaching(base, internal, bus, now, onBus(d.wires ?? [], bus));
      }
      made = withCopies(base, clip, by, taps);
      // A dot set down on a wire joins it, as by the junction tool.
      return [...made.ids.values()].reduce((now, id) => {
        const at = now.junctions?.find((j) => j.id === id)?.layout?.at;
        if (!at || now.wires?.some((w) => w.ends.includes(id))) return now;
        const spec = wireAt(d, internal, at);
        return spec && mayGoOn(internal, now, id, spec) ? withJunctionOnWire(now, internal, id, spec) : now;
      }, made.diagram);
    });
    const { ids, annotations } = made as unknown as Copied;
    // A dot that landed on another one is that one now.
    const { internal: after } = get();
    set({
      selection: [...ids.values()].filter((id) => after.elements.has(id) || after.buses.has(id) || after.junctions.has(id)),
      selectedAnnotations: annotations,
      selectedWire: null,
      selectedNode: null,
      selectedSheet: null,
    });
    return new Map([...ids, ...clip.annotations.map((a, i): [string, string] => [a.id, annotations[i]])]);
  };

  return {
  diagram: EMPTY_DIAGRAM,
  internal: compile(EMPTY_DIAGRAM),
  fileSession: null,

  activeTool: defaultTool(),
  placeKind: null,
  lastPlaceKind: null,
  wireFromTerminal: null,
  wireDragFrom: null,
  placeFromTerminal: null,
  placeTemplate: null,
  busbarDrawStart: null,
  cursorSvg: null,
  selection: [],
  selectedSheet: null,
  selectedWire: null,
  selectedNode: null,
  selectedAnnotations: [],
  editingAnnotation: null,
  editingCell: null,
  annotationDraft: null,
  annotationPreview: null,
  editingElement: null,
  readOnly: false,
  gestureBase: null,

  past: [],
  future: [],

  clipboard: null,
  clipboardPasteIndex: 0,

  setDiagram: (input, opts) => {
    // The old annotation frame becomes sheet 1 the first time it is opened.
    let diagram = normalizeLoaded(input);
    if (opts?.template) {
      // A copy: the mark must not stick to an object the host uses again.
      diagram = { ...diagram };
      templatesAsTheyCame.add(diagram);
    }
    opened(diagram);
    loadedDocs.add(diagram);
    set({
      diagram,
      internal: compile(diagram),
      // Another drawing: saving must not write it into the file that was open.
      fileSession: null,
      selectedSheet: null,
      past: [],
      future: [],
      selection: [],
      selectedWire: null,
      selectedNode: null,
      selectedAnnotations: [],
      editingAnnotation: null,
      editingCell: null,
      annotationDraft: null,
      annotationPreview: null,
      gestureBase: null,
      editingElement: null,
      wireFromTerminal: null,
      wireDragFrom: null,
      placeFromTerminal: null,
    });
  },

  setFileSession: (fileSession) => set({ fileSession }),

  setReadOnly: (readOnly) => set({ readOnly }),

  loadDiagramFromFile: (input, fileSession) => {
    const diagram = opened(normalizeLoaded(input));
    loadedDocs.add(diagram);
    set({
      diagram,
      internal: compile(diagram),
      selectedSheet: null,
      fileSession,
      past: [],
      future: [],
      selection: [],
      selectedWire: null,
      selectedNode: null,
      selectedAnnotations: [],
      editingAnnotation: null,
      editingCell: null,
      annotationDraft: null,
      annotationPreview: null,
      gestureBase: null,
      editingElement: null,
      wireFromTerminal: null,
      wireDragFrom: null,
      placeFromTerminal: null,
    });
  },

  dispatch: (mutator) => {
    const { diagram, internal, past, gestureBase } = get();
    const made = edited(diagram, internal, mutator);
    if (!made) return;
    const { diagram: next, internal: model } = made;
    // A preview gesture still open (a size-grip drag) is closed here: what it
    // previewed so far becomes its own undo entry, and the drag — if it is
    // still going — starts a fresh base from this commit. Keeping the old
    // base would make it outlive every edit that lands meanwhile (a host's
    // AI batches, another tool), so the gesture's eventual commit put that
    // old document on the stack and ONE undo erased all of them — or a
    // cancel reverted to it outright.
    const closed = gestureBase && gestureBase !== diagram ? [gestureBase] : [];
    const stack = [...past, ...closed];
    const trimmed = stack.length >= HISTORY_LIMIT ? stack.slice(stack.length - HISTORY_LIMIT + 1) : stack;
    set({
      diagram: next,
      internal: model,
      past: [...trimmed, diagram],
      future: [],
      gestureBase: null,
      // A committed document change invalidates any in-flight geometry
      // preview: the ephemeral `annotationPreview` shadows the model
      // annotation of the same id in the renderer, so leaving a stale one set
      // would hide this very change until the next preview rebuild (e.g. a
      // resize). Clearing here keeps the canvas honest after every edit —
      // including property-panel edits like table row/column count.
      annotationPreview: null,
    });
  },

  undo: () => {
    const { past, future, diagram } = get();
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    const internal = compile(prev);
    set({
      diagram: prev,
      internal,
      ...stillSelected(get(), prev, internal),
      past: past.slice(0, -1),
      future: [...future, diagram],
      // Undo mid-drag abandons the preview: its base must not survive to
      // become a later gesture's undo entry.
      gestureBase: null,
      wireFromTerminal: null,
      wireDragFrom: null,
      placeFromTerminal: null,
      annotationPreview: null,
    });
  },

  redo: () => {
    const { past, future, diagram } = get();
    if (future.length === 0) return;
    const next = future[future.length - 1];
    const internal = compile(next);
    set({
      diagram: next,
      internal,
      ...stillSelected(get(), next, internal),
      past: [...past, diagram],
      future: future.slice(0, -1),
      gestureBase: null,
      wireFromTerminal: null,
      wireDragFrom: null,
      placeFromTerminal: null,
      annotationPreview: null,
    });
  },

  setActiveTool: (tool, opts) => {
    const cur = get();
    let placeKind: string | null;
    if (opts?.placeKind !== undefined) placeKind = opts.placeKind;
    else if (tool === 'place') placeKind = cur.placeKind ?? cur.lastPlaceKind;
    else placeKind = null;
    set({
      activeTool: tool,
      placeKind,
      lastPlaceKind: placeKind ?? cur.lastPlaceKind,
      wireFromTerminal: tool === 'wire' ? cur.wireFromTerminal : null,
      wireDragFrom: tool === 'wire' ? cur.wireDragFrom : null,
      placeFromTerminal: tool === 'place' ? cur.placeFromTerminal : null,
      // "Add contact" is over as soon as a tool is chosen; `armContact` sets it
      // after this.
      placeTemplate: null,
      annotationDraft: null,
    });
  },
  setPlaceKind: (kind) =>
    set((s) => ({
      placeKind: kind,
      lastPlaceKind: kind ?? s.lastPlaceKind,
      placeTemplate: s.placeTemplate?.kind === kind ? s.placeTemplate : null,
    })),
  armContact: (sourceId, kind, pins) => {
    const el = get().diagram.elements.find((e) => e.id === sourceId);
    const tag = el?.name?.split(/\r\n|\r|\n/)[0].trim();
    if (!tag) return;
    get().setActiveTool('place', { placeKind: kind });
    set({ placeTemplate: { kind, tag, ...(pins ? { pins } : {}) } });
  },
  stampPlaced: (id) => {
    const { diagram, placeTemplate: tpl, internal } = get();
    const el = diagram.elements.find((e) => e.id === id);
    if (!tpl || !el || el.kind !== tpl.kind) return;
    const pins = tpl.pins ?? nextContactPins(diagram, tpl.tag, el.kind, id, internal.library);
    const stamped: Element = { ...el, name: tpl.tag };
    const pinLabels = pins ? pinLabelsWith(el, pins, internal.library) : el.pinLabels;
    if (pinLabels) stamped.pinLabels = pinLabels;
    else delete stamped.pinLabels;
    const next = opened({ ...diagram, elements: diagram.elements.map((e) => (e.id === id ? stamped : e)) });
    set({ diagram: next, internal: compile(next) });
    // There is one contact with these numbers.
    if (tpl.pins || TRIP_CONTACT_KINDS.has(tpl.kind)) get().setActiveTool(defaultTool());
    emitGesture('add_contact');
  },
  setWireFromTerminal: (ref) => set({ wireFromTerminal: ref }),
  setWireDragFrom: (from) => set({ wireDragFrom: from }),
  setPlaceFromTerminal: (ref) => set({ placeFromTerminal: ref }),
  setBusbarDrawStart: (pt) => set({ busbarDrawStart: pt }),
  setCursorSvg: (pt) => set({ cursorSvg: pt }),

  setSelection: (ids, annIds) =>
    set({
      selectedSheet: null,
      selection: dedupe(ids),
      selectedWire: null,
      selectedNode: null,
      selectedAnnotations: annIds
        ? dedupe(annIds)
        : ids.length
          ? []
          : get().selectedAnnotations,
    }),
  toggleInSelection: (id) => {
    const sel = get().selection;
    set({
      selection: sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id],
      selectedWire: null,
      selectedNode: null,
      selectedSheet: null,
      // Shift-click *extends* — it must not silently drop annotations the
      // user picked up with the marquee.
    });
  },
  clearSelection: () =>
    set({
      selectedSheet: null,
      selection: [],
      selectedWire: null,
      selectedNode: null,
      selectedAnnotations: [],
      editingAnnotation: null,
      editingCell: null,
      editingElement: null,
    }),
  setSelectedWire: (id) =>
    set({
      selectedSheet: null,
      selectedWire: id,
      selection: id ? [] : get().selection,
      selectedNode: null,
      selectedAnnotations: id ? [] : get().selectedAnnotations,
    }),
  setSelectedNode: (nodeId) =>
    set({
      selectedSheet: null,
      selectedNode: nodeId,
      selection: nodeId ? [] : get().selection,
      selectedWire: null,
      selectedAnnotations: nodeId ? [] : get().selectedAnnotations,
    }),
  setSelectedAnnotation: (id) =>
    set({
      selectedSheet: null,
      selectedAnnotations: id ? [id] : [],
      selection: id ? [] : get().selection,
      selectedWire: id ? null : get().selectedWire,
      selectedNode: id ? null : get().selectedNode,
      editingAnnotation: id ? get().editingAnnotation : null,
      editingCell: id ? get().editingCell : null,
    }),
  toggleAnnotationInSelection: (id) => {
    const sel = get().selectedAnnotations;
    set({
      selectedSheet: null,
      selectedAnnotations: sel.includes(id)
        ? sel.filter((x) => x !== id)
        : [...sel, id],
      selectedWire: null,
      selectedNode: null,
      editingAnnotation: null,
      editingCell: null,
    });
  },
  setEditingAnnotation: (id) =>
    set({
      editingAnnotation: id,
      ...(id
        ? {
            selectedAnnotations: [id],
            selection: [],
            selectedWire: null,
            selectedNode: null,
            selectedSheet: null,
            editingElement: null,
          }
        : {}),
      // Cell targeting is per-edit-session; the caller re-sets it when
      // entering a table cell right after this.
      editingCell: null,
    }),
  setEditingCell: (editingCell) => set({ editingCell }),
  setAnnotationDraft: (annotationDraft) => set({ annotationDraft }),
  setAnnotationPreview: (annotationPreview) => set({ annotationPreview }),
  setEditingElement: (id) =>
    set({
      editingElement: id,
      selection: id ? [id] : get().selection,
      editingAnnotation: id ? null : get().editingAnnotation,
      selectedAnnotations: id ? [] : get().selectedAnnotations,
      selectedWire: id ? null : get().selectedWire,
      selectedNode: id ? null : get().selectedNode,
    }),

  copySelection: () => {
    const { diagram, internal } = get();
    const { elements, annotations } = toCopy(get());
    const clipboard = snapshot(diagram, internal, elements, annotations);
    if (clipboard) set({ clipboard, clipboardPasteIndex: 0 });
  },

  cutSelection: () => {
    const { selection, selectedAnnotations } = get();
    if (selection.length === 0 && selectedAnnotations.length === 0) return false;
    get().copySelection();
    // All that went on the clipboard goes: left behind, the devices of an
    // enclosure would be there twice after a paste.
    const { elements, annotations } = toCopy(get());
    get().setSelection(elements, annotations);
    return get().deleteSelection();
  },

  pasteClipboard: (opts) => {
    const { clipboard, clipboardPasteIndex, diagram, internal } = get();
    if (!clipboard) return;
    if (clipboard.elements.length + clipboard.buses.length + clipboard.junctions.length + clipboard.annotations.length === 0) return;
    const step = clipboardPasteIndex + 1;
    const by: [number, number] = opts?.at
      ? pasteOffset(clipboard, diagram, internal, opts.at, opts.grid ?? 10, opts.pointed)
      : beside(clipboard, diagram, internal, [PASTE_OFFSET * step, PASTE_OFFSET * step]);
    put(clipboard, by);
    set({ clipboardPasteIndex: step });
  },

  duplicateSelection: () => {
    const { diagram, internal } = get();
    const { elements: selection, annotations: selectedAnnotations } = toCopy(get());
    const clip = snapshot(diagram, internal, selection, selectedAnnotations);
    if (!clip) return;
    // The copy the last duplicate made, still selected. If it was moved since,
    // do that move again, and again after that.
    let again: [number, number] | null = null;
    if (lastCopy && [...selection, ...selectedAnnotations].sort().join() === [...lastCopy.of.values()].sort().join()) {
      const [from, to] = [...lastCopy.of][0];
      const [p, q] = [placeOf(diagram, internal, from), placeOf(diagram, internal, to)];
      const by: [number, number] = p && q ? [q[0] - p[0], q[1] - p[1]] : lastCopy.by;
      const moved = by[0] !== lastCopy.by[0] || by[1] !== lastCopy.by[1];
      if ((moved || lastCopy.again) && (by[0] || by[1])) again = by;
    }
    // Feeders of a board: the copy is one too.
    const mine = new Set(selection);
    const taps = (keepWireRoutes(diagram, internal).wires ?? []).filter((w) => {
      const [a, b] = w.ends.map(endOwner);
      return (mine.has(a) && !mine.has(b) && internal.buses.has(b)) || (mine.has(b) && !mine.has(a) && internal.buses.has(a));
    });
    const by = again ?? duplicateOffset(clip, diagram, internal, selection);
    lastCopy = { of: put(clip, by, taps), by, again: !!again };
  },

  // Circuit diagrams have no auto-layout: dropping positions would only pile
  // the drawing onto the placement grid.
  autoArrangeAll: () => {
    const { internal } = get();
    get().dispatch((d) => (isCircuitDiagram(d) || d.elements.length === 0 ? d : allArranged(d, internal)));
  },

  autoArrangeSelection: () => {
    const { selection, internal } = get();
    if (selection.length === 0) return;
    get().dispatch((d) => (isCircuitDiagram(d) ? d : autoArranged(d, internal, new Set(selection))));
  },

  fillUnplacedAll: () => {
    const internal = get().internal;
    get().dispatch((d) => {
      const explicit = d.layout ?? {};
      const additions: Record<ElementId, Placement> = {};
      for (const el of d.elements) {
        if (explicit[el.id]) continue;
        const resolved = internal.layout.get(el.id);
        if (resolved) additions[el.id] = compactPlacement(resolved);
      }
      const busesNeedLayout: { idx: number; bus: Bus }[] = [];
      (d.buses ?? []).forEach((b, idx) => {
        if (b.layout) return;
        if (internal.buses.has(b.id)) busesNeedLayout.push({ idx, bus: b });
      });
      if (
        Object.keys(additions).length === 0 &&
        busesNeedLayout.length === 0
      ) {
        return d;
      }
      let buses = d.buses;
      if (busesNeedLayout.length > 0 && buses) {
        buses = buses.map((b) => {
          const rb = internal.buses.get(b.id);
          if (!b.layout && rb) {
            return { ...b, layout: compactBusLayout(rb.geometry) };
          }
          return b;
        });
      }
      return {
        ...d,
        layout: { ...explicit, ...additions },
        buses,
      };
    });
  },

  fillUnplacedSelection: () => {
    const { selection, internal } = get();
    if (selection.length === 0) return;
    get().dispatch((d) => {
      const explicit = d.layout ?? {};
      const additions: Record<ElementId, Placement> = {};
      const busesPatch = new Map<BusId, BusLayout>();
      for (const id of selection) {
        if (internal.buses.has(id)) {
          const rb = internal.buses.get(id)!;
          if (!d.buses?.find((b) => b.id === id && b.layout)) {
            busesPatch.set(id, compactBusLayout(rb.geometry));
          }
        } else {
          if (explicit[id]) continue;
          const resolved = internal.layout.get(id);
          if (resolved) additions[id] = compactPlacement(resolved);
        }
      }
      if (Object.keys(additions).length === 0 && busesPatch.size === 0) {
        return d;
      }
      let buses = d.buses;
      if (busesPatch.size > 0 && buses) {
        buses = buses.map((b) =>
          busesPatch.has(b.id) ? { ...b, layout: busesPatch.get(b.id)! } : b,
        );
      }
      return {
        ...d,
        layout: { ...explicit, ...additions },
        buses,
      };
    });
  },

  moveElements: (deltas, annotationDeltas, opts) => {
    if (deltas.size === 0 && !annotationDeltas?.size) return [];
    const internal = get().internal;
    let joined: [number, number][] = [];
    get().dispatch((d) => {
      if (!opts?.connect) return applyMoves(d, internal, deltas, annotationDeltas);
      const r = applyDrop(d, internal, deltas, annotationDeltas);
      joined = r.points;
      return r.diagram;
    });
    return joined;
  },

  nudgeSelection: (dx, dy) => {
    const s = get();
    const { selection, selectedAnnotations, selectedSheet } = s;
    if (selection.length + selectedAnnotations.length === 0 && !selectedSheet) return [];
    if (s.gestureBase) s.endGesture(true);
    const { diagram, internal, past } = get();
    const of = JSON.stringify([selection, selectedAnnotations, selectedSheet]);
    const now = Date.now();
    const run = nudging && nudging.after === diagram && nudging.of === of && now - nudging.at <= NUDGE_RUN_MS ? nudging : null;
    const base = run?.base ?? diagram;
    const baseModel = run?.baseModel ?? internal;
    const by: [number, number] = [(run?.by[0] ?? 0) + dx, (run?.by[1] ?? 0) + dy];
    const steps = run?.entered ? past.slice(0, -1) : past.length >= HISTORY_LIMIT ? past.slice(1) : past;
    let joined: [number, number][] = [];
    const made =
      by[0] || by[1]
        ? edited(base, baseModel, (d) => {
            if (selectedSheet) return withSheetMoved(d, baseModel, selectedSheet, by);
            const all = ENCLOSURE_CARRIES
              ? withCarried(d, baseModel, selection, selectedAnnotations)
              : { elements: selection, annotations: selectedAnnotations };
            const deltas = new Map(all.elements.map((id) => [id, by]));
            const moved = applyMoves(d, baseModel, deltas, new Map(all.annotations.map((id) => [id, by])));
            // Pins that meet connect, as when they are dragged there. No pull
            // onto a pin: a press goes one step and no further.
            const met = connectTouchingPins(baseModel, moved, all.elements);
            joined = met.points;
            return met.diagram;
          })
        : null;
    // Back where it began: as if nothing had been pressed. The run goes on.
    const next = made ?? { diagram: base, internal: baseModel };
    if (!made && !run) return [];
    nudging = { base, baseModel, by, after: next.diagram, of, at: now, entered: !!made };
    set({
      ...next,
      past: made ? [...steps, base] : steps,
      future: [],
      annotationPreview: null,
    });
    return joined;
  },

  arrangeSelection: (op, grid = 10) => {
    const { diagram, internal, selection, selectedAnnotations } = get();
    const { deltas, annotations } = arrange(diagram, internal, selection, selectedAnnotations, op, grid);
    get().moveElements(deltas, annotations);
  },

  deleteSelection: (opts) => {
    const { selection, selectedAnnotations } = get();
    if (selection.length === 0 && selectedAnnotations.length === 0) return false;
    const { internal, diagram } = get();
    const said: { leftOpen?: boolean } = {};
    get().dispatch((d) => withoutObjects(d, internal, new Set(selection), new Set(selectedAnnotations), opts?.closeWires, said));
    if (get().diagram === diagram) return false;
    set({
      selection: [],
      selectedAnnotations: [],
      editingAnnotation: null,
      editingCell: null,
    });
    return !!said.leftOpen;
  },

  deleteSelectedWire: () => {
    const { selectedWire, internal } = get();
    if (!selectedWire) return;

    // Collect non-bus elements touching this wire so we can freeze their
    // current auto-layout positions into `diagram.layout`. Otherwise the
    // next compile re-runs auto-layout without the wire's anchor and the
    // element "flies" to a different spot.
    const wireObj = (get().diagram.wires ?? []).find((w) => w.id === selectedWire);
    const affectedElementIds = new Set<ElementId>();
    if (wireObj) {
      for (const end of wireObj.ends) {
        const dot = end.indexOf('.');
        if (dot > 0) affectedElementIds.add(end.slice(0, dot));
      }
    }

    get().dispatch((d) => {
      const oldWires = d.wires ?? [];
      const wires = oldWires.filter((w) => w.id !== selectedWire);
      if (wires.length === oldWires.length) return d;

      const layout = { ...(d.layout ?? {}) };
      for (const id of affectedElementIds) {
        if (layout[id]) continue;
        const resolved = internal.layout.get(id);
        if (!resolved) continue;
        layout[id] = compactPlacement(resolved);
      }

      const junctions = pruneOrphanedJunctions(oldWires, wires, d.junctions ?? []);

      return {
        ...d,
        wires: wires.length ? wires : undefined,
        junctions: junctions.length ? junctions : undefined,
        layout: Object.keys(layout).length ? layout : undefined,
      };
    });
    set({ selectedWire: null });
  },

  deleteSelectedNode: () => {
    const { selectedNode, internal } = get();
    if (!selectedNode) return;
    const node = internal.nodes.get(selectedNode);
    if (!node) return;
    const affectedElementIds = new Set<ElementId>();
    for (const end of node.terminals) {
      const dot = end.indexOf('.');
      if (dot > 0) affectedElementIds.add(end.slice(0, dot));
    }

    get().dispatch((d) => {
      const layout = { ...(d.layout ?? {}) };
      for (const id of affectedElementIds) {
        if (layout[id]) continue;
        const resolved = internal.layout.get(id);
        if (!resolved) continue;
        layout[id] = compactPlacement(resolved);
      }

      const oldWires = d.wires ?? [];
      const gone = new Set(wiresOfNode(d, internal, selectedNode));
      const wires = oldWires.filter((w) => !gone.has(w));
      const junctions = pruneOrphanedJunctions(oldWires, wires, d.junctions ?? []);
      return {
        ...d,
        wires: wires.length ? wires : undefined,
        junctions: junctions.length ? junctions : undefined,
        layout: Object.keys(layout).length ? layout : undefined,
      };
    });
    set({ selectedNode: null });
  },

  rotateSelection: (deltaDegrees) => {
    const { selection, internal } = get();
    if (selection.length === 0) return;
    get().dispatch((d) => {
      const layout = { ...(d.layout ?? {}) };
      const busPatches = new Map<BusId, 0 | 90 | 180 | 270>();
      for (const id of selection) {
        if (internal.junctions.has(id)) continue; // points don't rotate
        if (internal.buses.has(id)) {
          const rb = internal.buses.get(id)!;
          const cur =
            d.buses?.find((b) => b.id === id)?.layout?.rot ?? rb.geometry.rot;
          const next = (((cur ?? 0) + deltaDegrees) % 360 + 360) % 360;
          busPatches.set(id, next as 0 | 90 | 180 | 270);
          continue;
        }
        const cur = layout[id] ?? { at: internal.layout.get(id)?.at ?? [0, 0] };
        const next = (((cur.rot ?? 0) + deltaDegrees) % 360 + 360) % 360;
        layout[id] = { ...cur, rot: next as 0 | 90 | 180 | 270 };
      }
      let buses = d.buses;
      if (busPatches.size > 0) {
        buses = (d.buses ?? []).map((b) => {
          if (!busPatches.has(b.id)) return b;
          const cur =
            b.layout ?? compactBusLayout(internal.buses.get(b.id)!.geometry);
          return { ...b, layout: { ...cur, rot: busPatches.get(b.id)! } };
        });
      }
      return { ...d, layout, buses };
    });
  },

  mirrorSelection: () => {
    const { selection, internal } = get();
    if (selection.length === 0) return;
    get().dispatch((d) => {
      const layout = { ...(d.layout ?? {}) };
      for (const id of selection) {
        if (internal.buses.has(id)) continue; // buses don't mirror
        if (internal.junctions.has(id)) continue; // points don't mirror
        const cur = layout[id] ?? { at: internal.layout.get(id)?.at ?? [0, 0] };
        layout[id] = { ...cur, mirror: !(cur.mirror ?? false) };
      }
      return { ...d, layout };
    });
  },

  setSelectionColor: (color) => {
    const { selection, selectedAnnotations, selectedWire } = get();
    if (
      selection.length === 0 &&
      selectedAnnotations.length === 0 &&
      selectedWire == null
    )
      return;
    const ids = new Set(selection);
    const annIds = new Set(selectedAnnotations);
    // `default` is the ABSENCE of a colour, not a stored value — see the
    // interface note. Everything below goes through this one helper so the
    // rule cannot drift between object kinds.
    const paint = <T extends { color?: DiagramColor }>(o: T): T => {
      if (color === 'default') {
        if (o.color === undefined) return o;
        const { color: _drop, ...rest } = o;
        return rest as T;
      }
      return o.color === color ? o : { ...o, color };
    };
    // Build first and bail if nothing moved. Without this, recolouring a
    // junction-only selection (junctions have no colour) or re-picking the
    // colour something already is would push an undo entry that changes
    // nothing — and the user would press Ctrl+Z and watch nothing happen.
    const d = get().diagram;
    const elements = ids.size
      ? d.elements.map((e) => (ids.has(e.id) ? paint(e) : e))
      : d.elements;
    const buses = ids.size
      ? d.buses?.map((b) => (ids.has(b.id) ? paint(b) : b))
      : d.buses;
    // The wire channel is mutually exclusive with the element selection, but
    // handling both here keeps one action for "recolour what I have picked".
    const wires = selectedWire
      ? d.wires?.map((w) => (w.id === selectedWire ? paint(w) : w))
      : d.wires;
    const annotations = annIds.size
      ? d.annotations?.map((a) => (annIds.has(a.id) ? paint(a) : a))
      : d.annotations;
    const same = <T,>(a: readonly T[] | undefined, b: readonly T[] | undefined) =>
      a === b || (a?.length === b?.length && (a ?? []).every((x, i) => x === b?.[i]));
    if (
      same(elements, d.elements) &&
      same(buses, d.buses) &&
      same(wires, d.wires) &&
      same(annotations, d.annotations)
    )
      return;
    get().dispatch((cur) => ({ ...cur, elements, buses, wires, annotations }));
  },

  resetSelectionLabelOffset: () => {
    const ids = new Set(get().selection);
    if (ids.size === 0) return;
    const d = get().diagram;
    if (![...d.elements, ...(d.buses ?? [])].some((e) => ids.has(e.id) && e.labelOffset !== undefined)) {
      return;
    }
    const reset = <T extends Element | Bus>(e: T): T => {
      if (!ids.has(e.id) || e.labelOffset === undefined) return e;
      const { labelOffset: _drop, ...rest } = e;
      return rest as T;
    };
    get().dispatch((cur) => ({
      ...cur,
      elements: cur.elements.map(reset),
      ...(cur.buses ? { buses: cur.buses.map(reset) } : {}),
    }));
  },

  setLabelOffset: (id, labelOffset) => {
    const put = <T extends Element | Bus>(e: T): T => (e.id === id ? { ...e, labelOffset } : e);
    get().dispatch((d) => ({
      ...d,
      elements: d.elements.map(put),
      ...(d.buses ? { buses: d.buses.map(put) } : {}),
    }));
  },

  renameBus: (id, name) => {
    get().dispatch((d) => ({
      ...d,
      buses: (d.buses ?? []).map((b) =>
        b.id === id ? { ...b, name, ...(name ? showEditedBus(b, isCircuitDiagram(d)) : {}) } : b,
      ),
    }));
  },

  addElement: (kind, at, extra) => {
    if (kind === 'busbar') {
      return get().addBus(at, 320);
    }
    const diagram = get().diagram;
    // On a circuit diagram a new device is tagged the IEC 81346 way (-Q1,
    // -KM2, -S3…) unless the caller names it.
    const { id, ...given } = newPlacedElement(diagram, kind);
    if (extra?.name !== undefined) delete given.name;
    get().dispatch((d) => {
      const newElement: Element = { id, kind, ...given, ...(extra ?? {}) };
      return {
        ...d,
        elements: [...d.elements, newElement],
        layout: { ...(d.layout ?? {}), [id]: { at } },
      };
    });
    get().setSelection([id]);
    return id;
  },

  addBus: (at, span, rot) => {
    const { internal } = get();
    const id = newBusId(get().diagram);
    get().dispatch((d) => {
      const bus: Bus = {
        id,
        // A circuit diagram shows every rail's name as it is.
        ...(isCircuitDiagram(d) ? {} : { showName: true }),
        layout: rot !== undefined ? { at, span, rot } : { at, span },
      };
      // Drawn over pins it joins them, as a device moved onto it does.
      return connectTouchingPins(internal, { ...d, buses: [...(d.buses ?? []), bus] }, [id]).diagram;
    });
    get().setSelection([id]);
    return id;
  },

  addJunction: (at, onWire) => {
    const { diagram: d, internal } = get();
    const there = onWire ? undefined : connectionAt(internal, at);
    const spec = onWire ? { onWire, at } : (wireAt(d, internal, at) ?? (there ? { end: there } : { junctionAt: at }));
    const { diagram, id } = withJunction(d, internal, spec);
    if (diagram !== d) get().dispatch(() => diagram);
    get().setSelection([endOwner(id)]);
    return id;
  },

  putJunctionOnWire: (id, onWire, at) => {
    const { internal } = get();
    get().dispatch((d) => withJunctionOnWire(d, internal, id, { onWire, at }));
  },

  updateJunction: (id, patch) => {
    get().dispatch((d) => ({
      ...d,
      junctions: (d.junctions ?? []).map((j) =>
        j.id === id ? { ...j, ...patch } : j,
      ),
    }));
  },

  mergeJunctionInto: (id, target) => {
    if (id === target) return;
    get().dispatch((d) => withMergedJunction(d, id, target));
    const st = get();
    if (st.selection.includes(id)) st.setSelection(st.selection.filter((s) => s !== id));
  },

  setSelectedSheet: (id) =>
    set({
      selectedSheet: id,
      ...(id
        ? {
            selection: [],
            selectedWire: null,
            selectedNode: null,
            selectedAnnotations: [],
            editingAnnotation: null,
            editingCell: null,
            editingElement: null,
          }
        : {}),
    }),

  addSheet: (paper, orientation) => {
    const { diagram, internal } = get();
    const sheets = diagram.sheets ?? [];
    const id = nextSheetId(sheets);
    let sheet: Sheet;
    const last = sheets[sheets.length - 1];
    if (last) {
      // Next page: to the right of the last one, top-aligned, same scale.
      const r = sheetRect(last);
      const scale = clampSheetScale(last.scale);
      sheet = {
        id,
        paper,
        orientation,
        at: [Math.round(r.x + r.w + SHEET_GAP_MM * UNITS_PER_MM * scale), Math.round(r.y)],
        ...(scale !== 1 ? { scale } : {}),
      };
    } else {
      // First page: frame what is already drawn, enlarging the frame (never
      // the drawing) when the drawing is bigger than the paper.
      const box = drawingBox(diagram, internal);
      const scale = box ? fitScale(box.maxX - box.minX, box.maxY - box.minY, paper, orientation) : 1;
      const at = sheetAroundBox(box ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 }, paper, orientation, scale);
      sheet = { id, paper, orientation, at, ...(scale !== 1 ? { scale } : {}) };
    }
    get().dispatch((d) => withNewSheet(d, sheet));
    get().setSelectedSheet(id);
    return id;
  },

  updateSheet: (id, patch) => {
    const text = SHEET_TEXT.some((k) => k in patch);
    get().dispatch((old) => {
      const d = text ? withFittedTitleBlock(old) : old;
      return {
      ...d,
      sheets: (d.sheets ?? []).map((sh) => {
        if (sh.id !== id) return sh;
        const next: Sheet = { ...sh, ...patch, id };
        // Empty text clears the field rather than storing "".
        for (const k of SHEET_TEXT) {
          if (next[k] === '' || next[k] === undefined) delete next[k];
        }
        if (next.scale !== undefined) {
          const sc = clampSheetScale(next.scale);
          if (sc === 1) delete next.scale;
          else next.scale = sc;
        }
        return next;
      }),
      };
    });
  },

  removeSheet: (id, contents = 'keep') => {
    const { diagram, internal } = get();
    const sheet = diagram.sheets?.find((sh) => sh.id === id);
    if (!sheet) return;
    const on = contents === 'delete' ? sheetContentIds(diagram, internal, sheet) : null;
    get().dispatch((d) => {
      const sheets = (d.sheets ?? []).filter((sh) => sh.id !== id);
      const next = {
        ...(on ? withoutObjects(d, internal, new Set(on.elements), new Set(on.annotations)) : d),
        sheets,
      };
      if (sheets.length === 0) delete (next as { sheets?: Sheet[] }).sheets;
      return next;
    });
    if (get().selectedSheet === id) set({ selectedSheet: null });
  },

  reorderSheet: (id, dir) => {
    const sheets = get().diagram.sheets ?? [];
    const i = sheets.findIndex((sh) => sh.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sheets.length) return;
    get().dispatch((d) => {
      const list = [...(d.sheets ?? [])];
      [list[i], list[j]] = [list[j], list[i]];
      return { ...d, sheets: list };
    });
  },

  moveSheet: (id, dx, dy) => {
    if (dx === 0 && dy === 0) return;
    const { diagram, internal } = get();
    if (!diagram.sheets?.some((sh) => sh.id === id)) return;
    get().dispatch((d) => withSheetMoved(d, internal, id, [dx, dy]));
  },

  fitSheet: (id) => {
    const { diagram, internal } = get();
    const sheet = diagram.sheets?.find((sh) => sh.id === id);
    if (!sheet) return;
    const box = sheetContentBox(diagram, internal, sheet);
    if (!box) return;
    const scale = fitScale(box.maxX - box.minX, box.maxY - box.minY, sheet.paper, sheet.orientation);
    const at = sheetAroundBox(box, sheet.paper, sheet.orientation, scale);
    get().updateSheet(id, { scale, at });
  },

  fitDrawingToSheet: (id, opts) => {
    const { diagram, internal } = get();
    const sheets = diagram.sheets ?? [];
    const sheet = sheets.find((sh) => sh.id === id);
    if (!sheet) return null;
    const scope = sheets.length === 1 ? null : sheet;
    const paper = opts?.paper ?? sheet.paper;
    const current = diagram.meta?.labelFontSize ?? DEFAULT_LABEL_FONT;
    const planned = planSheetFit(diagram, internal, scope, {
      paper,
      orientation: opts?.orientation ?? sheet.orientation,
      prefer: sheet.orientation,
      labelFontSize: current,
      labels: opts?.labels,
    });
    if (!planned) return null;
    const { labelFontSize } = planned;
    // Larger labels may step aside for each other: the frame goes round them
    // where they will be.
    const grown =
      labelFontSize === undefined
        ? null
        : edited(diagram, internal, (d) => ({ ...d, meta: { ...d.meta, labelFontSize } }));
    const fit = {
      ...planned,
      ...(grown &&
        planSheetFit(grown.diagram, grown.internal, scope, {
          paper,
          orientation: planned.orientation,
          labelFontSize: labelFontSize!,
        })),
    };
    get().dispatch((d) => {
      const next: DiagramFile = {
        ...d,
        sheets: (d.sheets ?? []).map((sh) => {
          if (sh.id !== id) return sh;
          const out: Sheet = { ...sh, paper, orientation: fit.orientation, at: fit.at, scale: fit.scale };
          if (out.scale === 1) delete out.scale;
          return out;
        }),
      };
      if (labelFontSize !== undefined) next.meta = { ...d.meta, labelFontSize };
      return next;
    });
    return { ...fit, paper };
  },

  enlargeLabelsForPrint: (id) => {
    const sheet = get().diagram.sheets?.find((sh) => sh.id === id);
    if (!sheet) return;
    const size = Math.min(32, Math.max(5, labelFontForPrint(sheet.scale)));
    get().dispatch((d) => ({ ...d, meta: { ...d.meta, labelFontSize: size } }));
  },

  applyPrintPlan: (plan, wanted) => {
    const sheets = get().diagram.sheets ?? [];
    const old = sheets.find((sh) => sh.id === wanted) ?? (sheets.length === 1 ? sheets[0] : undefined);
    const id = old?.id ?? nextSheetId(sheets);
    get().dispatch((d) => {
      const next: Sheet = {
        ...(old ?? { id }),
        paper: plan.paper,
        orientation: plan.orientation,
        at: plan.at,
        scale: plan.scale,
      };
      if (next.scale === 1) delete next.scale;
      const meta: DiagramMeta = { ...d.meta, labelFontSize: plan.labelFontSize };
      if (plan.labelFontSize === DEFAULT_LABEL_FONT) delete meta.labelFontSize;
      if (!old) return withNewSheet({ ...d, meta }, next);
      return { ...d, sheets: (d.sheets ?? []).map((sh) => (sh.id === id ? next : sh)), meta };
    });
    get().setSelectedSheet(id);
    return id;
  },

  updateTitleBlock: (patch) => {
    get().dispatch((d) => {
      // `labels` / `hidden` in a patch replace the whole setting, not merge.
      const text = Object.keys(patch).some((k) => k !== 'labels' && k !== 'hidden');
      const tb: TitleBlockShared = normalizeTitleBlockFields({ ...d.meta?.titleBlock, ...patch, ...(text ? { fit: true } : {}) });
      for (const k of Object.keys(tb) as (keyof TitleBlockShared)[]) {
        if (!tb[k]) delete tb[k];
      }
      const meta: DiagramMeta = { ...d.meta, titleBlock: tb };
      if (Object.keys(tb).length === 0) delete meta.titleBlock;
      return { ...d, meta };
    });
  },

  setDiagramType: (type) => {
    get().dispatch((d) => {
      const meta: DiagramMeta = { ...d.meta };
      if (type === 'circuit') {
        meta.diagramType = 'circuit';
        // As a new circuit diagram starts (`newDrawing`).
        if (!hasContent(d)) meta.contactIndex = true;
      } else delete meta.diagramType;
      return { ...d, meta };
    });
  },

  numberWires: () => {
    let count = 0;
    get().dispatch((d) => {
      const { diagram, internal } = get();
      const r = numberWiresByPotential(d, d === diagram ? internal : compile(d));
      count = r.count;
      return r.diagram;
    });
    return count;
  },

  addWire: (a, b) => {
    if (a === b) return;
    const id = wireIdFromEnds(a, b);
    get().dispatch((d) => {
      const existing = d.wires ?? [];
      if (existing.some((w) => w.id === id)) return d;
      return {
        ...d,
        wires: [...existing, { id, ends: [a, b] }],
      };
    });
  },

  connectWire: (from, to, opts) => {
    let made: WireId | null = null;
    const { internal } = get();
    get().dispatch((d) => {
      const next = withNewWire(d, from, to, { ...opts, model: internal });
      made = next.wireId;
      return next.diagram;
    });
    // Like anything else a tool has drawn. A wire pulled from what is selected
    // leaves that selected, for the next one.
    if (made && get().activeTool === 'wire') get().setSelectedWire(made);
  },

  reconnectWire: (id, k, to) => {
    const { internal } = get();
    let wireId: WireId | null = null;
    get().dispatch((d) => {
      const moved = withWireEnd(d, internal, id, k, to);
      if (!moved) return d;
      wireId = moved.wireId;
      return moved.diagram;
    });
    if (wireId) get().setSelectedWire(wireId);
    return wireId !== null;
  },

  updateWirePath: (id, path) => {
    get().dispatch(wirePathMutator(id, path));
  },

  previewWirePath: (id, path) => {
    set(previewOf(get(), wirePathMutator(id, path)));
  },

  resetWirePath: (id) => {
    get().updateWirePath(id, null);
  },

  rerouteWires: (ids) => {
    get().dispatch((d) => withRerouted(d, ids));
  },

  updateWire: (id, patch) => {
    get().dispatch((d) => {
      const wires = d.wires ?? [];
      if (!wires.some((w) => w.id === id)) return d;
      return {
        ...d,
        wires: wires.map((w) => (w.id === id ? { ...w, ...patch } : w)),
      };
    });
  },

  setHealthDismissed: (issueId, dismissed) => {
    get().dispatch((d) => {
      const list = new Set(d.meta?.healthDismissed ?? []);
      if (dismissed === list.has(issueId)) return d;
      if (dismissed) list.add(issueId);
      else list.delete(issueId);
      const { healthDismissed: _old, ...rest } = d.meta ?? {};
      const meta = list.size ? { ...rest, healthDismissed: [...list].sort() } : rest;
      return { ...d, meta: Object.keys(meta).length ? meta : undefined };
    });
  },

  changeKind: (id, kind) => {
    const none = { loose: 0, removed: 0, dropped: [] };
    const { internal } = get();
    const def = internal.library.get(kind);
    const from = get().diagram.elements.find((e) => e.id === id)?.kind;
    if (!def || !from || from === kind) return none;
    if (!familyOf(kind)?.kinds.includes(from)) {
      let made: KindChange | null = null;
      get().dispatch((d) => {
        made = withKind(d, internal, id, kind);
        return made?.diagram ?? d;
      });
      const { loose, removed, dropped } = (made as KindChange | null) ?? none;
      return { loose, removed, dropped };
    }
    const keep = new Set((def.params ?? []).map((p) => p.name));
    const fam = familyOf(kind);
    const flip = !!fam?.mirrorOnSwap && fam.kinds.includes(from);
    get().dispatch((d) => {
      const elements = d.elements.map((e) => {
        if (e.id !== id) return e;
        const { state: _state, params, ...rest } = e;
        const kept = Object.entries(params ?? {}).filter(([k]) => keep.has(k));
        return kept.length > 0
          ? { ...rest, kind, params: Object.fromEntries(kept) }
          : { ...rest, kind };
      });
      const place = d.layout?.[id];
      if (!flip || !place) return { ...d, elements };
      // Mirror images: flipping `mirror` puts the new kind's terminal exactly
      // where the old one's was (mirror is applied before rotation).
      const { mirror, ...rest } = place;
      const next = mirror ? rest : { ...rest, mirror: true };
      return { ...d, elements, layout: { ...d.layout, [id]: next } };
    });
    return none;
  },

  updateElement: (id, patch) => {
    get().dispatch((d) => {
      let full = patch;
      // Typing an existing device's tag into a contact ("-KM1") numbers it
      // as that device's next free contact.
      if ('name' in patch && !('pinLabels' in patch) && isCircuitDiagram(d)) {
        const pins = pinLabelsOnRename(d, id, patch.name, get().internal.library);
        if (pins !== null) full = { ...patch, pinLabels: pins };
      }
      // The coil, its contacts and the main contacts are one device.
      const together = new Set('name' in patch ? renamedTogether(get().internal, id, patch.name, d.sheets) : [id]);
      return {
        ...d,
        elements: d.elements.map((e) => {
          if (e.id !== id) return together.has(e.id) ? { ...e, name: withTag(e.name, patch.name!) } : e;
          const next = { ...e, ...full };
          if ('pinLabels' in full && full.pinLabels === undefined) delete next.pinLabels;
          return next;
        }),
      };
    });
  },

  updatePlacement: (id, patch) => {
    get().dispatch(placementMutator(id, patch, () => get().internal));
  },

  updatePlacements: (ids, patch) => {
    get().dispatch((d) =>
      ids.reduce((doc, id) => placementMutator(id, patch, () => get().internal)(doc), d),
    );
  },

  previewPlacement: (id, patch) => {
    set(previewOf(get(), placementMutator(id, patch, () => get().internal)));
  },

  endGesture: (commit) => {
    const { diagram, gestureBase, past } = get();
    if (!gestureBase) return;
    if (!commit || diagram === gestureBase) {
      set({ diagram: gestureBase, internal: compile(gestureBase), gestureBase: null });
      return;
    }
    const trimmed = past.length >= HISTORY_LIMIT ? past.slice(1) : past;
    set({ past: [...trimmed, gestureBase], future: [], gestureBase: null });
    // A busbar stretched over pins joins them, in the same step.
    const was = new Map((gestureBase.buses ?? []).map((b) => [b.id, b.layout]));
    const stretched = (diagram.buses ?? []).filter((b) => was.has(b.id) && was.get(b.id) !== b.layout).map((b) => b.id);
    if (!stretched.length) return;
    const joined = edited(diagram, get().internal, (d) => {
      const r = connectTouchingPins(compile(gestureBase), d, stretched);
      return r.points.length ? r.diagram : d;
    });
    if (joined) set(joined);
  },

  updateBus: (id, patch) => {
    const { internal } = get();
    get().dispatch((d) => connectTouchingPins(internal, busMutator(id, patch, () => internal)(d), [id]).diagram);
  },

  previewBus: (id, patch) => {
    set(previewOf(get(), busMutator(id, patch, () => get().internal)));
  },

  addAnnotation: (at, text = '') => {
    const id = newAnnotationId(get().diagram);
    get().dispatch((d) => {
      const ann: TextAnnotation = { id, at, text };
      return { ...d, annotations: [...(d.annotations ?? []), ann] };
    });
    return id;
  },
  insertAnnotation: (ann) => {
    const id = newAnnotationId(get().diagram);
    get().dispatch((d) => ({
      ...d,
      annotations: [...(d.annotations ?? []), { ...ann, id } as Annotation],
    }));
    return id;
  },
  updateAnnotation: (id, patch) => {
    // Writing a new note is one step with putting it there.
    const added = blankNoteJustAdded(get());
    get().dispatch((d) => {
      const list = d.annotations ?? [];
      let changed = false;
      const next = list.map((a) => {
        if (a.id !== id) return a;
        changed = true;
        return { ...a, ...patch, id: a.id };
      });
      if (!changed) return d;
      return { ...d, annotations: next };
    });
    if (added === id) set({ past: get().past.slice(0, -1) });
  },
  removeCustomKind: (kindId) => {
    const d = get().diagram;
    const inUse = d.elements.filter((e) => e.kind === kindId).length;
    if (inUse > 0) return inUse;
    if (!(d.customKinds ?? []).some((k) => k.id === kindId)) return 0;
    get().dispatch((doc) => {
      const next = (doc.customKinds ?? []).filter((k) => k.id !== kindId);
      return { ...doc, customKinds: next.length ? next : undefined };
    }, 'remove custom kind');
    return 0;
  },

  deleteAnnotation: (id) => {
    const { past } = get();
    // A new note left empty never was: no step, and nothing to undo.
    if (blankNoteJustAdded(get()) === id) {
      const diagram = past[past.length - 1];
      set({ diagram, internal: compile(diagram), past: past.slice(0, -1) });
    } else get().dispatch((d) => {
      const list = d.annotations ?? [];
      const next = list.filter((a) => a.id !== id);
      if (next.length === list.length) return d;
      return {
        ...d,
        annotations: next.length ? next : undefined,
      };
    });
    if (get().selectedAnnotations.includes(id)) {
      set({
        selectedAnnotations: get().selectedAnnotations.filter((x) => x !== id),
        editingAnnotation: null,
        editingCell: null,
      });
    }
    if (get().annotationPreview?.id === id) {
      set({ annotationPreview: null });
    }
  },
  };
};

/** The empty text note the last step has put on the canvas, if it did: its
 *  editor is open and nothing has been written yet. */
function blankNoteJustAdded(s: EditorState): AnnotationId | null {
  const last = s.diagram.annotations?.at(-1);
  if (!last || annotationKind(last) !== 'text' || (last as TextAnnotation).text !== '') return null;
  const before = s.past.at(-1);
  return before && !before.annotations?.some((a) => a.id === last.id) ? last.id : null;
}

type PersistedState = Pick<EditorState, 'diagram' | 'activeTool' | 'placeKind' | 'lastPlaceKind'>;

const persistedState = (s: EditorState): PersistedState => ({
  diagram: s.diagram,
  activeTool: s.activeTool,
  placeKind: s.placeKind,
  lastPlaceKind: s.lastPlaceKind,
});

/** False while the host keeps the document elsewhere (`setDraftPersistence`). */
let draftsOn = true;
/** This tab's draft: the document last loaded from or written to storage. */
let draftDoc: DiagramFile = EMPTY_DIAGRAM;
/** The last write reached no storage, so `draftDoc` is newer than what is stored. */
let draftUnsaved = false;
/** The draft as this page found it, until the canvas is first emptied. */
let inheritedDoc: DiagramFile | null = null;

/** Documents put on a canvas as a template. An edit makes a new document, so
 *  one found in here is unchanged (undoing back to it counts). */
const templatesAsTheyCame = new WeakSet<DiagramFile>();

/** The drawing is a template exactly as it came: nothing the user would miss,
 *  so it is never put among the previous drawings. Default: the canvas. */
export function isUntouchedTemplate(d: DiagramFile = useEditorStore.getState().diagram): boolean {
  return templatesAsTheyCame.has(d);
}

/** `loadDraft` for the store, keeping the draft's template mark. */
let loadedUntouched = false;
function loadMarkedDraft() {
  const draft = loadDraft();
  loadedUntouched = draft?.untouched === true;
  return draft;
}

function adoptDraft(diagram: DiagramFile): void {
  if (loadedUntouched) templatesAsTheyCame.add(diagram);
  loadedUntouched = false;
  draftDoc = diagram;
  draftUnsaved = false;
  inheritedDoc = isBlankPage(diagram) ? null : diagram;
}

/** Runs on every state change; writes only when the document changed. */
function persistDraft(s: EditorState): void {
  // Mid-drag previews are not the document yet; `endGesture` settles them.
  if (!draftsOn || s.readOnly || s.gestureBase || s.diagram === draftDoc) return;
  // Nor is a note before its first letter.
  if (blankNoteJustAdded(s)) return;
  const previous = draftDoc;
  // Every edit, undo and redo leaves history behind; only `setDiagram` /
  // `loadDiagramFromFile` arrive with none. So: another drawing took the canvas.
  const replaced = s.past.length === 0 && s.future.length === 0;
  if (replaced) {
    if (
      !isBlankPage(previous) &&
      !isUntouchedTemplate(previous) &&
      JSON.stringify(previous) !== JSON.stringify(s.diagram)
    ) {
      pushOwnDraft(previous);
    }
    startNewDraft();
    inheritedDoc = null;
  } else if (inheritedDoc && isBlankPage(s.diagram)) {
    // "Select all, delete" instead of File > New: undo ends with the page, so
    // keep the drawing the user came back to. Once per page load, or placing
    // and undoing one symbol would flush the ring.
    const fuller = previous.elements.length >= inheritedDoc.elements.length ? previous : inheritedDoc;
    if (!isUntouchedTemplate(fuller)) pushOwnDraft(fuller);
    startNewDraft();
    inheritedDoc = null;
  }
  draftDoc = s.diagram;
  draftUnsaved = !saveDraft(persistedState(s), isUntouchedTemplate(s.diagram));
}

export const useEditorStore = create<EditorState>()(
  persist(
    createEditorState,
    {
      name: DRAFT_KEY,
      version: DRAFT_VERSION,
      storage: {
        getItem: () => loadMarkedDraft() as { state: PersistedState; version: number } | null,
        setItem: (): void => persistDraft(useEditorStore.getState()),
        removeItem: () => {},
      },
      partialize: persistedState,
      onRehydrateStorage: () => (state) => {
        if (state?.diagram) {
          state.diagram = opened(normalizeLoaded(state.diagram));
          state.internal = compile(state.diagram);
          adoptDraft(state.diagram);
        }
      },
    },
  ),
);
// Some devices are called otherwise on an ANSI drawing.
useEditorStore.subscribe((s, was) => {
  if (s.diagram !== was.diagram) setNamesFor(s.diagram.meta?.symbolStandard);
});

// ---- Drafts: public API ----------------------------------------------------

/** The live document is this tab's draft (not a host's or a viewer's). */
const liveIsDraft = (): boolean => draftsOn && !useEditorStore.getState().readOnly;

/** This tab's draft while something else is on the canvas. */
function storedDraft(): DiagramFile {
  return (draftUnsaved ? null : peekDraft()?.state.diagram) ?? draftDoc;
}

/**
 * Turn draft storage off for a host that opens a document it keeps itself (a
 * cloud project): the store then neither reads nor writes any draft. Call it
 * before `setDiagram`. Turning it back on loads this tab's draft into the
 * store, with no undo history. No-op when already in that state.
 */
export function setDraftPersistence(on: boolean): void {
  if (on === draftsOn) return;
  if (!on) {
    draftsOn = false;
    return;
  }
  const stored = draftUnsaved ? null : loadMarkedDraft()?.state.diagram;
  const unsaved = draftUnsaved;
  const template = !stored && isUntouchedTemplate(draftDoc);
  useEditorStore.getState().setDiagram(stored ?? draftDoc, { template });
  adoptDraft(useEditorStore.getState().diagram);
  draftUnsaved = unsaved;
  draftsOn = true;
}

export const isDraftPersistenceOn = (): boolean => draftsOn;

/**
 * Put the current draft into the ring of previous drawings. While persistence
 * is off or the editor is read-only the canvas shows something else, so the
 * stored draft is taken instead. True when the drawing is in the ring; false
 * when there is nothing to keep (`isBlankPage`, or a template as it came: see
 * `isUntouchedTemplate`) or storage refused it.
 */
export function stashDraft(): boolean {
  if (liveIsDraft()) {
    const { diagram } = useEditorStore.getState();
    return !isBlankPage(diagram) && !isUntouchedTemplate(diagram) && pushOwnDraft(diagram);
  }
  const draft = storedDraft();
  if (isUntouchedTemplate(draft) || (!draftUnsaved && peekDraft()?.untouched)) return false;
  return !isBlankPage(draft) && pushBackup(draft, peekDraft()?.draftId, true);
}

/**
 * Put a previous drawing back on the canvas; the current one goes into the
 * ring first. False, with the canvas untouched, when the entry is gone, the
 * current drawing could not be kept, or the canvas is not showing a draft
 * (persistence off, read-only).
 */
export function restoreDraftBackup(id: string): boolean {
  if (!liveIsDraft()) return false;
  const diagram = readBackup(id);
  if (!diagram) return false;
  const { diagram: current } = useEditorStore.getState();
  if (!isBlankPage(current) && !isUntouchedTemplate(current) && !stashDraft()) return false;
  useEditorStore.getState().setDiagram(diagram);
  return true;
}

/**
 * Give this tab its own copy of the draft on its canvas, so a reload brings
 * back this drawing even if another tab has saved a different one since.
 */
export function keepTabDraft(): void {
  const s = useEditorStore.getState();
  if (!liveIsDraft() || s.diagram !== draftDoc || !hasDiagramContent(draftDoc)) return;
  saveTabDraft(persistedState(s), isUntouchedTemplate(s.diagram));
}

/**
 * A private, NON-persisted editor store.
 *
 * `useEditorStore` is a module singleton wired to `localStorage`, which is
 * right for the editor (one document per page, survives reload) and wrong for
 * a viewer: a monitoring dashboard may mount several diagrams side by side,
 * next to an editor, and none of them may touch the user's autosaved draft.
 * Each `<OneLineViewer>` owns one of these and hands it to the canvas layers
 * through `EditorStoreContext`, so the very same layer components render
 * either store.
 */
export function createEditorStore(): StoreApi<EditorState> {
  return createStore<EditorState>()(createEditorState);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * The one annotation that *is* the entire selection, or null.
 *
 * Annotation editing affordances — the resize/vertex handles, the annotation
 * property panel, click-again-to-edit — are single-target by nature, so they
 * derive from `selectedAnnotations` instead of storing a second, drift-prone
 * copy of it. A mixed or multi-annotation selection deliberately resolves to
 * null: showing resize grips for one member of a group reads as a bug.
 */
export function soleSelectedAnnotation(s: EditorState): AnnotationId | null {
  return s.selectedAnnotations.length === 1 && s.selection.length === 0
    ? s.selectedAnnotations[0]
    : null;
}

function dedupe<T>(arr: T[]): T[] {
  return Array.from(new Set(arr));
}

/**
 * `ResolvedPlacement` always carries `rot`/`mirror` (with 0/false defaults).
 * `Placement` (the file format) omits defaults — keep diagram JSON tight and
 * round-trip-stable.
 */
function compactPlacement(rp: ResolvedPlacement): Placement {
  return {
    at: [rp.at[0], rp.at[1]],
    ...(rp.rot ? { rot: rp.rot } : {}),
    ...(rp.mirror ? { mirror: rp.mirror } : {}),
    ...scaleField(rp.scale),
  };
}

/** The one way a placement patch is applied — shared by the committed edit
 *  and the live drag preview so the two can never disagree. A device that
 *  auto-layout placed has no layout entry; it is materialised from where it
 *  renders, so resizing it doesn't also make it jump. */
function placementMutator(
  id: ElementId,
  patch: Partial<Placement>,
  internal: () => InternalModel,
): (d: DiagramFile) => DiagramFile {
  return (d) => {
    const cur = d.layout?.[id] ?? internal().layout.get(id);
    const nextPlacement: Placement = {
      at: patch.at ?? cur?.at ?? [0, 0],
      ...(patch.rot !== undefined ? { rot: patch.rot } : cur?.rot ? { rot: cur.rot } : {}),
      ...(patch.mirror !== undefined
        ? { mirror: patch.mirror }
        : cur?.mirror ? { mirror: cur.mirror } : {}),
      ...scaleField(patch.scale !== undefined ? patch.scale : cur?.scale),
    };
    return {
      ...d,
      layout: { ...(d.layout ?? {}), [id]: nextPlacement },
    };
  };
}

/** Same for a bus's geometry. */
function busMutator(
  id: BusId,
  patch: Partial<BusLayout>,
  internal: () => InternalModel,
): (d: DiagramFile) => DiagramFile {
  return (d) => ({
    ...d,
    buses: (d.buses ?? []).map((b) => {
      if (b.id !== id) return b;
      const rb = internal().buses.get(id);
      const cur = b.layout ?? (rb ? compactBusLayout(rb.geometry) : { at: [0, 0] as [number, number], span: 320 });
      const rot = patch.rot !== undefined ? patch.rot : cur.rot || undefined;
      const next: BusLayout = {
        at: patch.at ?? cur.at,
        span: patch.span ?? cur.span,
        ...(rot !== undefined ? { rot } : {}),
      };
      return { ...b, layout: next };
    }),
  });
}

/** Same for a wire's hand-drawn route; null hands it back to the router. */
function wirePathMutator(
  id: WireId,
  path: [number, number][] | null,
): (d: DiagramFile) => DiagramFile {
  return (d) => {
    const wires = d.wires ?? [];
    if (!wires.some((w) => w.id === id)) return d;
    const cleaned = path && path.length >= 2 ? normalizePath(path) : null;
    const valid = cleaned && cleaned.length >= 2 ? cleaned : null;
    return {
      ...d,
      wires: wires.map((w) => {
        if (w.id !== id) return w;
        if (valid) return { ...w, path: valid };
        const { path: _drop, ...rest } = w;
        return rest as Wire;
      }),
    };
  };
}

/** The state of a live drag preview: the document changes, the undo stack
 *  waits for `endGesture`. */
function previewOf(
  s: EditorState,
  mutator: (d: DiagramFile) => DiagramFile,
): Partial<EditorState> {
  // Wires are settled as in `dispatch`: the gesture ends without one.
  const base = keptForEdit(s.diagram, s.internal);
  const moved = mutator(base);
  if (moved === base) return {};
  const next = settleWires(s.diagram, s.internal, moved);
  return {
    diagram: opened(next.diagram),
    internal: next.internal,
    gestureBase: s.gestureBase ?? s.diagram,
  };
}

/** `{ scale }` for a non-default size, `{}` for 1/absent — the file omits it. */
function scaleField(s: number | undefined): { scale?: number } {
  if (s === undefined) return {};
  const c = clampSymbolScale(s);
  return c === 1 ? {} : { scale: c };
}

function compactBusLayout(g: BusGeometry): BusLayout {
  return {
    at: [g.at[0], g.at[1]],
    span: g.span,
    ...(g.rot ? { rot: g.rot } : {}),
  };
}
