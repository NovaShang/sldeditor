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
 * Movement uses DOM-direct mutation (`setAttribute('transform')`) during
 * the drag and dispatches a single `moveElements` action on pointer-up.
 * This keeps the drag at 60fps even for diagrams that would otherwise
 * recompile on every pointermove.
 */

import { soleSelectedAnnotation, useEditorStore } from '../../store';
import type { ResolvedPlacement } from '../../compiler';
import {
  annotationKind,
  type Annotation,
  type AnnotationId,
  type Bus,
  type BusId,
  type ElementId,
  type JunctionId,
  type TableAnnotation,
  type WireEnd,
} from '../../model';
import { tableCellAt } from '../../lib/annotation-geom';
import { busNameBase, busNameBox, placeBusNames } from '../../lib/circuit-marks';
import { resolveLabelFontSize } from '../../lib/element-labels';
import { snap } from '../grid';
import {
  hitAnnotation,
  hitElement,
  hitElementLabel,
  hitNode,
  hitTerminal,
  hitWire,
} from '../hit-test';
import { hitsInRect } from '../marquee-hit';
import { enclosureContentIds, hitSheet, sheetContentIds } from '../sheet-hit';
import { publishMarquee, type MarqueeRect } from '../marquee-bus';
import {
  resolveDragTarget,
  toWireTarget,
  sameLanding,
  worldTolAt,
  elementUnder,
  junctionLanding,
  touchPinAt,
  type DragTarget,
} from '../wire-drag';
import { transformAttr } from '../transform-attr';
import { publishWireTarget } from '../wire-target-bus';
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
import { dropMoved, previewJoins } from '../join-feedback';
import { previewMoved, previewNewWire } from '../live-routes';
import { planTouchingPins } from '../../store/touching-pins';
import { endOwner } from '../../store/group-move';
import { isCircuitDiagram } from '../../model/diagram-type';
import type { Tool, ToolContext } from './types';
import { armEditCaret } from '../text-caret';

const MARQUEE_THRESHOLD = 3;
/** Screen px a rail press must travel before it pulls a wire, not a click. */
const RAIL_CLICK_PX = 4;
/** A finger press on a pin that moves no further than this is a tap. */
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
    if (
      !d.sheetId &&
      d.originals.size === 1 &&
      d.busOriginals.size === 0 &&
      d.junctionOriginals.size === 0 &&
      d.annotationOriginals.size === 0
    ) {
      const [id] = d.originals.keys();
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
  const scale = d.originals.get(d.loose)?.scale;
  return planInsertOnWire(lib, cursor, insertTol(), scale ? { scale } : {});
}

/** The offset of everything a drag carries that wires can hang on. */
function deltasOf(d: DragState, dx: number, dy: number): Map<ElementId, [number, number]> {
  return new Map(
    [...d.originals.keys(), ...d.busOriginals.keys(), ...d.junctionOriginals.keys()].map((id) => [id, [dx, dy]]),
  );
}

/** Where the dragged devices' pins would connect if dropped at this offset. */
function joinPoints(d: DragState, dx: number, dy: number): [number, number][] {
  if (d.originals.size === 0) return [];
  const { diagram, internal } = useEditorStore.getState();
  const layout = { ...(diagram.layout ?? {}) };
  for (const [id, p] of d.originals) {
    layout[id] = { ...p, at: [p.at[0] + dx, p.at[1] + dy] };
  }
  const dropped = [...d.originals.keys(), ...d.busOriginals.keys(), ...d.junctionOriginals.keys()];
  return planTouchingPins(internal, { ...diagram, layout }, dropped, {
    magnet: d.annotationOriginals.size === 0,
  }).touches.map((t) => t.at);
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
  const as = previewNewWire(useEditorStore.getState().diagram, { spec: { end: fromRef }, world: rail.world, ref: fromRef }, to.spec, path);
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
  /** Original placements of every dragged element. */
  originals: Map<ElementId, ResolvedPlacement>;
  /** Original `at` of every dragged bus. Buses live outside `internal.layout`
   *  so they need a separate map; preview translates the wrapper `<g>`. */
  busOriginals: Map<BusId, [number, number]>;
  /** Original world point of every dragged junction. Like buses, junctions
   *  live outside `internal.layout`; preview translates the wrapper `<g>`. */
  junctionOriginals: Map<JunctionId, [number, number]>;
  /** Original anchor of every dragged annotation (separate id namespace;
   *  preview translates the `[data-annotation-id]` wrapper `<g>`). */
  annotationOriginals: Map<AnnotationId, [number, number]>;
  /** Set when the drag is a whole sheet: the maps above then hold what is
   *  drawn on it (preview only) and the release commits `moveSheet`. */
  sheetId?: string;
  moved: boolean;
  /** The one device this drag carries when it is alone and unconnected —
   *  dropped on a wire, it goes in line. Undefined until first asked. */
  loose?: ElementId | null;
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
  /** Touch: the pin's device, selected when the press turns out to be a tap,
   *  and where the finger went down (screen px). */
  tap?: { selects: ElementId; client: [number, number] };
  /** Set when the wire is being pulled out of a circuit rail's body: the
   *  point pressed on the rail (where the tap goes) and the press in screen
   *  px (a release without real movement is a click — select the rail), and
   *  the rail's direction (the branch leaves it at right angles). */
  railPress?: { world: [number, number]; client: [number, number]; axis: 'x' | 'y' };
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

    // Element label block: checked first because it draws on top of the
    // canvas and is the only thing that can be under the cursor there. Grab
    // it and you move the text, not the device — which is the whole point of
    // the gesture (users park a long description clear of the wiring).
    const labelId = hitElementLabel(e.target);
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
        origin: el ? (el.labelOffset ?? [0, 0]) : busLabelOrigin(ctx, bus!),
        isBus: !!bus,
        moved: false,
      };
      return;
    }

    // Free annotation: takes priority over element / terminal because the
    // annotation can overlap them visually. Click selects + arms a drag; a
    // clean click on an *already-selected* annotation enters edit mode
    // (handled on pointer-up so a drag still moves instead of editing).
    const annId = hitAnnotation(e.target);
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
      // Alt-drag on an enclosure carries what is inside it. A plain drag
      // moves only the frame — fitting a box around a finished drawing must
      // never disturb the drawing — so carrying the contents is the opt-in.
      if (e.altKey && ann.type === 'enclosure') {
        store.setSelectedAnnotation(annId);
        const contents = enclosureContentIds(store.diagram, store.internal, ann);
        beginGroupDrag(e, ctx, contents.elements, [annId, ...contents.annotations]);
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

    // If the user clicked a terminal on a currently-selected element, start a
    // wire drag — same gesture as the wire tool, but available without
    // switching modes. The selection set is the gating affordance. We only
    // accept *direct* terminal hits (`data-terminal-id` ancestor); the
    // busbar-body fallback in `hitTerminal` is excluded so dragging the bus
    // body still moves the bus instead of starting a wire.
    const directTerm =
      e.target instanceof Element
        ? e.target.closest('[data-terminal-id]')?.getAttribute('data-terminal-id')
        : null;
    // A finger gets the pin of any device, selected or not, and need not hit
    // the dot itself (see `touchPinAt`).
    const touch = e.pointerType === 'touch';
    const termRef = touch
      ? touchPinAt(e.target, [e.clientX, e.clientY], ctx)
      : directTerm
        ? hitTerminal(e.target)
        : null;
    if (termRef) {
      const dot = termRef.indexOf('.');
      const elemId = dot > 0 ? termRef.slice(0, dot) : '';
      if (elemId && (touch || store.selection.includes(elemId))) {
        e.preventDefault();
        e.stopPropagation();
        if (
          e.target instanceof Element &&
          e.target.hasPointerCapture?.(e.pointerId)
        ) {
          e.target.releasePointerCapture(e.pointerId);
        }
        ctx.hostEl.classList.add('tool-wire');
        store.setWireFromTerminal(termRef);
        // Feed the same drag-origin the WireTool uses so WirePreview draws the
        // dashed rubber-band line from the terminal to the cursor. Without it
        // the user gets no hint that a wire is being created.
        const fromWorld = store.internal.terminals.get(
          termRef as `${string}.${string}`,
        )?.world;
        if (fromWorld) {
          store.setWireDragFrom({ spec: { end: termRef }, world: fromWorld, ref: termRef });
        }
        store.setCursorSvg(ctx.viewport.screenToSvg(e.clientX, e.clientY));
        wireDrag = { pointerId: e.pointerId, fromRef: termRef, ...(touch ? { tap: { selects: elemId, client: [e.clientX, e.clientY] } } : {}) };
        return;
      }
    }

    // Sheet border / title block. Sheets are the bottom-most layer, so this
    // is only the target when nothing drawn is on top of that spot. Sheet
    // selection is single: shift does not extend it (a sheet is a page, not
    // an object to group with devices).
    const sheetId = hitSheet(e.target);
    if (sheetId) {
      e.preventDefault();
      e.stopPropagation();
      const sheet = store.diagram.sheets?.find((sh) => sh.id === sheetId);
      if (!sheet) return;
      store.setSelectedSheet(sheetId);
      const contents = sheetContentIds(store.diagram, store.internal, sheet);
      beginGroupDrag(e, ctx, contents.elements, contents.annotations, sheetId);
      return;
    }

    let id = hitElement(e.target);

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

    // Circuit diagrams: pull a wire straight out of a supply rail. Pressing
    // a rail that isn't selected starts a branch from the pressed point (a
    // click without moving selects it); a selected rail drags as before, so
    // rails can still be moved.
    if (
      !e.shiftKey &&
      store.internal.buses.has(id) &&
      isCircuitDiagram(store.diagram) &&
      !store.selection.includes(id)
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
            client: [e.clientX, e.clientY],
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
    // Defer pointer capture until the user actually starts moving (in
    // onPointerMove) — capturing on pointerdown can interfere with the
    // browser synthesizing `dblclick` from a click pair on the same target.
    e.preventDefault();
  },

  onPointerMove(e, ctx) {
    if (labelDrag && e.pointerId === labelDrag.pointerId) {
      const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const dx = snap(cur[0] - labelDrag.startSvg[0]);
      const dy = snap(cur[1] - labelDrag.startSvg[1]);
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
      const dx = snap(cur[0] - annDrag.startSvg[0]);
      const dy = snap(cur[1] - annDrag.startSvg[1]);
      if (!annDrag.moved && (dx !== 0 || dy !== 0)) {
        annDrag.moved = true;
        if (!ctx.hostEl.hasPointerCapture(e.pointerId)) {
          ctx.hostEl.setPointerCapture(e.pointerId);
        }
      }
      // DOM-direct preview: update the wrapper group's transform so the
      // drag stays smooth. The store mutation lands once on pointerup.
      const node = ctx.hostEl.querySelector<SVGGElement>(
        `[data-annotation-id="${cssEscape(annDrag.id)}"]`,
      );
      if (node) node.setAttribute('transform', `translate(${dx} ${dy})`);
      return;
    }

    if (wireDrag && e.pointerId === wireDrag.pointerId) {
      const cursor = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      useEditorStore.getState().setCursorSvg(cursor);
      // Pointer capture would pin `e.target` to the origin terminal — sample
      // what's actually under the cursor. Same resolution as the WireTool, so a
      // drop on empty space previews a junction and a wire previews a tap.
      const under = elementUnder(e.clientX, e.clientY);
      const to = resolveDragTarget(under, cursor, worldTolAt(ctx, e.clientX, e.clientY));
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
        if (!ctx.hostEl.hasPointerCapture(e.pointerId)) {
          ctx.hostEl.setPointerCapture(e.pointerId);
        }
      }

      for (const [id, orig] of drag.originals) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-element-id="${cssEscape(id)}"]`,
        );
        if (!node) continue;
        const next: ResolvedPlacement = {
          ...orig,
          at: [orig.at[0] + dx, orig.at[1] + dy],
        };
        node.setAttribute('transform', transformAttr(next));
      }
      // Buses: wrapper g has no baseline transform (geometry is baked into
      // child line/rect coords), so a translate on the wrapper previews the
      // drop position without recomputing geometry.
      for (const id of drag.busOriginals.keys()) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-element-id="${cssEscape(id)}"]`,
        );
        if (!node) continue;
        node.setAttribute('transform', `translate(${dx} ${dy})`);
      }
      // Junctions: same wrapper-translate preview as buses.
      for (const id of drag.junctionOriginals.keys()) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-element-id="${cssEscape(id)}"]`,
        );
        if (!node) continue;
        node.setAttribute('transform', `translate(${dx} ${dy})`);
      }
      // Annotations: same wrapper-translate preview, keyed by annotation id.
      for (const id of drag.annotationOriginals.keys()) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-annotation-id="${cssEscape(id)}"]`,
        );
        if (!node) continue;
        node.setAttribute('transform', `translate(${dx} ${dy})`);
      }
      // The frame itself: its geometry is baked into child coords, so the
      // wrapper translate previews it like a bus.
      const sheetNode = sheetGroup(ctx, drag.sheetId);
      if (sheetNode) sheetNode.setAttribute('transform', `translate(${dx} ${dy})`);
      // A loose device over a wire: light up the conductor(s) it would cut.
      // Otherwise ring the pins that would connect if it were let go here.
      if (drag.moved) {
        const inLine = inLinePlan(drag, cur);
        publishInsertPreview(inLine);
        previewJoins(inLine || drag.sheetId ? [] : joinPoints(drag, dx, dy));
        previewMoved(inLine ? null : deltasOf(drag, dx, dy));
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
      const dx = snap(cur[0] - labelDrag.startSvg[0]);
      const dy = snap(cur[1] - labelDrag.startSvg[1]);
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
      const dx = snap(cur[0] - annDrag.startSvg[0]);
      const dy = snap(cur[1] - annDrag.startSvg[1]);
      const node = ctx.hostEl.querySelector<SVGGElement>(
        `[data-annotation-id="${cssEscape(annDrag.id)}"]`,
      );
      // Reset the preview transform — store update will repaint at the new at.
      if (node) node.removeAttribute('transform');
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
      wireDrag = null;
      ctx.hostEl.classList.remove('tool-wire');
      store.setWireFromTerminal(null);
      store.setWireDragFrom(null);
      store.setCursorSvg(null);
      publishWireTarget(null);
      // A finger that has not moved is a tap, whatever lies closest to it: the
      // press reaches further than the release, so resolving it again could
      // land on the bus the device hangs from and draw a wire.
      if (tap && Math.hypot(e.clientX - tap.client[0], e.clientY - tap.client[1]) <= TAP_PX) {
        store.setSelection([tap.selects]);
        return;
      }
      // Same engine as the WireTool: the release resolves to a connectable, a
      // tap on an existing wire, or empty space (which mints a junction = a
      // free end). One `connectWire` dispatch = one undo entry.
      const cursor = ctx.viewport.screenToSvg(e.clientX, e.clientY);
      const under =
        elementUnder(e.clientX, e.clientY) ?? (e.target instanceof Element ? e.target : null);
      const to = resolveDragTarget(under, cursor, worldTolAt(ctx, e.clientX, e.clientY));
      const fromTarget: DragTarget = {
        spec: { end: from },
        world: [0, 0],
        ref: from,
        isBus: false,
        create: false,
      };
      const rail = railPress;
      if (rail) {
        const moved = Math.hypot(e.clientX - rail.client[0], e.clientY - rail.client[1]);
        if (moved < RAIL_CLICK_PX || sameLanding(fromTarget, to)) {
          store.setSelection([from]);
          return;
        }
        const before = store.diagram;
        store.connectWire({ end: from }, to.spec, {
          path: branchRoute(rail, from, to),
        });
        if (useEditorStore.getState().diagram !== before) emitGesture('rail_branch');
        return;
      }
      if (sameLanding(fromTarget, to)) {
        if (tap) store.setSelection([tap.selects]);
        return;
      }
      store.connectWire({ end: from }, to.spec);
      return;
    }

    if (drag && e.pointerId === drag.pointerId) {
      if (ctx.hostEl.hasPointerCapture(e.pointerId)) {
        ctx.hostEl.releasePointerCapture(e.pointerId);
      }
      if (drag.moved) {
        const cur = ctx.viewport.screenToSvg(e.clientX, e.clientY);
        const dx = snap(cur[0] - drag.startSvg[0]);
        const dy = snap(cur[1] - drag.startSvg[1]);
        // A lone junction (a free wire end) dropped on a pin, bus or another
        // joint connects there instead of just parking on top of it.
        const soloJunction =
          !drag.sheetId &&
          drag.junctionOriginals.size === 1 &&
          drag.originals.size === 0 &&
          drag.busOriginals.size === 0 &&
          drag.annotationOriginals.size === 0
            ? [...drag.junctionOriginals][0]
            : null;
        const landing = soloJunction
          ? junctionLanding(
              soloJunction[0],
              [
                soloJunction[1][0] + cur[0] - drag.startSvg[0],
                soloJunction[1][1] + cur[1] - drag.startSvg[1],
              ],
              worldTolAt(ctx, e.clientX, e.clientY),
            )
          : null;
        const inLine = inLinePlan(drag, cur);
        publishInsertPreview(null);
        previewJoins([]);
        if (inLine && drag.loose) {
          const id = drag.loose;
          const store = useEditorStore.getState();
          const m = store.internal;
          store.dispatch((d) => applyInsert(d, m, id, inLine));
          emitGesture('insert_on_wire');
        } else if (soloJunction && landing) {
          useEditorStore.getState().mergeJunctionInto(soloJunction[0], landing);
        } else if (drag.sheetId) {
          // The store re-derives the sheet's contents itself; the preview
          // above only showed them.
          if (dx !== 0 || dy !== 0) useEditorStore.getState().moveSheet(drag.sheetId, dx, dy);
          // Re-sync every previewed device from the committed layout rather
          // than trusting React to: an element the store did NOT move keeps
          // an unchanged `transform` prop, so React would never overwrite the
          // preview and it would sit at a position the model doesn't have.
          const layout = useEditorStore.getState().internal.layout;
          for (const id of drag.originals.keys()) {
            const node = ctx.hostEl.querySelector<SVGGElement>(
              `[data-element-id="${cssEscape(id)}"]`,
            );
            const p = layout.get(id);
            if (node && p) node.setAttribute('transform', transformAttr(p));
          }
        } else if (dx !== 0 || dy !== 0) {
          const deltas = deltasOf(drag, dx, dy);
          const annDeltas = new Map<AnnotationId, [number, number]>();
          for (const id of drag.annotationOriginals.keys()) {
            annDeltas.set(id, [dx, dy]);
          }
          dropMoved(deltas, annDeltas);
        }
        previewMoved(null);
        // Clear bus / junction preview transforms — the store update repaints.
        for (const id of drag.busOriginals.keys()) {
          const node = ctx.hostEl.querySelector<SVGGElement>(
            `[data-element-id="${cssEscape(id)}"]`,
          );
          if (node) node.removeAttribute('transform');
        }
        for (const id of drag.junctionOriginals.keys()) {
          const node = ctx.hostEl.querySelector<SVGGElement>(
            `[data-element-id="${cssEscape(id)}"]`,
          );
          if (node) node.removeAttribute('transform');
        }
        for (const id of drag.annotationOriginals.keys()) {
          const node = ctx.hostEl.querySelector<SVGGElement>(
            `[data-annotation-id="${cssEscape(id)}"]`,
          );
          if (node) node.removeAttribute('transform');
        }
        sheetGroup(ctx, drag.sheetId)?.removeAttribute('transform');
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
      const node = ctx.hostEl.querySelector<SVGGElement>(
        `[data-annotation-id="${cssEscape(annDrag.id)}"]`,
      );
      if (node) node.removeAttribute('transform');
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
      publishInsertPreview(null);
      previewJoins([]);
      previewMoved(null);
      // Reset the live preview transforms so the elements snap back to
      // their pre-drag placements (the store wasn't mutated yet).
      for (const [id, orig] of drag.originals) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-element-id="${cssEscape(id)}"]`,
        );
        if (!node) continue;
        node.setAttribute('transform', transformAttr(orig));
      }
      for (const id of drag.busOriginals.keys()) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-element-id="${cssEscape(id)}"]`,
        );
        if (node) node.removeAttribute('transform');
      }
      for (const id of drag.junctionOriginals.keys()) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-element-id="${cssEscape(id)}"]`,
        );
        if (node) node.removeAttribute('transform');
      }
      for (const id of drag.annotationOriginals.keys()) {
        const node = ctx.hostEl.querySelector<SVGGElement>(
          `[data-annotation-id="${cssEscape(id)}"]`,
        );
        if (node) node.removeAttribute('transform');
      }
      sheetGroup(ctx, drag.sheetId)?.removeAttribute('transform');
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
      // On the label the caret goes under the pointer; from the device body
      // there is no text under it, so the caret goes to the end.
      if (labelId) armEditCaret(labelId, e.clientX, e.clientY);
      store.setEditingElement(id);
    }
  },

  onDeactivate(ctx) {
    if (drag) {
      previewJoins([]);
      previewMoved(null);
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
 * Arm a group move over the given selection. Snapshots every dragged object's
 * original geometry so pointermove can preview with DOM transforms and
 * pointerup can commit one `moveElements` dispatch (= one undo entry).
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
  const originals = new Map<ElementId, ResolvedPlacement>();
  const busOriginals = new Map<BusId, [number, number]>();
  const junctionOriginals = new Map<JunctionId, [number, number]>();
  const annotationOriginals = new Map<AnnotationId, [number, number]>();
  for (const tid of targets) {
    const rb = internal.buses.get(tid);
    if (rb) {
      busOriginals.set(tid, [rb.geometry.at[0], rb.geometry.at[1]]);
      continue;
    }
    const rj = internal.junctions.get(tid);
    if (rj) {
      junctionOriginals.set(tid, [rj.world[0], rj.world[1]]);
      continue;
    }
    const p = internal.layout.get(tid);
    if (p) originals.set(tid, { ...p });
  }
  const annotations = store.diagram.annotations ?? [];
  for (const aid of annotationTargets) {
    const ann = annotations.find((a) => a.id === aid);
    if (ann) annotationOriginals.set(aid, [ann.at[0], ann.at[1]]);
  }
  if (
    !sheetId &&
    originals.size === 0 &&
    busOriginals.size === 0 &&
    junctionOriginals.size === 0 &&
    annotationOriginals.size === 0
  ) {
    return false;
  }

  drag = {
    pointerId: e.pointerId,
    startSvg: ctx.viewport.screenToSvg(e.clientX, e.clientY),
    originals,
    busOriginals,
    junctionOriginals,
    annotationOriginals,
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

/** A sheet's wrapper group (SheetLayer), for the drag preview. */
function sheetGroup(ctx: ToolContext, sheetId: string | undefined): SVGGElement | null {
  if (!sheetId) return null;
  return ctx.hostEl.querySelector<SVGGElement>(`[data-sheet-id="${cssEscape(sheetId)}"]`);
}

function cssEscape(s: string): string {
  return s.replace(/(["\\])/g, '\\$1');
}
