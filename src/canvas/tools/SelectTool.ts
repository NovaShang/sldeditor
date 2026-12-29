/**
 * Select tool: click to select, shift-click to add/remove from selection,
 * drag a selected object (or one just clicked) to move the whole selection
 * together. Drag in *empty space* draws a marquee box and selects every
 * device, bus, junction and annotation whose bbox intersects the box
 * (replace, or toggle with shift).
 *
 * Drawing sheets are picked by their border or title block (never by the
 * marquee, never by the blank paper) and drag as a whole page: the frame and
 * everything drawn on it, committed as one `moveSheet`.
 *
 * What a drag does is settled by what is under the pointer, never by what is
 * selected: from a pin it pulls a wire, from anywhere else on a device it
 * moves the device. `useHoverHighlight` asks the same `pinUnder`, so the pin
 * and the cursor say so before the press. A finger only gets here with hold of
 * something that is selected already, or on empty canvas (`touch-grab`).
 *
 * During a move nothing is committed: `previewDrop` shows the drawing as the
 * release would leave it, everything that belongs to the moved things
 * included, and pointer-up dispatches one action.
 */

import { labelOffsetOf } from '../../lib/element-labels';
import { soleSelectedAnnotation, useEditorStore } from '../../store';
import {
  annotationKind,
  type Annotation,
  type AnnotationId,
  type Bus,
  type ElementId,
  type JunctionId,
  type TableAnnotation,
  type TerminalRef,
  type WireEnd,
} from '../../model';
import { tableCellAt } from '../../lib/annotation-geom';
import { busNameBase, busNameBox, placeBusNames } from '../../lib/circuit-marks';
import { resolveLabelFontSize } from '../../lib/element-labels';
import { isSnapEnabled, snap } from '../grid';
import {
  hitAnnotation,
  hitElement,
  hitElementLabel,
  hitNode,
  hitWire,
} from '../hit-test';
import { hitsInRect } from '../marquee-hit';
import { aimSettings, ENCLOSURE_CARRIES, hitSheet, hitTitleCell, sheetContentIds, withCarried } from '../sheet-hit';
import { editTitleCell } from '../title-edit';
import { publishMarquee, type MarqueeRect } from '../marquee-bus';
import {
  wireLanding,
  toWireTarget,
  sameLanding,
  worldTolAt,
  junctionLanding,
  junctionOnWire,
  pinUnder,
  type DragTarget,
} from '../wire-drag';
import { circuitInHand } from '../../components/shell/circuit-in-hand';
import { askForPart } from '../pull-part';
import { publishWireTarget } from '../wire-target-bus';
import { touchGrab } from '../touch-grab';
import { resolveWireTarget } from '../resolve-wire-target';
import { railBranchPath } from '../rail-branch';
import { emitGesture } from '../../store/gesture-events';
import {
  applyInsert,
  insertTol,
  planInsertOnWire,
  publishInsertPreview,
  type InsertPlan,
} from '../insert-on-wire';
import { dropMoved, planMoved, previewJoins } from '../join-feedback';
import { isShiftHeld, travel } from '../gesture';
import { guidedOffset, guideScene, guidesAt, publishGuides, type Guide, type GuideScene } from '../align-guides';
import { previewDrop, previewNewWire, type Drop } from '../live-routes';
import type { InternalModel } from '../../compiler';
import { withJunctionOnWire, withMergedJunction } from '../../store/connect-wire';
import { endOwner } from '../../store/group-move';
import { isCircuitDiagram } from '../../model/diagram-type';
import type { TitleBlockCell } from '../../model/sheet';
import type { Tool, ToolContext } from './types';
import { getScale } from '../zoom-bus';
import { armEditCaret } from '../text-caret';

const MARQUEE_THRESHOLD = 3;
/** Screen px a rail press must travel before it pulls a wire, not a click. */
const RAIL_CLICK_PX = 4;
/** A press on a pin that moves no further than this is a click or a tap. */
const TAP_PX = 4;

/**
 * The in-line placement for the device a drag carries, when it is a lone,
 * unconnected device and the pointer is over a conductor it can take.
 */
function inLinePlan(
  d: DragState,
  cursor: [number, number],
): InsertPlan | null {
  if (d.loose === undefined) {
    let loose: ElementId | null = null;
    const [id] = d.objects;
    if (
      !d.sheetId &&
      d.objects.length === 1 &&
      d.annotations.length === 0 &&
      useEditorStore.getState().internal.elements.has(id)
    ) {
      const wired = (useEditorStore.getState().diagram.wires ?? []).some(
        (w) => endOwner(w.ends[0]) === id || endOwner(w.ends[1]) === id,
      );
      if (!wired) loose = id;
    }
    d.loose = loose;
  }
  if (!d.loose) return null;
  const store = useEditorStore.getState();
  const el = store.diagram.elements.find((x) => x.id === d.loose);
  const lib = el ? store.internal.library.get(el.kind) : undefined;
  const scale = store.internal.layout.get(d.loose)?.scale;
  return planInsertOnWire(lib, cursor, insertTol(), scale ? { scale } : {});
}

type Pt = [number, number];

/** What the drag does if it ends with the pointer at `cursor`. The preview and
 *  the release both come here, so they cannot disagree. */
interface DropPlan {
  drop: Drop;
  /** In line with a conductor. */
  inLine: InsertPlan | null;
  /** A loose wire end put down on something it can join. */
  joins: { id: JunctionId; to: WireEnd } | null;
  /** A junction put down on a wire, which it then joins. */
  onWire: ({ id: JunctionId } & NonNullable<ReturnType<typeof junctionOnWire>>) | null;
  /** Points where pins meet and connect. */
  touches: Pt[];
  /** What is in line, or evenly spaced, where it lands. */
  guides: Guide[];
}

/** With Shift held a drag goes one way: along x or along y, whichever it has
 *  gone further. */
const lockedAxis = (by: Pt): 0 | 1 | undefined =>
  isShiftHeld() ? (Math.abs(by[0]) >= Math.abs(by[1]) ? 0 : 1) : undefined;

/** The offset of a drag by `from` → `to`, with the lock. */
function offsetOf(from: Pt, to: Pt): { raw: Pt; only: 0 | 1 | undefined } {
  const raw: Pt = [to[0] - from[0], to[1] - from[1]];
  const only = lockedAxis(raw);
  if (only !== undefined) raw[1 - only] = 0;
  return { raw, only };
}

/** Reach of the guides on screen; in the drawing never so far that a step of
 *  the grid could not be reached. */
const GUIDE_PX = 6;
const guideTol = () => Math.min(8, Math.max(isSnapEnabled() ? 5 : 0, GUIDE_PX / getScale()));

function planDrop(d: DragState, pointer: Pt, worldTol: number): DropPlan {
  const { diagram, internal } = useEditorStore.getState();
  const { raw, only } = offsetOf(d.startSvg, pointer);
  const cursor: Pt = [d.startSvg[0] + raw[0], d.startSvg[1] + raw[1]];
  let by: Pt = [snap(raw[0]), snap(raw[1])];
  const deltas = new Map<ElementId, Pt>(d.objects.map((id) => [id, by]));
  const drop: Drop = { deltas, annotations: new Map(d.annotations.map((id) => [id, by])) };
  const plan: DropPlan = { drop, inLine: null, joins: null, onWire: null, touches: [], guides: [] };
  // The store takes a page and what is on it along as they are.
  if (d.sheetId) return { ...plan, drop: { ...drop, sheet: { id: d.sheetId, by } } };

  const inLine = inLinePlan(d, cursor);
  if (inLine && d.loose) {
    const id = d.loose;
    drop.edit = {
      key: `in line ${JSON.stringify([inLine.placement, inLine.cuts])}`,
      apply: (doc) => applyInsert(doc, internal, id, inLine),
    };
    return { ...plan, inLine };
  }

  // A lone joint (a loose wire end) dropped on a pin, a bus or another joint
  // connects there instead of just parking on top of it.
  const joint = d.objects.length === 1 && d.annotations.length === 0 ? internal.junctions.get(d.objects[0]) : undefined;
  if (joint) {
    const id = d.objects[0];
    const at: Pt = [joint.world[0] + cursor[0] - d.startSvg[0], joint.world[1] + cursor[1] - d.startSvg[1]];
    const to = junctionLanding(id, at, worldTol);
    const world = to && resolveWireTarget(to, at)?.world;
    if (to && world) {
      deltas.set(id, [world[0] - joint.world[0], world[1] - joint.world[1]]);
      drop.edit = { key: `joins ${to}`, apply: (doc) => withMergedJunction(doc, id, to) };
      return { ...plan, joins: { id, to } };
    }
    const host = junctionOnWire(id, at);
    if (host && !host.refused) {
      const { onWire, at: spot } = host;
      deltas.set(id, [spot[0] - joint.world[0], spot[1] - joint.world[1]]);
      drop.edit = { key: `on ${onWire} ${spot}`, apply: (doc) => withJunctionOnWire(doc, internal, id, { onWire, at: spot }) };
      return { ...plan, onWire: { id, ...host }, touches: [spot] };
    }
    // On another potential it is put exactly there and not joined.
    const other = junctionLanding(id, at, worldTol, true);
    const spot = (other && resolveWireTarget(other, at)?.world) ?? host?.at;
    if (spot) {
      deltas.set(id, [spot[0] - joint.world[0], spot[1] - joint.world[1]]);
      return plan;
    }
  }

  if (d.objects.length === 0) return { ...plan, ...planMoved(d.objects, by, d.annotations) };
  if (d.scene?.of !== internal) d.scene = { of: internal, ...guideScene(diagram, internal, d.objects) };
  by = guidedOffset(d.scene, raw, { tol: guideTol(), grid: isSnapEnabled(), only });
  const moved = planMoved(d.objects, by, d.annotations);
  // Where it lands: pins that meet pull a lone device the last few units.
  const lands = moved.drop.deltas.get(d.objects[0]) ?? by;
  return { ...plan, ...moved, guides: guidesAt(d.scene, lands, only) };
}

/** The rail-branch route to a landing (see `railBranchPath`), with the
 *  landing pin's facing looked up. Preview and release both call this. */
function branchRoute(
  rail: NonNullable<WireDragState['railPress']>,
  fromRef: WireEnd,
  to: DragTarget,
): [number, number][] | undefined {
  const pin = to.ref && to.ref.includes('.')
    ? useEditorStore.getState().internal.terminals.get(to.ref as `${string}.${string}`)
    : undefined;
  const path = railBranchPath(rail.world, rail.axis, {
    world: to.world,
    isBus: to.isBus,
    orientation: pin?.orientation,
  });
  if (!path) return path;
  // Something stands in the way of the tap at the pressed point: leave the
  // route, tap included, to the router.
  const as = previewNewWire(useEditorStore.getState().diagram, { spec: { end: fromRef }, world: rail.world, ref: fromRef }, to.spec, path, true);
  return as?.misread ? undefined : path;
}

/**
 * The inner group of an element's label block — the one that carries the live
 * drag transform. The outer group holds the anchor translate and must keep it.
 */
function labelNode(ctx: ToolContext, id: ElementId): SVGGElement | null {
  return ctx.hostEl.querySelector<SVGGElement>(
    `[data-element-label="${cssEscape(id)}"] [data-element-label-body]`,
  );
}

/**
 * Where a bus label stands now, as a `Bus.labelOffset`. One placed
 * automatically may be at another spot, aligned another way, than the one the
 * offset counts from; measured on the drawn text, so it does not jump by the
 * difference when it is dropped.
 */
function busLabelOrigin(ctx: ToolContext, bus: Bus): [number, number] {
  if (bus.labelOffset) return bus.labelOffset;
  const { internal, diagram } = useEditorStore.getState();
  const fs = resolveLabelFontSize(diagram.meta?.labelFontSize);
  const base = busNameBase(internal, bus.id, fs);
  const now = placeBusNames(internal, fs, diagram.meta?.labelMode ?? 'all').find((n) => n.busId === bus.id);
  if (!base || !now) return [0, 0];
  const share = { start: 0, middle: 0.5, end: 1 };
  const text = labelNode(ctx, bus.id)?.querySelector('text');
  const box = busNameBox(now, fs);
  const width = text?.getBBox?.().width ?? box.x1 - box.x0;
  const dx = now.x - base.x + (share[base.anchor] - share[now.anchor]) * width;
  return [Math.round(dx * 100) / 100, Math.round((now.y - base.y) * 100) / 100];
}

interface DragState {
  pointerId: number;
  startSvg: [number, number];
  /** The devices, buses and joints it carries. */
  objects: ElementId[];
  annotations: AnnotationId[];
  /** Set when the drag is a whole sheet: the lists above then hold what is
   *  drawn on it (preview only) and the release commits `moveSheet`. */
  sheetId?: string;
  /** Pressed on a value of the title block: a click edits it, and only a drag
   *  picks the sheet up. */
  cell?: TitleBlockCell;
  moved: boolean;
  /** The one device this drag carries when it is alone and unconnected —
   *  dropped on a wire, it goes in line. Undefined until first asked. */
  loose?: ElementId | null;
  /** A finger: the member of the selection a tap is about. */
  tap?: ElementId;
  /** What it can line up with. */
  scene?: GuideScene & { of: InternalModel };
}

interface MarqueeState {
  pointerId: number;
  startSvg: [number, number];
  shiftKey: boolean;
  /** Selection at gesture start; used as the base when shift-extending. */
  baseSelection: ElementId[];
  /** Annotation selection at gesture start (same role, other channel). */
  baseAnnotations: AnnotationId[];
}

interface WireDragState {
  pointerId: number;
  fromRef: WireEnd;
  /** From a pin: its device, selected (with shift: added or taken out) when
   *  the press goes nowhere, and the point pressed. The wire only
   *  appears once the pointer has moved, so a click does not flash one. */
  tap?: { selects: ElementId; press: [number, number]; extends: boolean; pulled: boolean };
  /** Set when the wire is being pulled out of a circuit rail's body: the
   *  point pressed on the rail (where the tap goes) and the press itself (a
   *  release without real movement is a click — select the rail), and
   *  the rail's direction (the branch leaves it at right angles). */
  railPress?: { world: [number, number]; press: [number, number]; axis: 'x' | 'y' };
}

interface AnnotationDragState {
  pointerId: number;
  id: AnnotationId;
  startSvg: [number, number];
  origin: [number, number];
  moved: boolean;
  /** True if the annotation was already selected at press time. A clean
   *  (no-move) click on an already-selected annotation enters edit mode —
   *  the Keynote/PowerPoint "click to select, click again to edit" flow. */
  wasSelected: boolean;
}

/**
 * Dragging an element's structural label block. The label is decoration
 * derived from the element, not an object in the selection model, so this
 * gesture never changes what is selected beyond selecting the owning device —
 * it only records where the user wants the text to sit.
 */
interface LabelDragState {
  pointerId: number;
  id: ElementId;
  startSvg: [number, number];
  /** `labelOffset` at press time; the drag delta is added to it. */
  origin: [number, number];
  isBus: boolean;
  moved: boolean;
}

let drag: DragState | null = null;
let marquee: MarqueeState | null = null;
let wireDrag: WireDragState | null = null;
let annDrag: AnnotationDragState | null = null;
let labelDrag: LabelDragState | null = null;

export const SelectTool: Tool = {
  id: 'select',
  cursor: 'default',

  onPointerDown(e, ctx) {
    if (e.button !== 0) return; // ignore middle/right

    // Bus stretch + wire path + annotation handles are *inside* the canvas
    // host but their React handlers run after the host's native bubble phase
    // (React 17+ root delegation). Ignoring handle hits here keeps
    // SelectTool from clearing the very selection that owns those handles.
    // The in-canvas name editor is the same case: a press in it places the
    // caret, and must not read as "clicked empty canvas" (which closed it).
    if (
      e.target instanceof Element &&
      e.target.closest(
        '.ole-bus-handle, .ole-wire-handle, .ole-annotation-handle, .ole-health-marker, .ole-element-name-editor',
      )
    ) {
      return;
    }

    const store = useEditorStore.getState();
    const touch = e.pointerType === 'touch';
    const grab = touch ? touchGrab(e.target, [e.clientX, e.clientY], ctx.viewport) : null;
    /** It has hold of a device or a pin near it, whatever lies on top there. */
    const held = grab === 'target' ? null : grab;

    // Element label block: checked first because it draws on top of the
    // canvas and is the only thing that can be under the cursor there. Grab
    // it and you move the text, not the device — which is the whole point of
    // the gesture (users park a long description clear of the wiring).
    const labelId = held ? null : hitElementLabel(e.target);
    if (labelId) {
      e.preventDefault();
      e.stopPropagation();
      const el = store.diagram.elements.find((x) => x.id === labelId);
      const bus = el ? undefined : store.diagram.buses?.find((x) => x.id === labelId);
      if (!el && !bus) return;
      if (!store.selection.includes(labelId)) store.setSelection([labelId]);
      labelDrag = {
        pointerId: e.pointerId,
        id: labelId,
        startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY),
        origin: el ? (labelOffsetOf(el) ?? [0, 0]) : busLabelOrigin(ctx, bus!),
        isBus: !!bus,
        moved: false,
      };
      return;
    }

    // Free annotation: takes priority over element / terminal because the
    // annotation can overlap them visually. Click selects + arms a drag; a
    // clean click on an *already-selected* annotation enters edit mode
    // (handled on pointer-up so a drag still moves instead of editing).
    const annId = held ? null : hitAnnotation(e.target);
    if (annId) {
      e.preventDefault();
      e.stopPropagation();
      const ann = store.diagram.annotations?.find((a) => a.id === annId);
      if (!ann) return;
      if (e.shiftKey) {
        // Shift extends the mixed selection rather than replacing it.
        store.toggleAnnotationInSelection(annId);
        return;
      }
      // Grabbing any member of a multi-selection drags the whole set — same
      // gesture as grabbing one of its devices.
      if (
        store.selectedAnnotations.includes(annId) &&
        store.selection.length + store.selectedAnnotations.length > 1
      ) {
        beginGroupDrag(e, ctx, store.selection, store.selectedAnnotations);
        return;
      }
      // An enclosure is moved with the devices in it, as the panel it stands
      // for would be; Alt moves the frame alone, to fit it to the drawing.
      if (ann.type === 'enclosure' && ENCLOSURE_CARRIES !== e.altKey) {
        store.setSelectedAnnotation(annId);
        beginGroupDrag(e, ctx, [], [annId]);
        return;
      }
      const wasSelected = soleSelectedAnnotation(store) === annId;
      store.setSelectedAnnotation(annId);
      annDrag = {
        pointerId: e.pointerId,
        id: annId,
        startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY),
        origin: [ann.at[0], ann.at[1]],
        moved: false,
        wasSelected,
      };
      // Capture deferred to first real movement (see element-drag note).
      return;
    }

    // Wire-pull handle of a solo-selected junction: drag it to start a wire
    // from the junction (the handle only renders for a solo-selected junction,
    // so its presence is the gate). Dragging the junction dot still moves it.
    const jHandle =
      e.target instanceof Element ? e.target.closest('.ole-junction-wire-handle') : null;
    if (jHandle) {
      const jid = jHandle
        .closest('[data-junction-id]')
        ?.getAttribute('data-junction-id');
      if (jid) {
        e.preventDefault();
        e.stopPropagation();
        if (e.target instanceof Element && e.target.hasPointerCapture?.(e.pointerId)) {
          e.target.releasePointerCapture(e.pointerId);
        }
        ctx.hostEl.classList.add('tool-wire');
        store.setWireFromTerminal(jid);
        const jworld = store.internal.junctions.get(jid)?.world;
        if (jworld) {
          store.setWireDragFrom({ spec: { end: jid }, world: jworld, ref: jid });
        }
        store.setCursorSvg(ctx.viewport.screenToSvg(e.clientX, e.clientY));
        wireDrag = { pointerId: e.pointerId, fromRef: jid };
        return;
      }
    }

    // On a pin: a drag pulls a wire out of it, whether or not the device is
    // selected; a press that goes nowhere selects the device.
    const pin = touch
      ? held && 'pin' in held
        ? held.pin
        : null
      : pinUnder(e.target, [e.clientX, e.clientY], ctx.viewport);
    if (pin) {
      e.preventDefault();
      e.stopPropagation();
      if (e.target instanceof Element && e.target.hasPointerCapture?.(e.pointerId)) {
        e.target.releasePointerCapture(e.pointerId);
      }
      wireDrag = {
        pointerId: e.pointerId,
        fromRef: pin,
        tap: { selects: endOwner(pin), press: ctx.viewport.screenToSvg(e.clientX, e.clientY), extends: e.shiftKey, pulled: false },
      };
      return;
    }

    // Sheet border / title block. Sheets are the bottom-most layer, so this
    // is only the target when nothing drawn is on top of that spot. Sheet
    // selection is single: shift does not extend it (a sheet is a page, not
    // an object to group with devices).
    const sheetId = held ? null : hitSheet(e.target);
    if (sheetId) {
      e.preventDefault();
      e.stopPropagation();
      const sheet = store.diagram.sheets?.find((sh) => sh.id === sheetId);
      if (!sheet) return;
      // A first tap picks the sheet: on a phone its title block is small, and
      // the keyboard would cover half the drawing.
      const cell = e.pointerType !== 'touch' || store.selectedSheet === sheetId ? hitTitleCell(e.target) : null;
      if (!cell) {
        aimSettings(e.target);
        store.setSelectedSheet(sheetId);
      }
      const contents = sheetContentIds(store.diagram, store.internal, sheet);
      beginGroupDrag(e, ctx, contents.elements, contents.annotations, sheetId);
      if (drag && cell) drag.cell = cell;
      return;
    }

    let id = held && 'id' in held ? held.id : hitElement(e.target);

    // Wire hit polylines are ~12px wide for comfortable clicking and live
    // above the bus layer in z-order. At a wire's endpoint they sit
    // directly on the bus the wire connects to, so a raw `hitElement`
    // returns null (the polyline has no `data-element-id`) and we'd fall
    // through to "select the wire" — breaking bus drag wherever a wire
    // attaches. Rewrite the hit to the bus when the wire under the
    // cursor is endpoint-connected to a bus that's also in the click stack.
    if (!id) {
      const wireIdAtTarget = hitWire(e.target);
      if (wireIdAtTarget && typeof document !== 'undefined') {
        const stack = document.elementsFromPoint(e.clientX, e.clientY);
        for (const el of stack) {
          const bid = el.closest?.('[data-bus-id]')?.getAttribute('data-bus-id');
          if (!bid) continue;
          const wire = store.diagram.wires?.find((w) => w.id === wireIdAtTarget);
          if (wire && (wire.ends[0] === bid || wire.ends[1] === bid)) {
            id = bid;
          }
          break;
        }
      }
    }

    if (!id) {
      // Click on a wire → select that single Wire. Alt-click selects the
      // whole electrical node (every wire sharing the same potential).
      const wireId = hitWire(e.target);
      if (wireId) {
        e.preventDefault();
        if (e.altKey) {
          const nodeId = hitNode(e.target);
          if (nodeId) {
            store.setSelectedNode(nodeId);
            return;
          }
        }
        store.setSelectedWire(wireId);
        return;
      }

      // Empty-space click → start marquee. The selection only changes on
      // pointerup; leaves selection unchanged for plain shift+drag.
      if (!e.shiftKey) store.clearSelection();
      marquee = {
        pointerId: e.pointerId,
        startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY),
        shiftKey: e.shiftKey,
        baseSelection: e.shiftKey ? store.selection.slice() : [],
        baseAnnotations: e.shiftKey ? store.selectedAnnotations.slice() : [],
      };
      ctx.hostEl.setPointerCapture(e.pointerId);
      e.preventDefault();
      return;
    }

    // Circuit diagrams: a drag from a supply rail pulls a branch out at the
    // pressed point (a click without moving selects the rail). The grip in the
    // middle of a selected rail moves it. A finger holds only what is selected,
    // and that moves: its branches come from the wire tool.
    if (
      !touch &&
      !e.shiftKey &&
      store.internal.buses.has(id) &&
      isCircuitDiagram(store.diagram) &&
      !(e.target instanceof Element && e.target.closest('.ole-bus-move'))
    ) {
      const press = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const onRail = resolveWireTarget(id, [snap(press[0]), snap(press[1])]);
      if (onRail) {
        e.preventDefault();
        e.stopPropagation();
        if (e.target instanceof Element && e.target.hasPointerCapture?.(e.pointerId)) {
          e.target.releasePointerCapture(e.pointerId);
        }
        ctx.hostEl.classList.add('tool-wire');
        store.setWireFromTerminal(id);
        store.setWireDragFrom({ spec: { end: id }, world: onRail.world, ref: id });
        store.setCursorSvg(press);
        wireDrag = {
          pointerId: e.pointerId,
          fromRef: id,
          railPress: {
            world: onRail.world,
            press,
            axis: store.internal.buses.get(id)!.geometry.axis,
          },
        };
        return;
      }
    }

    // Update selection.
    const sel = store.selection;
    if (e.shiftKey) {
      store.toggleInSelection(id);
    } else if (!sel.includes(id)) {
      store.setSelection([id]);
    }

    // Begin drag with the post-click selection. Annotations caught by a
    // marquee ride along, so the whole mixed set translates as one.
    const post = useEditorStore.getState();
    const targets = e.shiftKey ? post.selection : sel.includes(id) ? sel : [id];
    if (!beginGroupDrag(e, ctx, targets, post.selectedAnnotations)) return;
    // Of a whole circuit, too, a press without a drag means the one.
    if (touch || (sel.length > 1 && !e.shiftKey && circuitInHand())) drag!.tap = id;
    // Defer pointer capture until the user actually starts moving (in
    // onPointerMove) — capturing on pointerdown can interfere with the
    // browser synthesizing `dblclick` from a click pair on the same target.
    e.preventDefault();
  },

  onPointerMove(e, ctx) {
    if (labelDrag && e.pointerId === labelDrag.pointerId) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const [dx, dy] = offsetOf(labelDrag.startSvg, cur).raw.map(snap);
      if (!labelDrag.moved && (dx !== 0 || dy !== 0)) {
        labelDrag.moved = true;
        if (!ctx.hostEl.hasPointerCapture(e.pointerId)) {
          ctx.hostEl.setPointerCapture(e.pointerId);
        }
      }
      // The block already carries a `translate(world)`, so the preview has to
      // compose with it rather than replace it — hence the second transform
      // rather than the bare `translate(dx dy)` the annotation drag uses.
      const node = labelNode(ctx, labelDrag.id);
      if (node) node.setAttribute('transform', `translate(${dx} ${dy})`);
      return;
    }

    if (annDrag && e.pointerId === annDrag.pointerId) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const [dx, dy] = offsetOf(annDrag.startSvg, cur).raw.map(snap);
      if (!annDrag.moved && (dx !== 0 || dy !== 0)) {
        annDrag.moved = true;
        if (!ctx.hostEl.hasPointerCapture(e.pointerId)) {
          ctx.hostEl.setPointerCapture(e.pointerId);
        }
      }
      previewDrop(ctx.hostEl, { deltas: new Map(), annotations: new Map([[annDrag.id, [dx, dy]]]) });
      return;
    }

    if (wireDrag && e.pointerId === wireDrag.pointerId) {
      const { tap } = wireDrag;
      if (tap && !tap.pulled) {
        if (travel(ctx.viewport, tap.press, e) <= TAP_PX) return;
        tap.pulled = true;
        const store = useEditorStore.getState();
        const ref = wireDrag.fromRef;
        const world = store.internal.terminals.get(ref as TerminalRef)?.world;
        ctx.hostEl.classList.add('tool-wire');
        store.setWireFromTerminal(ref);
        if (world) store.setWireDragFrom({ spec: { end: ref }, world, ref });
      }
      const cursor = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      useEditorStore.getState().setCursorSvg(cursor);
      const to = wireLanding(e, ctx.viewport, { from: wireDrag.fromRef });
      const fromTarget: DragTarget = {
        spec: { end: wireDrag.fromRef },
        world: [0, 0],
        ref: wireDrag.fromRef,
        isBus: false,
        create: false,
      };
      if (sameLanding(fromTarget, to)) publishWireTarget(null);
      else {
        // A rail branch previews the route its release will store.
        const path = wireDrag.railPress ? branchRoute(wireDrag.railPress, wireDrag.fromRef, to) : undefined;
        publishWireTarget({ ...toWireTarget(to), ...(path ? { path } : {}) });
      }
      return;
    }

    if (drag && e.pointerId === drag.pointerId) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const dx = snap(cur[0] - drag.startSvg[0]);
      const dy = snap(cur[1] - drag.startSvg[1]);
      if (!drag.moved && (dx !== 0 || dy !== 0)) {
        drag.moved = true;
        if (drag.sheetId && drag.cell) useEditorStore.getState().setSelectedSheet(drag.sheetId);
        if (!ctx.hostEl.hasPointerCapture(e.pointerId)) {
          ctx.hostEl.setPointerCapture(e.pointerId);
        }
      }

      // A loose device over a wire: light up the conductor(s) it would cut.
      // Otherwise ring the pins that would connect if it were let go here.
      if (drag.moved) {
        const plan = planDrop(drag, cur, worldTolAt(ctx, e.clientX, e.clientY));
        publishGuides(plan.guides);
        publishInsertPreview(plan.inLine);
        previewJoins(plan.touches);
        publishWireTarget(plan.onWire && { ref: null, world: plan.onWire.at, isBus: false, hosts: plan.onWire.hosts });
        previewDrop(ctx.hostEl, plan.drop);
      }
      return;
    }

    if (marquee && e.pointerId === marquee.pointerId) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      publishMarquee(rectFromPoints(marquee.startSvg, cur));
      return;
    }
  },

  onPointerUp(e, ctx) {
    if (labelDrag && e.pointerId === labelDrag.pointerId) {
      if (ctx.hostEl.hasPointerCapture(e.pointerId)) {
        ctx.hostEl.releasePointerCapture(e.pointerId);
      }
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const [dx, dy] = offsetOf(labelDrag.startSvg, cur).raw.map(snap);
      const node = labelNode(ctx, labelDrag.id);
      if (node) node.removeAttribute('transform');
      if (labelDrag.moved && (dx !== 0 || dy !== 0)) {
        const next: [number, number] = [
          labelDrag.origin[0] + dx,
          labelDrag.origin[1] + dy,
        ];
        // Back at the library's own anchor → drop the field rather than
        // storing a zero, so a diagram nobody has nudged still serialises
        // exactly the way it did before this field existed.
        // Not for a bus: without the field its label looks for a free spot, and
        // this one was put down by hand.
        const home = !labelDrag.isBus && next[0] === 0 && next[1] === 0;
        useEditorStore.getState().setLabelOffset(labelDrag.id, home ? undefined : next);
      }
      labelDrag = null;
      return;
    }

    if (annDrag && e.pointerId === annDrag.pointerId) {
      if (ctx.hostEl.hasPointerCapture(e.pointerId)) {
        ctx.hostEl.releasePointerCapture(e.pointerId);
      }
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const [dx, dy] = offsetOf(annDrag.startSvg, cur).raw.map(snap);
      previewDrop(ctx.hostEl, null);
      if (annDrag.moved && (dx !== 0 || dy !== 0)) {
        useEditorStore.getState().updateAnnotation(annDrag.id, {
          at: [annDrag.origin[0] + dx, annDrag.origin[1] + dy],
        });
      } else if (!annDrag.moved && annDrag.wasSelected) {
        // Click again on an already-selected annotation → edit in place.
        const store = useEditorStore.getState();
        const ann = store.diagram.annotations?.find((a) => a.id === annDrag!.id);
        if (ann) {
          armEditCaret(ann.id, e.clientX, e.clientY);
          enterAnnotationEdit(store, ann, cur);
        }
      }
      annDrag = null;
      return;
    }

    if (wireDrag && e.pointerId === wireDrag.pointerId) {
      const store = useEditorStore.getState();
      const from = wireDrag.fromRef;
      const railPress = wireDrag.railPress;
      const tap = wireDrag.tap;
      const to = wireLanding(e, ctx.viewport, { from });
      wireDrag = null;
      ctx.hostEl.classList.remove('tool-wire');
      store.setWireFromTerminal(null);
      store.setWireDragFrom(null);
      store.setCursorSvg(null);
      publishWireTarget(null);
      // A pointer that has not moved is a click, whatever lies closest to it:
      // the press reaches further than the release, so resolving it again
      // could land on the bus the device hangs from and draw a wire.
      if (tap && travel(ctx.viewport, tap.press, e) <= TAP_PX) {
        if (tap.extends) store.toggleInSelection(tap.selects);
        else store.setSelection([tap.selects]);
        return;
      }
      // Same engine as the WireTool: the release resolves to a connectable, a
      // tap on an existing wire, or empty space (which mints a junction = a
      // free end). One `connectWire` dispatch = one undo entry.
      const fromTarget: DragTarget = {
        spec: { end: from },
        world: [0, 0],
        ref: from,
        isBus: false,
        create: false,
      };
      const rail = railPress;
      if (rail) {
        const moved = travel(ctx.viewport, rail.press, e);
        if (moved < RAIL_CLICK_PX || sameLanding(fromTarget, to)) {
          store.setSelection([from]);
          return;
        }
        const path = branchRoute(rail, from, to);
        if (askForPart({ spec: { end: from }, world: rail.world }, to, e, { path, rail: true })) return;
        const before = store.diagram;
        store.connectWire({ end: from }, to.spec, { path });
        if (useEditorStore.getState().diagram !== before) emitGesture('rail_branch');
        return;
      }
      if (sameLanding(fromTarget, to)) {
        if (tap) store.setSelection([tap.selects]);
        return;
      }
      const world = store.internal.terminals.get(from as TerminalRef)?.world ?? store.internal.junctions.get(from)?.world;
      if (world && askForPart({ spec: { end: from }, world }, to, e)) return;
      store.connectWire({ end: from }, to.spec);
      return;
    }

    if (drag && e.pointerId === drag.pointerId) {
      if (ctx.hostEl.hasPointerCapture(e.pointerId)) {
        ctx.hostEl.releasePointerCapture(e.pointerId);
      }
      if (drag.moved) {
        const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
        const { drop, inLine, joins, onWire } = planDrop(drag, cur, worldTolAt(ctx, e.clientX, e.clientY));
        const store = useEditorStore.getState();
        const moves = [...drop.deltas.values(), ...(drop.annotations?.values() ?? [])].some(([dx, dy]) => dx || dy);
        publishGuides([]);
        publishInsertPreview(null);
        previewJoins([]);
        publishWireTarget(null);
        previewDrop(ctx.hostEl, null);
        if (inLine && drop.edit) {
          store.dispatch(drop.edit.apply);
          emitGesture('insert_on_wire');
        } else if (joins) {
          store.mergeJunctionInto(joins.id, joins.to);
        } else if (onWire) {
          if (drag.moved && moves) store.putJunctionOnWire(onWire.id, onWire.onWire, onWire.at);
        } else if (drop.sheet) {
          const [dx, dy] = drop.sheet.by;
          if (dx !== 0 || dy !== 0) store.moveSheet(drop.sheet.id, dx, dy);
        } else if (moves) {
          dropMoved(drop.deltas, drop.annotations);
        }
      } else if (drag.sheetId && drag.cell) {
        useEditorStore.getState().clearSelection();
        editTitleCell(drag.sheetId, drag.cell);
      } else if (drag.tap && drag.objects.length + drag.annotations.length > 1) {
        // There is no Shift on a phone: a tap on one of several means that one.
        useEditorStore.getState().setSelection([drag.tap]);
      }
      drag = null;
      return;
    }

    if (marquee && e.pointerId === marquee.pointerId) {
      if (ctx.hostEl.hasPointerCapture(e.pointerId)) {
        ctx.hostEl.releasePointerCapture(e.pointerId);
      }
      const end = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const rect = rectFromPoints(marquee.startSvg, end);
      // Only treat as a real marquee if the user actually dragged.
      if (rect.w >= MARQUEE_THRESHOLD || rect.h >= MARQUEE_THRESHOLD) {
        const store = useEditorStore.getState();
        const hit = hitsInRect(store.internal, store.diagram.annotations, rect);
        if (marquee.shiftKey) {
          // Shift-marquee toggles each hit object's membership, in both
          // channels.
          store.setSelection(
            toggleAll(marquee.baseSelection, hit.elements),
            toggleAll(marquee.baseAnnotations, hit.annotations),
          );
        } else {
          store.setSelection(hit.elements, hit.annotations);
        }
      }
      publishMarquee(null);
      marquee = null;
    }
  },

  onPointerCancel(e, ctx) {
    // Pinch-zoom hijack interrupted the gesture. Cleanly drop any in-flight
    // drag/marquee/wire/annotation state without committing — we don't want
    // to apply a move/marquee at the synthetic cancel coordinates.
    if (labelDrag && e.pointerId === labelDrag.pointerId) {
      const node = labelNode(ctx, labelDrag.id);
      if (node) node.removeAttribute('transform');
      if (ctx.hostEl.hasPointerCapture?.(e.pointerId)) {
        try {
          ctx.hostEl.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      labelDrag = null;
    }
    if (annDrag && e.pointerId === annDrag.pointerId) {
      previewDrop(ctx.hostEl, null);
      if (ctx.hostEl.hasPointerCapture?.(e.pointerId)) {
        try {
          ctx.hostEl.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      annDrag = null;
    }
    if (drag && e.pointerId === drag.pointerId) {
      publishGuides([]);
      publishInsertPreview(null);
      previewJoins([]);
      publishWireTarget(null);
      previewDrop(ctx.hostEl, null);
      if (ctx.hostEl.hasPointerCapture?.(e.pointerId)) {
        try {
          ctx.hostEl.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      drag = null;
    }
    if (wireDrag && e.pointerId === wireDrag.pointerId) {
      ctx.hostEl.classList.remove('tool-wire');
      const store = useEditorStore.getState();
      store.setWireFromTerminal(null);
      store.setWireDragFrom(null);
      store.setCursorSvg(null);
      publishWireTarget(null);
      wireDrag = null;
    }
    if (marquee && e.pointerId === marquee.pointerId) {
      if (ctx.hostEl.hasPointerCapture?.(e.pointerId)) {
        try {
          ctx.hostEl.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      publishMarquee(null);
      marquee = null;
    }
  },

  onDoubleClick(e, ctx) {
    const store = useEditorStore.getState();
    // Annotations use click-again-to-edit (see onPointerUp); a fast
    // double-click still lands there via its second press. We only handle the
    // cursor-precise table case here so a double-click opens the exact cell
    // under the pointer even before the annotation was selected.
    const annId = hitAnnotation(e.target);
    if (annId) {
      e.preventDefault();
      e.stopPropagation();
      const ann = store.diagram.annotations?.find((a) => a.id === annId);
      if (!ann) return;
      store.setSelectedAnnotation(annId);
      armEditCaret(annId, e.clientX, e.clientY);
      enterAnnotationEdit(store, ann, ctx.viewport.screenToSvg(e.clientX, e.clientY));
      return;
    }
    // Double-clicking the label itself is the same request as
    // double-clicking the device: rename it.
    const labelId = hitElementLabel(e.target);
    const id = labelId ?? hitElement(e.target);
    // A joint has no name to edit.
    if (id && !store.internal.junctions.has(id)) {
      e.preventDefault();
      e.stopPropagation();
      // For `RENAME_SELECTS` off: the caret goes under the pointer.
      if (labelId) armEditCaret(labelId, e.clientX, e.clientY);
      store.setEditingElement(id);
    }
  },

  onDeactivate(ctx) {
    if (drag || annDrag) {
      publishGuides([]);
      publishInsertPreview(null);
      previewJoins([]);
      publishWireTarget(null);
      previewDrop(ctx.hostEl, null);
    }
    drag = null;
    marquee = null;
    annDrag = null;
    labelDrag = null;
    if (wireDrag) {
      ctx.hostEl.classList.remove('tool-wire');
      const store = useEditorStore.getState();
      store.setWireFromTerminal(null);
      store.setWireDragFrom(null);
      store.setCursorSvg(null);
      publishWireTarget(null);
      wireDrag = null;
    }
    publishMarquee(null);
  },
};

/**
 * Arm a group move over the given selection; the release commits it as one
 * undo entry.
 * With `sheetId` the drag is a whole sheet — targets are what is drawn on it,
 * the commit is `moveSheet`, and an empty sheet still drags.
 * Returns false when there was nothing draggable to arm.
 */
function beginGroupDrag(
  e: PointerEvent,
  ctx: ToolContext,
  targets: ElementId[],
  annotationTargets: AnnotationId[],
  sheetId?: string,
): boolean {
  const store = useEditorStore.getState();
  const internal = store.internal;
  if (!sheetId && ENCLOSURE_CARRIES !== e.altKey) {
    const all = withCarried(store.diagram, internal, targets, annotationTargets);
    [targets, annotationTargets] = [all.elements, all.annotations];
  }
  const objects = [...new Set(targets)].filter(
    (id) => internal.buses.has(id) || internal.junctions.has(id) || internal.layout.has(id),
  );
  const known = new Set(store.diagram.annotations?.map((a) => a.id));
  const annotations = annotationTargets.filter((id) => known.has(id));
  if (!sheetId && objects.length === 0 && annotations.length === 0) return false;

  drag = {
    pointerId: e.pointerId,
    startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY),
    objects,
    annotations,
    ...(sheetId ? { sheetId } : {}),
    moved: false,
  };
  return true;
}

/**
 * Enter inline editing for an annotation the user activated (click-again or
 * double-click). Text opens its editor; a table opens the cell under `point`.
 * Rect / line carry no inline text body — their label/style live in the
 * property panel — so they stay selected without an editor.
 */
function enterAnnotationEdit(
  store: ReturnType<typeof useEditorStore.getState>,
  ann: Annotation,
  point: [number, number],
): void {
  const kind = annotationKind(ann);
  if (kind === 'table') {
    const cell = tableCellAt(ann as TableAnnotation, point);
    if (cell) {
      store.setEditingAnnotation(ann.id);
      store.setEditingCell(cell);
    }
  } else if (kind === 'text') {
    store.setEditingAnnotation(ann.id);
  }
}

function rectFromPoints(a: [number, number], b: [number, number]): MarqueeRect {
  const x = Math.min(a[0], b[0]);
  const y = Math.min(a[1], b[1]);
  const w = Math.abs(b[0] - a[0]);
  const h = Math.abs(b[1] - a[1]);
  return { x, y, w, h };
}

/** Flip each hit id's membership in `base` (shift-marquee semantics). */
function toggleAll<T>(base: readonly T[], hits: readonly T[]): T[] {
  const set = new Set(base);
  for (const id of hits) {
    if (set.has(id)) set.delete(id);
    else set.add(id);
  }
  return [...set];
}

function cssEscape(s: string): string {
  return s.replace(/(["\\])/g, '\\$1');
}
