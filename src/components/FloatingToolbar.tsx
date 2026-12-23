import { Fragment, useContext, useRef, useState } from 'react';
import {
  Cable,
  Circle,
  CircleDot,
  Clipboard,
  Copy,
  Equal,
  Group,
  Hand,
  Hash,
  LayoutGrid,
  ListTree,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Redo2,
  Scissors,
  ChevronDown,
  Shapes,
  Slash,
  Square,
  Table,
  Type,
  Undo2,
  Wand2,
} from 'lucide-react';
import { Tooltip } from './ui/tooltip';
import { UpwardPopover } from './ui/upward-popover';
import {
  barAtLeast,
  barCenter,
  DenseSlotContext,
  denseBarFit,
  useBottomBar,
  useReportBarWidth,
} from '../hooks/bottom-bar';
import { atLeast, useEditorTier } from '../hooks/editor-tier';
import { usePanels } from '../hooks/use-panels';
import { useHostActions } from '../hooks/use-host-actions';
import { cutSelected } from '../canvas/delete-selection';
import { fitToContentSoon } from '../canvas/fit-to-content';
import { pasteHere } from '../canvas/paste';
import { revealSoon } from '../canvas/reveal';
import { useNotice } from '../hooks/use-notice';
import { useT, type LocaleKey } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { touchKey } from '../i18n/touch-terms';
import { useCoarsePointer, usePhoneLandscape } from '../hooks/use-media-query';
import { cn } from '../lib/utils';
import { annotationKind, isCircuitDiagram } from '../model';
import { soleSelectedAnnotation, useEditorStore, type ToolId } from '../store';
import { finishDrawingOnPhone } from '../canvas/touch';
import { TouchToolStrip, TouchUndo } from './TouchToolStrip';
import { usePhoneInspector, useInspectorWaits } from './inspector-sheet';
import { useInspectorSubject } from './inspector-subject';
import { InspectorPeek } from './InspectorPeek';
import { TouchFit, ViewMenuButton } from './ViewToolbar';

interface ToolDef {
  id: string;
  labelKey: LocaleKey;
  hotkey: string;
  descriptionKey: LocaleKey;
  icon: React.ComponentType<{ className?: string }>;
  /** Render a divider after this tool (visually groups the toolbar). */
  groupBreakAfter?: boolean;
  /** Tool action: switch active tool (with optional placeKind preset). */
  switchTo: ToolId;
  /**
   * `undefined` = keep current placeKind; `null` = clear; string = preset.
   */
  presetPlaceKind?: string | null;
  /** Icon-only render (label still goes to aria-label / tooltip). */
  iconOnly?: boolean;
  /**
   * Part of the free-drawing cluster, which collapses behind one button.
   * These five are the only tools that draw decoration rather than electrical
   * model, they are used far less often than the model tools, and laid out
   * flat they were half the bar.
   */
  drawing?: boolean;
}

const TOOLS: ToolDef[] = [
  {
    id: 'select',
    labelKey: 'tool.select',
    hotkey: 'V',
    descriptionKey: 'tool.selectHint',
    icon: MousePointer2,
    switchTo: 'select',
    iconOnly: true,
  },
  {
    id: 'pan',
    labelKey: 'tool.pan',
    hotkey: 'H',
    descriptionKey: 'tool.panHint',
    icon: Hand,
    switchTo: 'pan',
    groupBreakAfter: true,
    iconOnly: true,
  },
  {
    id: 'busbar',
    labelKey: 'tool.bus',
    hotkey: 'B',
    descriptionKey: 'tool.busHint',
    icon: Minus,
    switchTo: 'busbar',
  },
  {
    id: 'junction',
    labelKey: 'tool.junction',
    hotkey: 'J',
    descriptionKey: 'tool.junctionHint',
    icon: CircleDot,
    switchTo: 'junction',
    iconOnly: true,
  },
  {
    id: 'place',
    labelKey: 'tool.place',
    hotkey: 'P',
    descriptionKey: 'tool.placeHint',
    icon: Shapes,
    switchTo: 'place',
  },
  {
    id: 'wire',
    labelKey: 'tool.wire',
    hotkey: 'W',
    descriptionKey: 'tool.wireHint',
    icon: Cable,
    switchTo: 'wire',
    groupBreakAfter: true,
  },
  // Annotation cluster — decoration over the electrical model.
  {
    id: 'text',
    labelKey: 'tool.text',
    hotkey: 'T',
    descriptionKey: 'tool.textHint',
    icon: Type,
    switchTo: 'text',
    iconOnly: true,
    drawing: true,
  },
  {
    id: 'rect',
    labelKey: 'tool.rect',
    hotkey: 'F',
    descriptionKey: 'tool.rectHint',
    icon: Square,
    switchTo: 'rect',
    iconOnly: true,
    drawing: true,
  },
  {
    id: 'enclosure',
    labelKey: 'tool.enclosure',
    hotkey: 'E',
    descriptionKey: 'tool.enclosureHint',
    icon: Group,
    switchTo: 'enclosure',
    iconOnly: true,
    drawing: true,
  },
  {
    id: 'ellipse',
    labelKey: 'tool.ellipse',
    hotkey: 'O',
    descriptionKey: 'tool.ellipseHint',
    icon: Circle,
    switchTo: 'ellipse',
    iconOnly: true,
    drawing: true,
  },
  {
    id: 'line',
    labelKey: 'tool.line',
    hotkey: 'L',
    descriptionKey: 'tool.lineHint',
    icon: Slash,
    switchTo: 'line',
    iconOnly: true,
    drawing: true,
  },
  {
    id: 'table',
    labelKey: 'tool.table',
    hotkey: 'D',
    descriptionKey: 'tool.tableHint',
    icon: Table,
    switchTo: 'table',
    iconOnly: true,
    drawing: true,
  },
];

/** The free-drawing cluster, in menu order. */
const DRAWING_TOOLS = TOOLS.filter((d) => d.drawing);
/** What the landscape property column takes at the end edge, px. */
const SIDE_PANEL_ROOM = 236;
/** The undo button beside the bar, with its gap, px. */
const SIDE_UNDO_ROOM = 52;
/** Everything that stays on the bar itself. */
const BAR_TOOLS = TOOLS.filter((d) => !d.drawing);

/**
 * How a bar tool presents itself in this drawing type. On a circuit diagram
 * the busbar tool is the Rail tool — same gesture, same `Bus`, but its own
 * name, hint and icon (two rails: L over N, +24V over 0V); the wire and place
 * hints say "rail" there too (see `i18n/circuit-terms`).
 */
function presentTool(def: ToolDef, circuit: boolean): ToolDef {
  const labelKey = termKey(def.labelKey, circuit);
  const descriptionKey = termKey(def.descriptionKey, circuit);
  const icon = circuit && def.id === 'busbar' ? Equal : def.icon;
  if (labelKey === def.labelKey && descriptionKey === def.descriptionKey && icon === def.icon) {
    return def;
  }
  return { ...def, labelKey, descriptionKey, icon };
}

/** The tools on the bar, in order, as this drawing type shows them. */
function barTools(circuit: boolean, unified: boolean): ToolDef[] {
  return BAR_TOOLS.filter((def) => !(unified && def.id === 'select')).map((def) =>
    presentTool(def, circuit),
  );
}

/**
 * Short usage hint shown above the toolbar for whichever tool is active.
 * Keeps users oriented without forcing them to discover a tooltip — most
 * tools have a non-obvious gesture and the hint paid off in usability tests.
 */
function ToolHint() {
  const t = useT();
  const active = useEditorStore((s) => s.activeTool);
  const placeKind = useEditorStore((s) => s.placeKind);
  const placeFrom = useEditorStore((s) => s.placeFromTerminal);
  const wireFrom = useEditorStore((s) => s.wireDragFrom);
  const busbarStart = useEditorStore((s) => s.busbarDrawStart);
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  // Rails, not buses, on a circuit diagram (see `i18n/circuit-terms`).
  // Touch wording on a coarse pointer (see `i18n/touch-terms`).
  const coarse = useCoarsePointer();
  const tk = (key: LocaleKey) => t(touchKey(key, coarse));
  const tt = (key: LocaleKey) => tk(termKey(key, circuit));
  const hasSelection = useEditorStore(
    (s) => s.selection.length > 0 || s.selectedNode != null,
  );
  const editingAnnotation = useEditorStore((s) => s.editingAnnotation);
  const editingCell = useEditorStore((s) => s.editingCell);
  const annSelKind = useEditorStore((s) => {
    // Only a solo annotation gets the "click again to edit" hint — a mixed
    // selection falls through to the generic selection hint.
    const id = soleSelectedAnnotation(s);
    if (!id) return null;
    const a = s.diagram.annotations?.find((x) => x.id === id);
    return a ? annotationKind(a) : null;
  });

  // Editing an annotation overrides the tool hint: say which keys finish it.
  if (editingAnnotation) {
    return (
      <div className="ole-glass pointer-events-none rounded-2xl border border-border px-3 py-1 text-center text-xs text-muted-foreground shadow-sm">
        <span>{tk(editingCell ? 'mode.cellEditing' : 'mode.annEditing')}</span>
      </div>
    );
  }

  let text: string | null = null;
  let cancelHint = false;
  switch (active) {
    case 'select':
      if (annSelKind) {
        // A free annotation is selected — tell the user it's editable.
        text =
          annSelKind === 'table'
            ? t('mode.annTableSel')
            : annSelKind === 'text'
              ? t('mode.annTextSel')
              : annSelKind === 'enclosure'
                ? t('mode.annEnclosureSel')
                : t('mode.annShapeSel');
        cancelHint = true;
        break;
      }
      text = hasSelection
        ? tk('mode.selectWithSel')
        : tk('mode.selectEmpty');
      if (hasSelection) cancelHint = true;
      break;
    case 'pan':
      text = tk('mode.pan');
      break;
    case 'wire':
      text = wireFrom ? tt('mode.wireDragging') : t('mode.wireInit');
      cancelHint = true;
      break;
    case 'busbar':
      text = busbarStart ? tt('mode.busDragging') : tt('mode.busInit');
      cancelHint = true;
      break;
    case 'junction':
      text = tk('mode.junction');
      cancelHint = true;
      break;
    case 'place':
      if (!placeKind) text = tk('mode.placeNoKind');
      else if (placeFrom) text = t('mode.placeFromTerm');
      else text = tt('mode.placeNormal');
      cancelHint = true;
      break;
    case 'text':
      text = tk('mode.text');
      cancelHint = true;
      break;
    case 'rect':
      text = t('mode.rect');
      cancelHint = true;
      break;
    case 'ellipse':
      text = t('mode.ellipse');
      cancelHint = true;
      break;
    case 'enclosure':
      text = t('mode.enclosure');
      cancelHint = true;
      break;
    case 'line':
      text = t('mode.line');
      cancelHint = true;
      break;
    case 'table':
      text = t('mode.table');
      cancelHint = true;
      break;
  }
  if (!text) return null;
  // In select mode right-click opens the context menu rather than cancelling,
  // so only Esc clears the selection. In drawing tools right-click also cancels.
  const cancelText = active === 'select' ? tk('mode.escSelect') : tk('mode.escOther');
  return (
    <div className="ole-glass pointer-events-none rounded-2xl border border-border px-3 py-1 text-center text-xs text-muted-foreground shadow-sm">
      <span>{text}</span>
      {cancelHint && <span className="text-muted-foreground/70"> · {cancelText}</span>}
    </div>
  );
}

export function FloatingToolbar() {
  const t = useT();
  const active = useEditorStore((s) => s.activeTool);
  const placeKind = useEditorStore((s) => s.placeKind);
  const setTool = useEditorStore((s) => s.setActiveTool);
  const past = useEditorStore((s) => s.past.length);
  const future = useEditorStore((s) => s.future.length);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const { mode, width, widths } = useBottomBar();
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const notice = useNotice((s) => s.text);
  const barRef = useRef<HTMLDivElement>(null);
  useReportBarWidth('bar', barRef);
  // How collapsed the bottom row is comes from measured widths (see
  // hooks/bottom-bar): labels go before this bar would touch the outline tab
  // or the view toolbar, in any language.
  const forceIconOnly = barAtLeast(mode, 'tight');
  const showHint = !barAtLeast(mode, 'dense');
  // Unified layout (`dense`, phones and very narrow editors): the outline tab
  // and the view toolbar disappear and their entry points are embedded
  // directly into this pill as a tab-bar-style row, so the whole bottom
  // chrome stays on a single visual row. The [Undo/Redo/Layout] group also
  // collapses into one overflow button to keep the bar narrow. Select and the
  // annotation cluster are dropped from the main bar — Pan is the default on
  // touch and absorbs single-tap selection (see PanTool), and annotation
  // drawing is rare enough on a phone to hide.
  const unifiedBar = barAtLeast(mode, 'dense');
  // A circuit diagram keeps the busbar tool, presented as the Rail tool.
  const barToolList = barTools(circuit, unifiedBar);
  // The unified bar never scrolls and never spills past the editor's edges:
  // on a narrow phone the outline toggle and then the Junction tool fold into
  // More, then the buttons narrow, then the labels go (see `denseBarFit`).
  // Its items: outline + tools + Draw + More + View.
  // On a phone's side it stops short of the property column (w-56 + margins),
  // whether or not that is open: a bar that moves is a bar one misses.
  const landscape = usePhoneLandscape();
  const coarse = useCoarsePointer();
  // The library is a full-canvas picker here, gone once a symbol is picked
  // (see LibraryPopover); elsewhere it stays docked beside the canvas.
  const tier = useEditorTier();
  const picker = atLeast(tier, 'dense') || landscape;
  const barRoom = width != null && landscape ? width - SIDE_PANEL_ROOM - SIDE_UNDO_ROOM : width;
  const dense = denseBarFit(barToolList.length + 4, unifiedBar ? barRoom : null);
  const foldOutline = unifiedBar && dense.fold >= 1;
  const foldedTool = unifiedBar && dense.fold >= 2
    ? (barToolList.find((d) => d.id === 'junction') ?? null)
    : null;
  const visibleTools = foldedTool
    ? barToolList.filter((d) => d !== foldedTool)
    : barToolList;
  // Centred in the editor when that clears both side pieces, otherwise slid
  // towards the roomier side.
  const center = width == null || unifiedBar ? null : barCenter(widths, width);

  // Wire and Place stay in hand on touch; the strip says so and is the way out.
  const strip = coarse && (active === 'wire' || (active === 'place' && placeKind != null));

  const isToolActive = (def: ToolDef): boolean => active === def.switchTo;

  // While the pointer is over the toolbar, per-button tooltips appear in the
  // same band as the hint bar and the two translucent panels collide. Fade
  // the hint out on hover (its layout space is preserved via opacity so the
  // bar doesn't jump) — you see the hint at rest, the tooltip on hover.
  const [barHover, setBarHover] = useState(false);

  const bottom = '0.75rem + var(--ole-bottom-inset, 0px) + var(--ole-safe-bottom, 0px)';

  // Only the bar itself takes the pointer. The column around it (the hint
  // pill, the gap, the width the hint adds beside the bar) sits over the
  // canvas, and a wire dragged onto a pin underneath must land on the pin.
  return (
    <>
    {!notice && showHint && !strip && <HintLine bottom={bottom} hidden={barHover} library={active === 'place'} />}
    <div
      // Hosts key "fold my floating buttons into ⋯" on this (see
      // `OneLineEditorProps.menuItems`).
      data-ole-unified-bar={unifiedBar ? '' : undefined}
      className={cn(
        // `center` is measured from the START edge (the outline tab's side),
        // so under `dir=rtl` it is an offset from the right and the
        // half-width shift that centres the bar on it flips sign.
        // While one of its menus is open the bar rises to z-50: on a short
        // phone screen a menu can reach the top edge, and a transient menu
        // must not slide under the host's floating top bar (same reasoning
        // as ViewToolbarExpanded's z-50).
        'pointer-events-none absolute z-20 has-[.ole-upward-popover]:z-50 flex w-max gap-1.5',
        landscape ? 'flex-row items-end' : 'flex-col items-center',
        !landscape && '-translate-x-1/2 rtl:translate-x-1/2',
        center == null && !landscape && 'start-1/2',
      )}
      style={{
        bottom: `calc(${bottom})`,
        insetInlineStart: landscape
          ? 'calc(0.75rem + var(--ole-edge-start))'
          : center == null
            ? undefined
            : center,
      }}
    >
      {notice && (
        // A result notice wins over the tool hint, at every width.
        <div
          role="status"
          className={cn(
            'ole-glass pointer-events-none flex max-w-[calc(100vw-1.5rem)] items-center rounded-2xl border border-border px-3 py-1 text-center text-xs text-foreground shadow-sm',
            landscape && 'absolute bottom-full start-0 mb-1.5',
          )}
        >
          {notice}
        </div>
      )}
      {!landscape && <BarLine strip={strip} picker={picker} unified={unifiedBar} />}
      <DenseSlotContext.Provider value={{ button: dense.button, labels: dense.labels }}>
      <div
        ref={barRef}
        onPointerEnter={() => setBarHover(true)}
        onPointerLeave={() => setBarHover(false)}
        className={cn(
          'ole-glass pointer-events-auto flex flex-row items-center rounded-2xl border border-border shadow-sm',
          unifiedBar ? 'gap-0.5 p-1' : 'gap-0.5 p-1.5',
        )}
      >
        {unifiedBar && !foldOutline && <OutlineToggleButton stacked />}
        {visibleTools.map((def) => {
          const Icon = def.icon;
          const isActive = isToolActive(def);
          const tip =
            def.id === 'place' && isActive && placeKind == null
              ? t('tool.placeNoKindTooltip')
              : t(def.descriptionKey);
          return (
            <Fragment key={def.id}>
              <ToolbarButton
                icon={Icon}
                label={t(def.labelKey)}
                hotkey={def.hotkey}
                active={isActive}
                iconOnly={!unifiedBar && (def.iconOnly || forceIconOnly)}
                stacked={unifiedBar}
                description={tip}
                onClick={() => {
                  if (coarse && unifiedBar) {
                    // Pan is also how a tool is put down. Place always asks
                    // what to place: arming the last symbol unseen is how a
                    // second copy of it used to land on the canvas.
                    if (def.id === 'pan' && active !== 'pan') return finishDrawingOnPhone();
                    if (def.id === 'place' && picker) return setTool('place', { placeKind: null });
                  }
                  setTool(def.switchTo, {
                    placeKind:
                      def.presetPlaceKind !== undefined ? def.presetPlaceKind : undefined,
                  });
                }}
              />
              {def.groupBreakAfter && !unifiedBar && (
                <div aria-hidden className="mx-1 h-5 w-px bg-border" />
              )}
            </Fragment>
          );
        })}
        <DrawingMenuButton stacked={unifiedBar} />
        {!unifiedBar && (
          <div aria-hidden className="mx-1 h-5 w-px bg-border" />
        )}
        {unifiedBar ? (
          <OverflowMenuButton
            stacked
            foldOutline={foldOutline}
            foldedTool={foldedTool}
          />
        ) : (
          <>
            <ToolbarButton
              icon={Undo2}
              label={t('tool.undo')}
              hotkey="⌘Z"
              description={t('tool.undoHint')}
              iconOnly
              disabled={past === 0}
              onClick={undo}
            />
            <ToolbarButton
              icon={Redo2}
              label={t('tool.redo')}
              hotkey="⌘⇧Z"
              description={t('tool.redoHint')}
              iconOnly
              disabled={future === 0}
              onClick={redo}
            />
            <div aria-hidden className="mx-1 h-5 w-px bg-border" />
            {/* Circuit diagrams have no auto-layout; their one drawing-wide
                action is numbering the wires. */}
            {circuit ? (
              <NumberWiresButton iconOnly={forceIconOnly} />
            ) : (
              <LayoutMenuButton iconOnly={forceIconOnly} />
            )}
          </>
        )}
        {unifiedBar && <ViewMenuButton />}
      </div>
      </DenseSlotContext.Provider>
      {/* On a phone's side height is what is short: beside the bar, not above. */}
      {landscape && <BarLine strip={strip} picker={picker} unified beside />}
    </div>
    </>
  );
}

/**
 * The line that goes with the phone's bar, above it or, with a phone on its
 * side, `beside` it: what a finger does while a drawing tool is in hand, else
 * what is selected (its fields unfold from there), else Fit view. Undo is
 * always at its end, or next to the bar.
 */
function BarLine({
  strip,
  picker,
  unified,
  beside = false,
}: {
  strip: boolean;
  picker: boolean;
  unified: boolean;
  beside?: boolean;
}) {
  const coarse = useCoarsePointer();
  const subject = useInspectorSubject();
  const phoneInspector = usePhoneInspector();
  const waits = useInspectorWaits();
  const unfolded = usePanels((s) => s.inspectorOpen);
  const line = strip ? (
    <TouchToolStrip picker={picker} unified={unified} />
  ) : subject && phoneInspector && !waits && !unfolded ? (
    <InspectorPeek subject={subject} />
  ) : null;
  const touchBar = coarse && unified;
  if (beside) {
    return (
      <>
        <TouchUndo redo={false} />
        {line ? <div className="flex w-60 max-w-[calc(100vw-1.5rem)]">{line}</div> : <TouchFit />}
      </>
    );
  }
  if (!line && !touchBar) return null;
  return (
    // `w-0 min-w-full`: as wide as the bar, never the reason it is wider.
    <div className={cn('flex items-end gap-1.5', unified ? 'w-0 min-w-full' : 'w-96 max-w-full')}>
      {line ?? (
        <>
          <TouchFit />
          <span className="flex-1" />
        </>
      )}
      {/* On a phone the line needs Redo's room; More has it too. */}
      {touchBar && <TouchUndo redo={!line || !picker} />}
    </div>
  );
}

/** What the open panels along the edges take of the hint's line, px. */
const LIBRARY_ROOM = 296;
const OUTLINE_ROOM = 264;
const CHECKS_ROOM = 336;

/**
 * The hint's line, above the toolbar: in the middle of what the library, the
 * outline and the checks leave free, never underneath one of them.
 */
function HintLine({ bottom, hidden, library }: { bottom: string; hidden: boolean; library: boolean }) {
  const outline = usePanels((s) => s.outlineOpen);
  const checks = usePanels((s) => s.healthOpen);
  const start = library ? LIBRARY_ROOM : outline ? OUTLINE_ROOM : 0;
  return (
    <div
      data-ole-bottom-chrome="hint"
      className={cn(
        'pointer-events-none absolute z-20 flex justify-center transition-opacity duration-150',
        hidden && 'opacity-0',
      )}
      style={{
        bottom: `calc(${bottom} + 3.5rem)`,
        insetInlineStart: `calc(0.75rem + var(--ole-edge-start) + ${start}px)`,
        insetInlineEnd: `calc(0.75rem + var(--ole-edge-end) + ${checks ? CHECKS_ROOM : 0}px)`,
      }}
    >
      <ToolHint />
    </div>
  );
}

/**
 * Embedded outline-toggle entry point used by the unified bottom bar at
 * `dense` and below. Mirrors the floating LeftPanel tab's role (toggles the
 * outline panel), but renders inline inside the FloatingToolbar pill so the
 * bottom chrome stays on one row at phone widths.
 */
function OutlineToggleButton({ stacked }: { stacked?: boolean }) {
  const t = useT();
  const open = usePanels((s) => s.outlineOpen);
  const toggle = usePanels((s) => s.toggleOutline);
  return (
    <ToolbarButton
      icon={ListTree}
      label={t('outline.title')}
      active={open}
      iconOnly
      stacked={stacked}
      onClick={toggle}
    />
  );
}

/**
 * Toolbar button: icon + label, with a small hotkey hint pinned to the
 * top-left corner. Active = filled (primary). Disabled = dimmed.
 *
 * `stacked` is the phone-class variant — icon on top, label underneath,
 * no hotkey badge (touch users don't have a keyboard). Used by the unified
 * bottom bar at `dense` and below to look like an iOS/Material tab bar.
 */
function ToolbarButton({
  icon: Icon,
  label,
  hotkey,
  active,
  disabled,
  iconOnly,
  stacked,
  onClick,
  description,
  hasMenu,
  suppressTooltip,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  hotkey?: string;
  active?: boolean;
  disabled?: boolean;
  iconOnly?: boolean;
  stacked?: boolean;
  onClick: () => void;
  description?: React.ReactNode;
  /** Draw the corner caret that says "this one opens a menu" — the same cue
   *  Figma uses for its grouped tools. Without it a collapsed cluster looks
   *  like a plain tool and the other four are simply gone. */
  hasMenu?: boolean;
  /** Hold the tooltip back while this button's own menu is open: the two
   *  occupy the same band above the bar and the tooltip lands on top of the
   *  items you are trying to read. */
  suppressTooltip?: boolean;
}) {
  const slot = useContext(DenseSlotContext);
  const tipContent = (
    <div className="space-y-0.5">
      <div>
        <span className="font-medium">{label}</span>
        {hotkey && (
          <span className="ms-1.5 text-muted-foreground">{hotkey}</span>
        )}
      </div>
      {description && <div className="text-muted-foreground">{description}</div>}
    </div>
  );
  return (
    <Tooltip content={tipContent} disabled={disabled || suppressTooltip}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
        style={stacked ? { width: slot.button } : undefined}
        className={cn(
          'rounded-md font-medium transition-colors',
          stacked
            ? cn(
                'flex shrink-0 flex-col items-center justify-center gap-0.5 text-[10px] leading-tight',
                slot.labels ? 'h-12' : 'h-11',
              )
            : 'flex h-9 items-center gap-1.5 text-xs',
          !stacked && (iconOnly ? 'w-9 justify-center' : 'px-2.5'),
          active
            ? 'bg-primary text-primary-foreground'
            : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
          disabled && 'pointer-events-none opacity-40',
        )}
      >
        <span className="relative inline-flex shrink-0">
          <Icon className="size-4" />
          {hasMenu && (iconOnly || stacked) && (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute -bottom-[3px] -end-[3px] border-b-[3px] border-s-[3px] border-b-current border-s-transparent',
                active ? 'text-primary-foreground/70' : 'text-muted-foreground/60',
              )}
            />
          )}
          {hotkey && !stacked && (
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute -end-1.5 -top-1.5 rounded-sm px-1 font-mono text-[8px] leading-[1.1]',
                active
                  ? 'bg-primary-foreground/20 text-primary-foreground/85'
                  : 'bg-foreground/10 text-muted-foreground',
              )}
            >
              {hotkey}
            </span>
          )}
        </span>
        {stacked ? (
          slot.labels && <span className="max-w-full truncate">{label}</span>
        ) : (
          !iconOnly && (
            <>
              <span>{label}</span>
              {hasMenu && (
                <ChevronDown
                  aria-hidden
                  className={cn(
                    '-ms-0.5 size-3 shrink-0',
                    active ? 'opacity-70' : 'opacity-50',
                  )}
                />
              )}
            </>
          )
        )}
      </button>
    </Tooltip>
  );
}

function useLayoutActions() {
  const elements = useEditorStore((s) => s.diagram.elements);
  const layout = useEditorStore((s) => s.diagram.layout);
  const selection = useEditorStore((s) => s.selection);
  const explicit = layout ?? {};
  return {
    hasAnyElement: elements.length > 0,
    hasGapsAll: elements.some((el) => !explicit[el.id]),
    hasSelection: selection.length > 0,
    selectionHasGaps: selection.some((id) => !explicit[id]),
  };
}

/** Number every potential (store `numberWires`) and say how many. */
function useNumberWires(): { run: () => void; disabled: boolean } {
  const t = useT();
  const hasWires = useEditorStore((s) => (s.diagram.wires?.length ?? 0) > 0);
  return {
    disabled: !hasWires,
    run: () => {
      const n = useEditorStore.getState().numberWires();
      useNotice
        .getState()
        .show(n > 0 ? t('circuit.numbered', { n }) : t('circuit.numberedNone'));
    },
  };
}

function NumberWiresButton({ iconOnly }: { iconOnly?: boolean }) {
  const t = useT();
  const { run, disabled } = useNumberWires();
  return (
    <ToolbarButton
      icon={Hash}
      label={t('circuit.numberWires')}
      description={t('circuit.numberWiresHint')}
      iconOnly={iconOnly}
      disabled={disabled}
      onClick={run}
    />
  );
}

/** Lay out and show the result: it may stand somewhere else now. */
function layoutAll(): void {
  useEditorStore.getState().autoArrangeAll();
  fitToContentSoon();
}
function layoutSelection(): void {
  const s = useEditorStore.getState();
  s.autoArrangeSelection();
  revealSoon(s.selection);
}

function LayoutMenuButton({ iconOnly }: { iconOnly?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Subscribe at field-level so disabled state stays live while menu is open.
  const a = useLayoutActions();
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <UpwardPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <ToolbarButton
          icon={Wand2}
          label={t('layout.label')}
          description={t('layout.hint')}
          active={open}
          iconOnly={iconOnly}
          onClick={() => setOpen((v) => !v)}
        />
      }
    >
      <PopoverItem
        onClick={run(() => layoutAll())}
        icon={<Wand2 />}
        disabled={!a.hasAnyElement}
      >
        {t('layout.allAuto')}
      </PopoverItem>
      <PopoverItem
        onClick={run(() => layoutSelection())}
        icon={<Wand2 />}
        disabled={!a.hasSelection}
      >
        {t('layout.selAuto')}
      </PopoverItem>
      <div aria-hidden className="my-1 h-px bg-border" />
      <PopoverItem
        onClick={run(() => useEditorStore.getState().fillUnplacedAll())}
        icon={<LayoutGrid />}
        disabled={!a.hasGapsAll}
      >
        {t('layout.allFill')}
      </PopoverItem>
      <PopoverItem
        onClick={run(() => useEditorStore.getState().fillUnplacedSelection())}
        icon={<LayoutGrid />}
        disabled={!a.hasSelection || !a.selectionHasGaps}
      >
        {t('layout.selFill')}
      </PopoverItem>
    </UpwardPopover>
  );
}

/**
 * Mini-tier substitute for [Undo, Redo, Layout]: one icon button collapsing
 * those three groups into a single popover. Layout actions are inlined here
 * (not nested inside the popover via a sub-menu) so users only deal with one
 * level of overlay on a tiny screen.
 */
/**
 * Square + circle, overlapping. Deliberately not lucide's `Shapes` (that is
 * the Place tool's icon) and not a pencil, which would promise freehand
 * drawing this editor does not do.
 */
function DrawGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <rect x="1.25" y="1.25" width="8.5" height="8.5" rx="1" />
      <circle cx="10.5" cy="10.5" r="4.25" />
    </svg>
  );
}

/**
 * The five free-drawing tools behind one button.
 *
 * Flat, they were half the toolbar — five icon buttons for decoration sitting
 * beside the six that build the electrical model, which reads as though they
 * matter equally. They do not: the model tools are what most sessions use, and
 * drawing is the fallback for what the model cannot say.
 *
 * The trigger wears the ACTIVE drawing tool's icon rather than a fixed one, so
 * the bar still answers "what am I holding?" at a glance while collapsed. Every
 * hotkey still works — the keyboard path never went through this menu.
 */
function DrawingMenuButton({ stacked }: { stacked?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const active = useEditorStore((s) => s.activeTool);
  const setTool = useEditorStore((s) => s.setActiveTool);

  const current = DRAWING_TOOLS.find((d) => d.switchTo === active);
  // The icon follows what you are holding; the LABEL does not. "Draw" is a
  // fixed width, and the bar is centre-anchored — swapping in "Rectangle"
  // would shove every other button sideways each time the tool changed.
  const TriggerIcon = current?.icon ?? DrawGlyph;

  return (
    <UpwardPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <ToolbarButton
          icon={TriggerIcon}
          label={t('tool.draw')}
          description={t('tool.drawHint')}
          active={!!current || open}
          // Labelled on the full bar (a peer of Place and Wire, which is what
          // it is); icon-only when the bar collapses on a phone.
          iconOnly={false}
          hasMenu
          suppressTooltip={open}
          stacked={stacked}
          onClick={() => setOpen((v) => !v)}
        />
      }
    >
      {DRAWING_TOOLS.map((def) => {
        const Icon = def.icon;
        return (
          <PopoverItem
            key={def.id}
            onClick={() => {
              setOpen(false);
              setTool(def.switchTo);
            }}
            icon={<Icon />}
            active={active === def.switchTo}
            hotkey={def.hotkey}
          >
            {t(def.labelKey)}
          </PopoverItem>
        );
      })}
    </UpwardPopover>
  );
}

function OverflowMenuButton({
  stacked,
  foldOutline = false,
  foldedTool = null,
}: {
  stacked?: boolean;
  /** The outline toggle did not fit on the bar; offer it here. */
  foldOutline?: boolean;
  /** A bar tool that did not fit on the bar; offer it here. */
  foldedTool?: ToolDef | null;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const activeTool = useEditorStore((s) => s.activeTool);
  const setTool = useEditorStore((s) => s.setActiveTool);
  const outlineOpen = usePanels((s) => s.outlineOpen);
  const toggleOutline = usePanels((s) => s.toggleOutline);
  // Holding the folded tool lights More up and wears that tool's icon — the
  // same cue as Draw — so the bar still answers "what am I holding?".
  const holdingFolded = foldedTool != null && activeTool === foldedTool.switchTo;
  const FoldedIcon = foldedTool?.icon;
  const past = useEditorStore((s) => s.past.length);
  const future = useEditorStore((s) => s.future.length);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const hasSelection = useEditorStore((s) => s.selection.length > 0);
  const hasClipboard = useEditorStore((s) => s.clipboard != null);
  const a = useLayoutActions();
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const numberWires = useNumberWires();
  const hostItems = useHostActions((s) => s.menuItems);
  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <UpwardPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <ToolbarButton
          icon={holdingFolded && FoldedIcon ? FoldedIcon : MoreHorizontal}
          label={t('tool.more')}
          description={t('tool.moreHint')}
          active={open || holdingFolded}
          iconOnly
          hasMenu={holdingFolded}
          suppressTooltip={open}
          stacked={stacked}
          onClick={() => setOpen((v) => !v)}
        />
      }
    >
      {foldedTool && FoldedIcon && (
        <PopoverItem
          onClick={run(() => setTool(foldedTool.switchTo))}
          icon={<FoldedIcon />}
          active={holdingFolded}
          hotkey={foldedTool.hotkey}
        >
          {t(foldedTool.labelKey)}
        </PopoverItem>
      )}
      {foldOutline && (
        <PopoverItem onClick={run(toggleOutline)} icon={<ListTree />} active={outlineOpen}>
          {t('outline.title')}
        </PopoverItem>
      )}
      {(foldedTool || foldOutline) && <div aria-hidden className="my-1 h-px bg-border" />}
      <PopoverItem
        onClick={run(undo)}
        icon={<Undo2 />}
        disabled={past === 0}
      >
        {t('tool.undo')}
      </PopoverItem>
      <PopoverItem
        onClick={run(redo)}
        icon={<Redo2 />}
        disabled={future === 0}
      >
        {t('tool.redo')}
      </PopoverItem>
      <div aria-hidden className="my-1 h-px bg-border" />
      <PopoverItem
        onClick={run(() => cutSelected())}
        icon={<Scissors />}
        disabled={!hasSelection}
      >
        {t('menu.cut')}
      </PopoverItem>
      <PopoverItem
        onClick={run(() => useEditorStore.getState().copySelection())}
        icon={<Copy />}
        disabled={!hasSelection}
      >
        {t('menu.copy')}
      </PopoverItem>
      <PopoverItem
        onClick={run(() => pasteHere())}
        icon={<Clipboard />}
        disabled={!hasClipboard}
      >
        {t('menu.paste')}
      </PopoverItem>
      <div aria-hidden className="my-1 h-px bg-border" />
      {circuit ? (
        <PopoverItem
          onClick={run(numberWires.run)}
          icon={<Hash />}
          disabled={numberWires.disabled}
        >
          {t('circuit.numberWires')}
        </PopoverItem>
      ) : (
        <>
          <PopoverItem
            onClick={run(() => layoutAll())}
            icon={<Wand2 />}
            disabled={!a.hasAnyElement}
          >
            {t('layout.allAuto')}
          </PopoverItem>
          <PopoverItem
            onClick={run(() => layoutSelection())}
            icon={<Wand2 />}
            disabled={!a.hasSelection}
          >
            {t('layout.selAuto')}
          </PopoverItem>
          <PopoverItem
            onClick={run(() => useEditorStore.getState().fillUnplacedAll())}
            icon={<LayoutGrid />}
            disabled={!a.hasGapsAll}
          >
            {t('layout.allFill')}
          </PopoverItem>
          <PopoverItem
            onClick={run(() => useEditorStore.getState().fillUnplacedSelection())}
            icon={<LayoutGrid />}
            disabled={!a.hasSelection || !a.selectionHasGaps}
          >
            {t('layout.selFill')}
          </PopoverItem>
        </>
      )}
      {hostItems.length > 0 && <div aria-hidden className="my-1 h-px bg-border" />}
      {hostItems.map((item) => (
        <PopoverItem key={item.id} onClick={run(item.onSelect)} icon={item.icon}>
          {item.label}
        </PopoverItem>
      ))}
    </UpwardPopover>
  );
}

function PopoverItem({
  children,
  icon,
  onClick,
  disabled,
  active,
  hotkey,
}: {
  children: React.ReactNode;
  icon?: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Marks the current choice when the menu holds a set of modes. */
  active?: boolean;
  /** Shown right-aligned. The shortcut still works with the menu closed —
   *  collapsing these tools must not cost the keyboard path. */
  hotkey?: string;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      aria-current={active ? 'true' : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent hover:text-accent-foreground [&>svg]:size-4',
        active && 'bg-accent/60 font-medium text-accent-foreground',
        disabled &&
          'pointer-events-none text-muted-foreground opacity-60 hover:bg-transparent',
      )}
    >
      {icon}
      <span className="flex-1">{children}</span>
      {hotkey && (
        <kbd className="ms-2 shrink-0 font-mono text-[10px] text-muted-foreground pointer-coarse:hidden">
          {hotkey}
        </kbd>
      )}
    </button>
  );
}
