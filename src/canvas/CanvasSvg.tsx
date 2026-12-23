/**
 * Top-level canvas SVG. Owns the pan/zoom viewport `<g>`, the static grid
 * background, and the active-tool dispatcher. Layers (wires, elements,
 * selection, terminals, previews) are children of the viewport so they
 * pan/zoom together.
 *
 * Z-order (back to front): grid → drawing sheets → buses → wires →
 * elements → selection → terminals → wire preview → place ghost. Sheets are
 * the bottom-most drawn layer: a frame sits under the drawing, never over it.
 */

import { useCallback, useEffect, useRef } from 'react';
import {
  AlignStartVertical,
  BoxSelect,
  Clipboard,
  Copy,
  CopyPlus,
  FlipHorizontal,
  Redo2,
  Replace,
  RotateCw,
  Scissors,
  Search,
  Trash2,
  Undo2,
  Unplug,
} from 'lucide-react';
import { useContextMenu, type ContextMenuEntry } from '../components/ContextMenu';
import { addContactItems } from '../components/contact-actions';
import { requestSheetDelete } from '../components/sheet-delete';
import { openChangeKind, openQuickInsert } from '../components/quick-insert-state';
import { arrangeItems } from '../components/arrange-items';
import { useT } from '../i18n';
import { hasContent } from '../model';
import { MOD, SHIFT } from '../lib/platform-keys';
import { arrangeable, useEditorStore, wiresOfNode, type ToolId } from '../store';
import { cutSelected, deleteSelected } from './delete-selection';
import { DELETE_CLOSES_WIRE, healSeries } from '../store/series';
import { isCoarsePointer } from '../hooks/use-media-query';
import { useRefitOnRotate } from './useRefitOnRotate';
import { setViewportApi } from './viewport-bus';
import { dropElement } from './drop-on-bus';
import { duplicateHere } from './duplicate';
import { pasteHere } from './paste';
import { selectAll } from './select-all';
import { AnnotationLayer } from './AnnotationLayer';
import { FreeAnnotationLayer } from './FreeAnnotationLayer';
import { AnnotationDraftPreview } from './AnnotationDraftPreview';
import { AnnotationHandles } from './AnnotationHandles';
import { BusHandles, RailGrips } from './BusHandles';
import { WireEndHandles, WireHandles } from './WireHandles';
import { BusLayer } from './BusLayer';
import { BusbarPreview } from './BusbarPreview';
import { JunctionLayer } from './JunctionLayer';
import { BusNameLayer, PinLabelLayer, SolderDotLayer } from './CircuitMarksLayer';
import { ElementLayer } from './ElementLayer';
import { MarqueeOverlay } from './MarqueeOverlay';
import { PlaceGhost } from './PlaceGhost';
import { InsertPreview } from './InsertPreview';
import { JoinLayer } from './JoinLayer';
import { FlashLayer } from './FlashLayer';
import { GuideLayer } from './GuideLayer';
import { SelectionOverlay } from './SelectionOverlay';
import { SheetLayer } from './SheetLayer';
import { cancelGesture, isDragging } from './gesture';
import { hitSheet } from './sheet-hit';
import { ElementScaleHandles } from './ElementScaleHandles';
import { HealthLayer } from './HealthLayer';
import { TerminalLayer } from './TerminalLayer';
import { WireLayer } from './WireLayer';
import { WirePreview } from './WirePreview';
import { hitAnnotation, hitElement, hitElementLabel, hitNode, hitWire } from './hit-test';
import { dispatchSyntheticPointerCancel } from './synthetic-pointer-cancel';
import { exitDrawingState } from './useKeyboardShortcuts';
import { useHoverHighlight } from './useHoverHighlight';
import { useTools } from './useTools';
import { useViewport } from './useViewport';
import { FULL_SIZE } from './full-size';
import { isInTextEntry } from '../lib/text-entry';

const DRAWING_TOOLS: ReadonlySet<ToolId> = new Set(['wire', 'busbar', 'junction', 'place']);


/**
 * Pick a world-space grid step (in snap units) so the rendered tile is at
 * least ~18 screen px. Steps are multiples of the snap step (10) along a
 * 1-2-5 series so every dot still lands on a snappable position.
 */
const GRID_STEPS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000];
const MIN_SCREEN_STEP = 18;
function pickGridStep(scale: number): number {
  for (const w of GRID_STEPS) {
    if (w * scale >= MIN_SCREEN_STEP) return w;
  }
  return GRID_STEPS[GRID_STEPS.length - 1];
}

/** Until the first fit, a frame or two after mounting. */
const START_VIEW = { tx: 0, ty: 0, scale: FULL_SIZE };

export function CanvasSvg() {
  const t = useT();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const groupRef = useRef<SVGGElement | null>(null);
  const gridPatternRef = useRef<SVGPatternElement | null>(null);
  const viewport = useViewport(hostRef, groupRef, START_VIEW);
  useTools(hostRef, viewport);
  useHoverHighlight(hostRef);
  useRefitOnRotate(hostRef, viewport);
  useEffect(() => {
    setViewportApi(viewport);
    return () => setViewportApi(null);
  }, [viewport]);
  // Dot grid: stays locked to world coordinates (so dots line up with snap
  // targets) but the *visible* spacing adapts to zoom. Picking a world-step
  // that's a multiple of the snap step (10) and large enough to render
  // ≥ MIN_SCREEN_STEP screen pixels keeps the grid readable from 0.1× to 8×
  // without dots either piling into a haze or growing into giant blobs.
  useEffect(() => {
    const sync = (vp: { tx: number; ty: number; scale: number }) => {
      const el = gridPatternRef.current;
      if (!el) return;
      const worldStep = pickGridStep(vp.scale);
      const screenStep = worldStep * vp.scale;
      el.setAttribute('width', String(screenStep));
      el.setAttribute('height', String(screenStep));
      el.setAttribute('patternTransform', `translate(${vp.tx} ${vp.ty})`);
    };
    sync(viewport.getViewport());
    return viewport.subscribe(sync);
  }, [viewport]);
  const contextMenu = useContextMenu();

  // Open the contextual menu at a screen point, hit-testing the given target
  // so the menu's selection-aware items (cut/copy/rotate/etc.) reflect what
  // the user is pointing at. Shared by mouse right-click and touch long-press.
  const openContextMenuAt = useCallback(
    (clientX: number, clientY: number, target: EventTarget | null) => {
      const store = useEditorStore.getState();
      if (store.readOnly) return; // view-only: no right-click / long-press menu
      const tool = store.activeTool;
      if (tool === 'wire' || tool === 'busbar' || tool === 'junction' || (tool === 'place' && store.placeKind)) {
        exitDrawingState();
        return;
      }
      const annotationId = hitAnnotation(target);
      // A right-click on the label is a right-click on its device — the label
      // is decoration derived from the element, not an object of its own.
      const elementId = annotationId
        ? null
        : (hitElementLabel(target) ?? hitElement(target));
      if (annotationId) {
        if (!store.selectedAnnotations.includes(annotationId)) {
          store.setSelectedAnnotation(annotationId);
        }
      } else if (elementId) {
        if (!store.selection.includes(elementId)) {
          store.setSelection([elementId]);
        }
      } else {
        // A wire: select the one under the pointer, as a left click does. A
        // potential picked beforehand (Alt-click) stays picked — the menu
        // names both the wire and the whole group either way.
        const nodeId = hitNode(target);
        if (nodeId && store.selectedNode !== nodeId) {
          store.setSelectedWire(hitWire(target));
        } else if (!nodeId) {
          // Right-click on a sheet's border / title block: select the sheet
          // so the menu's Delete removes it, same as the Delete key.
          const sheetId = hitSheet(target);
          if (sheetId && store.selectedSheet !== sheetId) store.setSelectedSheet(sheetId);
        }
      }

      const s = useEditorStore.getState();
      const hasElementSelection = s.selection.length > 0;
      const hasAnnotationSelection = s.selectedAnnotations.length > 0;
      // Cut/copy/delete cover both channels; rotate/mirror are element-only.
      const hasSelection = hasElementSelection || hasAnnotationSelection;
      const wireId = hasSelection || !hitNode(target) ? null : hitWire(target);
      // Every wire on the same potential: one busbar's worth of feeders.
      const groupId = wireId ? hitNode(target) : null;
      const groupSize = groupId ? wiresOfNode(s.diagram, s.internal, groupId).length : 0;
      const sheetSelected = s.selectedSheet;
      const hasClipboard = !!s.clipboard;
      const selectionIds = new Set(s.selection);
      const onEmptyCanvas =
        !annotationId && !elementId && !hitNode(target) && !hitSheet(target);
      const contactItems: ContextMenuEntry[] =
        s.selection.length === 1 ? addContactItems(t, s.selection[0]) : [];
      const hasMovedLabel = [...s.diagram.elements, ...(s.diagram.buses ?? [])].some(
        (e) => selectionIds.has(e.id) && e.labelOffset !== undefined,
      );
      const canAlign = arrangeable(s.diagram, s.internal, s.selection, s.selectedAnnotations).align;
      const soleDevice =
        s.selection.length === 1 && !hasAnnotationSelection && s.internal.elements.get(s.selection[0])?.libraryDef
          ? s.selection[0]
          : null;
      const inWire = hasElementSelection && healSeries(s.diagram, s.internal, selectionIds).wires.length > 0;
      const items: ContextMenuEntry[] = [
        {
          label: t('menu.undo'),
          shortcut: `${MOD}Z`,
          icon: Undo2,
          onSelect: () => useEditorStore.getState().undo(),
          disabled: s.past.length === 0,
        },
        {
          label: t('menu.redo'),
          shortcut: `${MOD}${SHIFT}Z`,
          icon: Redo2,
          onSelect: () => useEditorStore.getState().redo(),
          disabled: s.future.length === 0,
        },
        { type: 'separator' },
        {
          label: t('menu.cut'),
          shortcut: `${MOD}X`,
          icon: Scissors,
          onSelect: () => cutSelected(),
          disabled: !hasSelection,
        },
        {
          label: t('menu.copy'),
          shortcut: `${MOD}C`,
          icon: Copy,
          onSelect: () => useEditorStore.getState().copySelection(),
          disabled: !hasSelection,
        },
        {
          label: t('menu.paste'),
          shortcut: `${MOD}V`,
          icon: Clipboard,
          onSelect: () => pasteHere([clientX, clientY]),
          disabled: !hasClipboard,
        },
        {
          label: t('menu.duplicate'),
          shortcut: `${MOD}D`,
          icon: CopyPlus,
          onSelect: duplicateHere,
          disabled: !hasSelection,
        },
        { type: 'separator' },
        {
          label: t('menu.rotate'),
          shortcut: 'R',
          icon: RotateCw,
          onSelect: () => useEditorStore.getState().rotateSelection(90),
          disabled: !hasElementSelection,
        },
        {
          label: t('menu.mirror'),
          shortcut: 'M',
          icon: FlipHorizontal,
          onSelect: () => useEditorStore.getState().mirrorSelection(),
          disabled: !hasElementSelection,
        },
        ...(canAlign
          ? [
              {
                label: t('arrange.menu'),
                icon: AlignStartVertical,
                onSelect: () => contextMenu.open(clientX, clientY, arrangeItems(t)),
              },
            ]
          : []),
        ...(soleDevice
          ? [
              {
                label: t('kind.menu'),
                icon: Replace,
                onSelect: () => openChangeKind(soleDevice, clientX, clientY),
              },
            ]
          : []),
        {
          label: t('menu.resetLabel'),
          icon: Undo2,
          onSelect: () => useEditorStore.getState().resetSelectionLabelOffset(),
          disabled: !hasMovedLabel,
        },
        { type: 'separator' },
        // Another contact of the device under the cursor (circuit diagrams).
        ...(contactItems.length > 0
          ? [...contactItems, { type: 'separator' } as const]
          : []),
        // On empty canvas: search the library and drop the pick right here.
        ...(onEmptyCanvas
          ? [
              {
                label: t('menu.insertSymbol'),
                shortcut: '/',
                icon: Search,
                onSelect: () => openQuickInsert(clientX, clientY),
              },
              { type: 'separator' } as const,
            ]
          : []),
        {
          label: t('menu.selectAll'),
          shortcut: `${MOD}A`,
          icon: BoxSelect,
          onSelect: selectAll,
          disabled: !hasContent(s.diagram),
        },
        { type: 'separator' },
        {
          label: wireId ? t('menu.disconnect') : t('menu.delete'),
          shortcut: 'Del',
          icon: Trash2,
          destructive: true,
          onSelect: () => {
            const st = useEditorStore.getState();
            // `deleteSelection` covers the mixed set (elements + annotations)
            // in one undo entry. A selected sheet is its own channel
            // (selecting it cleared the others).
            if (sheetSelected) requestSheetDelete(sheetSelected, { x: clientX, y: clientY });
            else if (wireId) {
              st.setSelectedWire(wireId);
              st.deleteSelectedWire();
            }
            else deleteSelected();
          },
          disabled: !hasSelection && !wireId && !sheetSelected,
        },
        // What Delete does not do by itself (see `DELETE_CLOSES_WIRE`).
        ...(inWire
          ? [
              {
                label: t(DELETE_CLOSES_WIRE ? 'menu.deleteWithWire' : 'menu.deleteCloseWire'),
                shortcut: `${SHIFT}Del`,
                icon: Trash2,
                destructive: true,
                onSelect: () => deleteSelected({ closeWires: !DELETE_CLOSES_WIRE }),
              },
            ]
          : []),
        ...(groupId && groupSize > 1
          ? [
              {
                label: t('menu.disconnectAll', { n: groupSize }),
                icon: Unplug,
                destructive: true,
                onSelect: () => {
                  const st = useEditorStore.getState();
                  st.setSelectedNode(groupId);
                  st.deleteSelectedNode();
                },
              },
            ]
          : []),
      ];
      contextMenu.open(clientX, clientY, items);
    },
    [contextMenu, t],
  );

  // Long-press → context menu (touch-only equivalent of right-click). On
  // touch devices there is no right button, so we open the same menu after
  // the user holds a single finger still for ~700ms. The movement threshold
  // matches PanTool's tap threshold so a slow pan can't accidentally hover
  // long enough to fire the menu mid-drag. A second touch (pinch) cancels
  // via the synthetic pointercancel from useViewport.
  //
  // Listeners are native (not React-synthetic) so they fire deterministically
  // alongside the tool's native pointer handlers in `useTools`. React's
  // synthetic dispatch was racing with selection re-renders triggered by
  // PanTool's tap-to-select, occasionally dropping the pointerup that should
  // have cancelled the timer.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const LONG_PRESS_MS = 700;
    const LONG_PRESS_MOVE_PX = 4;
    let timer: number | undefined;
    let data: { pointerId: number; x: number; y: number; target: EventTarget | null } | null = null;
    const cancel = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      timer = undefined;
      data = null;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      cancel();
      // Long-press inside an open text editor is the platform's own text
      // selection / paste gesture, not the canvas menu.
      if (isInTextEntry(e.target)) return;
      data = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        target: e.target,
      };
      timer = window.setTimeout(() => {
        const d = data;
        data = null;
        timer = undefined;
        if (!d) return;
        // A drawing tool has no menu: there a long press only meant "leave the
        // tool", the touch twin of right-click. A finger held still is somebody
        // aiming, and on touch the tool strip has a Done button.
        if (isCoarsePointer() && DRAWING_TOOLS.has(useEditorStore.getState().activeTool)) return;
        // Cancel the active tool's in-progress gesture so the long-press
        // doesn't double as a drag commit when the user releases.
        dispatchSyntheticPointerCancel(host, d.pointerId);
        openContextMenuAt(d.x, d.y, d.target);
      }, LONG_PRESS_MS);
    };
    const onMove = (e: PointerEvent) => {
      if (!data || e.pointerId !== data.pointerId) return;
      const dx = e.clientX - data.x;
      const dy = e.clientY - data.y;
      if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_PX) cancel();
    };
    const onEnd = (e: PointerEvent) => {
      if (!data || e.pointerId !== data.pointerId) return;
      cancel();
    };
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', onEnd);
    host.addEventListener('pointercancel', onEnd);
    return () => {
      cancel();
      host.removeEventListener('pointerdown', onDown);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerup', onEnd);
      host.removeEventListener('pointercancel', onEnd);
    };
  }, [openContextMenuAt]);

  const onDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes('application/x-oneline-kind')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };

  const onDrop = (e: React.DragEvent) => {
    if (useEditorStore.getState().readOnly) return;
    const kind = e.dataTransfer.getData('application/x-oneline-kind');
    if (!kind) return;
    e.preventDefault();
    const pt = viewport.screenToSvg(e.clientX, e.clientY);
    dropElement(kind, pt);
    // What was picked before is not what the user has just placed: nothing is
    // armed now, and the library stays open for the next one.
    const { activeTool, setActiveTool } = useEditorStore.getState();
    if (activeTool === 'place') setActiveTool('place', { placeKind: null });
  };

  const onContextMenu = (e: React.MouseEvent) => {
    // Right-click in an open text editor keeps the native menu (paste…).
    if (isInTextEntry(e.target)) return;
    e.preventDefault();
    // The other button during a drag means "stop", as in any drawing program.
    if (isDragging()) {
      cancelGesture();
      return;
    }
    openContextMenuAt(e.clientX, e.clientY, e.target);
  };

  return (
    <div
      ref={hostRef}
      className="ole-canvas-root absolute inset-0 overflow-hidden"
      onDragOver={onDragOver}
      onDrop={onDrop}
      onContextMenu={onContextMenu}
    >
      <svg
        className="ole-canvas-svg block h-full w-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern
            ref={gridPatternRef}
            id="ole-grid-dots"
            width={20}
            height={20}
            patternUnits="userSpaceOnUse"
          >
            {/* Dot at the cell corner so every visible dot lands on a snap
                position (snap step = 10, pattern step = 20 → every dot is on
                a multiple-of-20 snap point). */}
            <circle cx={0} cy={0} r={2} fill="var(--canvas-grid-strong)" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ole-grid-dots)" />
        <g ref={groupRef} className="ole-viewport">
          <SheetLayer />
          <BusLayer />
          <WireLayer />
          <JunctionLayer />
          <SolderDotLayer />
          <ElementLayer />
          <AnnotationLayer />
          <PinLabelLayer />
          <BusNameLayer />
          <FreeAnnotationLayer />
          <SelectionOverlay />
          <RailGrips />
          <BusHandles />
          <WireHandles />
          <AnnotationHandles />
          <ElementScaleHandles />
          <HealthLayer />
          <TerminalLayer />
          <WireEndHandles />
          <WirePreview />
          <BusbarPreview />
          <AnnotationDraftPreview />
          <PlaceGhost />
          <InsertPreview />
          <JoinLayer />
          <FlashLayer />
          <GuideLayer />
          <MarqueeOverlay />
        </g>
      </svg>
    </div>
  );
}
