import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Eye,
  Grid2x2,
  Magnet,
  Maximize2,
  Minus,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { UpwardPopover } from './ui/upward-popover';
import { HealthControls, HealthMenuBtn } from './HealthPanel';
import {
  FULL_SIZE,
  fitToContent,
  getScale,
  subscribeScale,
} from '../canvas';
import { libraryEntries } from '../element-library';
import { fillsWindow } from '../canvas/fills-window';
import { useGrid } from '../canvas/grid';
import { zoomIn, zoomOut, zoomTo } from '../canvas/zoom';
import {
  barAtLeast,
  DenseSlotContext,
  useBottomBar,
  useReportBarWidth,
  type BarMode,
} from '../hooks/bottom-bar';
import { usePanels } from '../hooks/use-panels';
import { shortcut, useT } from '../i18n';
import { useLibT } from '../i18n/library';
import {
  LABEL_FONT_SIZE,
  LABEL_FONT_SIZE_MAX,
  LABEL_FONT_SIZE_MIN,
  resolveLabelFontSize,
} from '../lib/element-labels';
import { isTypingKeyEvent, latinKey } from '../lib/text-entry';
import { cn } from '../lib/utils';
import { useEditorStore } from '../store';
import { entryFitsDiagramType } from '../model/diagram-type';
import { diagramTypeOf, type DiagramType, type LabelMode, type SymbolStandard } from '../model';

function getCanvasRoot(): HTMLElement | null {
  return document.querySelector('.ole-canvas-root');
}

/**
 * Label type sizes offered by the size stepper, in canvas units. A ladder
 * rather than ±1 so a couple of clicks gets from the 7px default to something
 * readable on an A4 print (the reason this control exists); bounded by
 * LABEL_FONT_SIZE_MIN/MAX, the same range the free-text annotation picker has
 * always offered.
 */
const LABEL_SIZE_STEPS = [
  LABEL_FONT_SIZE_MIN,
  6,
  LABEL_FONT_SIZE,
  8,
  9,
  10,
  12,
  14,
  16,
  20,
  24,
  28,
  LABEL_FONT_SIZE_MAX,
] as const;

function setLabelMode(next: LabelMode): void {
  useEditorStore.getState().dispatch((d) => {
    const meta = { ...(d.meta ?? {}), labelMode: next };
    return { ...d, meta };
  });
}

/**
 * Write the document's label size. The default drops the field entirely rather
 * than storing a 7 — diagrams that never touched the setting keep serializing
 * exactly as they did before it existed.
 */
function setLabelFontSize(next: number): void {
  useEditorStore.getState().dispatch((d) => {
    const meta = { ...(d.meta ?? {}) };
    if (next === LABEL_FONT_SIZE) delete meta.labelFontSize;
    else meta.labelFontSize = next;
    return { ...d, meta };
  });
}

function stepLabelFontSize(dir: 1 | -1): void {
  const cur = resolveLabelFontSize(
    useEditorStore.getState().diagram.meta?.labelFontSize,
  );
  if (dir > 0) {
    setLabelFontSize(
      LABEL_SIZE_STEPS.find((s) => s > cur) ?? LABEL_FONT_SIZE_MAX,
    );
    return;
  }
  let next = LABEL_FONT_SIZE_MIN;
  for (let i = LABEL_SIZE_STEPS.length - 1; i >= 0; i--) {
    if (LABEL_SIZE_STEPS[i] < cur) {
      next = LABEL_SIZE_STEPS[i];
      break;
    }
  }
  setLabelFontSize(next);
}

/**
 * Grid state + side effects. Lives wherever the view menu is mounted (the
 * standalone ViewToolbar at wider widths, or the embedded ViewMenuButton at
 * dense+). Owns the keyboard `G` (show) and `Shift+G` (snap) shortcuts so they
 * work regardless of whether the popover happens to be open.
 */
function useGridState(): void {
  const shown = useGrid((s) => s.shown);
  useEffect(() => {
    getCanvasRoot()?.classList.toggle('hide-grid', !shown);
  }, [shown]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (latinKey(e).toLowerCase() !== 'g') return;
      if (isTypingKeyEvent(e)) return;
      e.preventDefault();
      useGrid.getState().toggle(e.shiftKey ? 'snap' : 'shown');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** Name, key and a line of what it does. The keys of the zoom are the
 *  browser's own where the editor is only a part of a page. */
function Tip({ name, keys, hint, zoom }: { name: string; keys?: string; hint?: string; zoom?: boolean }) {
  return (
    <div className="space-y-0.5">
      <div>
        <span className="font-medium">{name}</span>
        {keys && (!zoom || fillsWindow()) && (
          <span dir="ltr" className="ms-1.5 text-muted-foreground pointer-coarse:hidden">
            {shortcut(keys)}
          </span>
        )}
      </div>
      {hint && <div className="text-muted-foreground">{hint}</div>}
    </div>
  );
}

function ZoomOutBtn() {
  const t = useT();
  return (
    <Tooltip content={<Tip name={t('view.zoomOut')} keys="mod+−" hint={t('view.zoomOutHint')} zoom />}>
      <Button
        variant="ghost"
        size="icon"
        onClick={zoomOut}
        aria-label={t('view.zoomOut')}
      >
        <Minus />
      </Button>
    </Tooltip>
  );
}

function ZoomInBtn() {
  const t = useT();
  return (
    <Tooltip content={<Tip name={t('view.zoomIn')} keys="mod++" hint={t('view.zoomInHint')} zoom />}>
      <Button
        variant="ghost"
        size="icon"
        onClick={zoomIn}
        aria-label={t('view.zoomIn')}
      >
        <Plus />
      </Button>
    </Tooltip>
  );
}

function ZoomDisplayBtn() {
  const t = useT();
  const scale = useSyncExternalStore(subscribeScale, getScale);
  const percent = Math.round((scale / FULL_SIZE) * 100);
  return (
    <Tooltip content={<Tip name={t('view.reset')} keys="mod+0" hint={t('view.current', { z: percent })} zoom />}>
      <button
        type="button"
        onClick={() => zoomTo(FULL_SIZE)}
        className="min-w-11 rounded-md px-1 py-1 text-center text-xs tabular-nums text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        aria-label={t('view.reset')}
      >
        {percent}%
      </button>
    </Tooltip>
  );
}

function FitBtn() {
  const t = useT();
  return (
    <Tooltip content={<Tip name={t('view.fit')} keys="shift+1" hint={t('view.fitHint')} zoom />}>
      <Button
        variant="ghost"
        size="icon"
        onClick={fitToContent}
        aria-label={t('view.fit')}
      >
        <Maximize2 />
      </Button>
    </Tooltip>
  );
}

/** Two switches: seeing the grid, and snapping to it. */
function GridBtns() {
  const t = useT();
  const { shown, snap, toggle } = useGrid();
  return (
    <>
      <Tooltip content={<Tip name={t(shown ? 'view.gridHide' : 'view.gridShow')} keys="G" />}>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => toggle('shown')}
          aria-label={t('view.grid')}
          aria-pressed={shown}
          className={cn(!shown && OFF)}
        >
          <Grid2x2 />
        </Button>
      </Tooltip>
      <Tooltip content={<Tip name={t(snap ? 'view.snapOff' : 'view.snapOn')} keys="shift+G" hint={t('view.snapHint')} />}>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => toggle('snap')}
          aria-label={t('view.snap')}
          aria-pressed={snap}
          className={cn(!snap && OFF)}
        >
          <Magnet />
        </Button>
      </Tooltip>
    </>
  );
}

/** The same two on the wide bar, behind one button: a second button there cost
 *  the tools their labels on a common laptop width. */
function GridMenuBtn() {
  const t = useT();
  const { shown, snap, toggle } = useGrid();
  const [open, setOpen] = useState(false);
  const row = (what: 'shown' | 'snap', name: string, keys: string, on: boolean, hint?: string) => (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      title={hint}
      onClick={() => toggle(what)}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs hover:bg-accent hover:text-accent-foreground"
    >
      <Check aria-hidden className={cn('size-3.5 shrink-0', !on && 'invisible')} />
      <span className="flex-1">{name}</span>
      <kbd className="font-sans text-[11px] text-muted-foreground">{shortcut(keys)}</kbd>
    </button>
  );
  return (
    <UpwardPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Tooltip content={<Tip name={t('view.grid')} hint={`${t('view.gridShow')} · ${t('view.snap')}`} />}>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen(!open)}
            aria-label={t('view.grid')}
            aria-haspopup="menu"
            aria-expanded={open}
            className={cn(!shown && OFF)}
          >
            <Grid2x2 />
          </Button>
        </Tooltip>
      }
    >
      {row('shown', t('view.gridShow'), 'G', shown)}
      {row('snap', t('view.snap'), 'shift+G', snap, t('view.snapHint'))}
    </UpwardPopover>
  );
}

/** A switch that is off is struck through: colour alone does not say so. */
const OFF =
  "relative text-muted-foreground after:absolute after:h-0.5 after:w-5 after:-rotate-45 after:rounded-full after:bg-current after:content-['']";

/**
 * Label settings panel — visibility mode + type size for the whole document.
 *
 * Both live together because they answer the same question ("what do the
 * labels look like on this drawing"), and because the mode used to be a bare
 * cycling icon whose current state was only visible in a tooltip. Spelling the
 * three modes out as a segmented control makes the state legible and leaves an
 * obvious home for the size stepper users were previously faking with floating
 * text annotations.
 *
 * Rendered inline in the dense view menu and inside `LabelMenuBtn`'s popover
 * on the wide toolbar — never nested inside another popover.
 */
function LabelControls() {
  const t = useT();
  const labelMode: LabelMode = useEditorStore(
    (s) => s.diagram.meta?.labelMode ?? 'all',
  );
  const size = useEditorStore((s) =>
    resolveLabelFontSize(s.diagram.meta?.labelFontSize),
  );
  const options: { value: LabelMode; label: string }[] = [
    { value: 'off', label: t('view.labelOff') },
    { value: 'id', label: t('view.labelId') },
    { value: 'all', label: t('view.labelAll') },
  ];
  return (
    <div className="flex flex-col gap-1.5 px-1.5 py-1">
      <div className="text-[11px] font-medium text-muted-foreground">
        {t('view.label')}
      </div>
      <div className="flex overflow-hidden rounded-md border border-border/60">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={labelMode === o.value}
            onClick={() => setLabelMode(o.value)}
            className={cn(
              // No truncation: the popover is shrink-to-fit, so a long
              // translation widens the menu instead of ellipsing "ID + params".
              'h-7 flex-1 whitespace-nowrap px-1.5 text-[11px] transition-colors',
              labelMode === o.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-muted-foreground">
          {t('view.labelSize')}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={t('view.labelSizeSmaller')}
            disabled={size <= LABEL_FONT_SIZE_MIN}
            onClick={() => stepLabelFontSize(-1)}
            className="h-7 w-7 rounded-md border border-border/60 text-[13px] leading-none text-muted-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
          >
            −
          </button>
          <button
            type="button"
            aria-label={t('view.labelSizeReset')}
            onClick={() => setLabelFontSize(LABEL_FONT_SIZE)}
            className="w-9 rounded-md py-1 text-center font-mono text-[11px] tabular-nums hover:bg-accent hover:text-accent-foreground"
          >
            {size}
          </button>
          <button
            type="button"
            aria-label={t('view.labelSizeLarger')}
            disabled={size >= LABEL_FONT_SIZE_MAX}
            onClick={() => stepLabelFontSize(1)}
            className="h-7 w-7 rounded-md border border-border/60 text-[13px] leading-none text-muted-foreground hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
          >
            +
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Write the document's symbol standard. `iec` drops the field rather than
 * storing the word, so a drawing that never touched the setting keeps
 * serialising exactly as it did before the setting existed.
 */
function setSymbolStandard(next: SymbolStandard): void {
  useEditorStore.getState().dispatch((d) => {
    const meta = { ...(d.meta ?? {}) };
    if (next === 'iec') delete meta.symbolStandard;
    else meta.symbolStandard = next;
    return { ...d, meta };
  });
}

/**
 * Graphical-standard picker for the whole document.
 *
 * Sits with the label controls because it answers the same class of question —
 * how this drawing is rendered — and is a per-drawing choice for the same
 * reason a drawing has one title block: a sheet that mixes an IEC breaker with
 * an ANSI one is a mistake, not a feature.
 *
 * The hint is not decoration. Users reach a standard switch expecting it to
 * redraw their sheet and fear it will disturb the wiring; saying plainly that
 * only the drawing changes is what makes it safe to try.
 */
function StandardControls() {
  const t = useT();
  const libT = useLibT();
  const standard: SymbolStandard = useEditorStore(
    (s) => s.diagram.meta?.symbolStandard ?? 'iec',
  );
  const type = useEditorStore((s) => s.internal.diagramType);
  // Read from the library, so the list cannot promise more than there is.
  const differing = libraryEntries.filter((e) => e.variants?.ansi && entryFitsDiagramType(e, type)).map((e) =>
    libT(`${e.id}.name`, e.name).replace(/\s*[(（].*$/, ''),
  );
  const options: { value: SymbolStandard; label: string }[] = [
    { value: 'iec', label: t('view.standardIec') },
    { value: 'ansi', label: t('view.standardAnsi') },
  ];
  return (
    <div className="flex flex-col gap-1.5 px-1.5 py-1">
      <div className="text-[11px] font-medium text-muted-foreground">
        {t('view.standard')}
      </div>
      <div className="flex overflow-hidden rounded-md border border-border/60">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={standard === o.value}
            onClick={() => setSymbolStandard(o.value)}
            className={cn(
              'h-7 flex-1 whitespace-nowrap px-1.5 text-[11px] transition-colors',
              standard === o.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="max-w-[210px] text-[10px] leading-snug text-muted-foreground">
        {t('view.standardHint', { names: differing.join(', ') })}
      </div>
    </div>
  );
}

/**
 * Write the document's crossing style. Off drops the field, so a drawing that
 * never touched the setting is saved exactly as before the setting existed.
 */
function setWireHops(on: boolean): void {
  useEditorStore.getState().dispatch((d) => {
    const meta = { ...(d.meta ?? {}) };
    if (on) meta.wireHops = true;
    else delete meta.wireHops;
    return { ...d, meta };
  });
}

/**
 * How unconnected wire crossings are drawn: the legacy break, or a hop arc
 * (canvas and every export). Per document — see `DiagramMeta.wireHops`.
 */
function WireCrossingControls() {
  const t = useT();
  const hops = useEditorStore((s) => s.diagram.meta?.wireHops === true);
  const options: { value: boolean; label: string }[] = [
    { value: false, label: t('view.wireCrossingGap') },
    { value: true, label: t('view.wireCrossingHop') },
  ];
  return (
    <div className="flex flex-col gap-1.5 px-1.5 py-1">
      <div className="text-[11px] font-medium text-muted-foreground">
        {t('view.wireCrossing')}
      </div>
      <div className="flex overflow-hidden rounded-md border border-border/60">
        {options.map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={hops === o.value}
            onClick={() => {
              if (hops !== o.value) setWireHops(o.value);
            }}
            className={cn(
              'h-7 flex-1 whitespace-nowrap px-1.5 text-[11px] transition-colors',
              hops === o.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="max-w-[210px] text-[10px] leading-snug text-muted-foreground">
        {t('view.wireCrossingHint')}
      </div>
    </div>
  );
}

/**
 * Drawing-type picker for the whole document: single-line diagram or circuit
 * diagram. Same pattern as `StandardControls`, and the hint does the same job
 * — a user switching the type of a drawing they have worked on needs to hear
 * that nothing on it will move before they dare to press it.
 */
function DiagramTypeControls() {
  const t = useT();
  const type: DiagramType = useEditorStore((s) => diagramTypeOf(s.diagram));
  const setType = useEditorStore((s) => s.setDiagramType);
  const options: { value: DiagramType; label: string }[] = [
    { value: 'sld', label: t('view.diagramTypeSld') },
    { value: 'circuit', label: t('view.diagramTypeCircuit') },
  ];
  return (
    <div className="flex flex-col gap-1.5 px-1.5 py-1">
      <div className="text-[11px] font-medium text-muted-foreground">
        {t('view.diagramType')}
      </div>
      <div className="flex overflow-hidden rounded-md border border-border/60">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={type === o.value}
            onClick={() => {
              if (type !== o.value) setType(o.value);
            }}
            className={cn(
              'h-7 flex-1 whitespace-nowrap px-1.5 text-[11px] transition-colors',
              type === o.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="max-w-[210px] text-[10px] leading-snug text-muted-foreground">
        {t('view.diagramTypeHint')}
      </div>
    </div>
  );
}

/** Everything that belongs to the drawing as a whole: saved with it, and the
 *  same in every export. */
function DrawingSettings() {
  const line = <div aria-hidden className="my-1 h-px bg-border" />;
  return (
    <>
      <DiagramTypeControls />
      {line}
      <StandardControls />
      {line}
      <LabelControls />
      {line}
      <WireCrossingControls />
    </>
  );
}

/** The drawing settings on the wide toolbar. The button wears the symbol
 *  standard, which is what most people come looking for. */
function DrawingSettingsBtn({ iconOnly }: { iconOnly: boolean }) {
  const t = useT();
  const open = usePanels((s) => s.settingsOpen);
  const setOpen = usePanels((s) => s.setSettingsOpen);
  const standard = useEditorStore((s) => s.diagram.meta?.symbolStandard ?? 'iec');
  return (
    <UpwardPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Tooltip content={<Tip name={t('view.settings')} hint={t('view.settingsHint')} />}>
          <Button
            variant="ghost"
            size={iconOnly ? 'icon' : 'default'}
            onClick={() => setOpen(!open)}
            aria-label={t('view.settings')}
            aria-haspopup="menu"
            aria-expanded={open}
            className={cn(!iconOnly && 'gap-1 px-1.5 text-xs')}
          >
            <SlidersHorizontal />
            {!iconOnly && t(standard === 'ansi' ? 'view.standardAnsi' : 'view.standardIec')}
          </Button>
        </Tooltip>
      }
    >
      <div className="px-1.5 pb-1 pt-1 text-xs font-medium">{t('view.settings')}</div>
      <DrawingSettings />
    </UpwardPopover>
  );
}

/**
 * View menu collapsed into a single popover trigger. Designed to be embedded
 * inline inside another bar (no outer positioning). Used by FloatingToolbar
 * at `dense` and below, where it stands in for the standalone ViewToolbar.
 *
 * `stacked` switches the trigger to the unified-bar's tab-bar look (icon on
 * top, "视图" label below) so it matches the other phone-class buttons.
 */
export function ViewMenuButton({ stacked }: { stacked?: boolean } = {}) {
  const t = useT();
  const [viewOpen, setViewOpen] = useState(false);
  // A host's "Drawing settings" entry opens this menu where it holds them.
  const settingsOpen = usePanels((s) => s.settingsOpen);
  const menuOpen = viewOpen || settingsOpen;
  const setMenuOpen = (open: boolean) => {
    setViewOpen(open);
    if (!open) usePanels.getState().setSettingsOpen(false);
  };
  useGridState();
  const slot = useContext(DenseSlotContext);
  const tipContent = (
    <div className="space-y-0.5">
      <div className="font-medium">{t('view.menu')}</div>
      <div className="text-muted-foreground">{t('view.menuHint')}</div>
    </div>
  );
  const triggerBtn = stacked ? (
    <Tooltip content={tipContent}>
      <button
        type="button"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label={t('view.menu')}
        aria-expanded={menuOpen}
        style={{ width: slot.button }}
        className={cn(
          'flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-md text-[10px] font-medium leading-tight transition-colors',
          slot.labels ? 'h-12' : 'h-11',
          menuOpen
            ? 'bg-primary text-primary-foreground'
            : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        )}
      >
        <Eye className="size-4" />
        {slot.labels && <span className="max-w-full truncate">{t('view.menu')}</span>}
      </button>
    </Tooltip>
  ) : (
    <Tooltip content={tipContent}>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label={t('view.menu')}
        aria-expanded={menuOpen}
      >
        <Eye />
      </Button>
    </Tooltip>
  );
  return (
    <UpwardPopover
      open={menuOpen}
      onOpenChange={setMenuOpen}
      trigger={triggerBtn}
    >
      <div className="flex flex-col gap-0.5">
        <ZoomDisplayBtn />
        <div className="flex items-center gap-0.5">
          <ZoomOutBtn />
          <ZoomInBtn />
        </div>
        <div aria-hidden className="my-1 h-px bg-border" />
        <div className="flex items-center gap-0.5">
          <FitBtn />
          <GridBtns />
        </div>
        {/* Inline rather than a nested popover — this menu already opens
            upward, and a second layer on top of it would cover its own
            trigger row. */}
        <div aria-hidden className="my-1 h-px bg-border" />
        <DrawingSettings />
        <div aria-hidden className="my-1 h-px bg-border" />
        <HealthControls />
      </div>
    </UpwardPopover>
  );
}

/**
 * Bottom-right view toolbar. Above `dense` (>520px) it renders an expanded
 * row with explicit zoom controls. At `dense` and below it returns null —
 * its content is rendered as an embedded ViewMenuButton inside the unified
 * FloatingToolbar bottom bar so the chrome stays on a single line.
 */
export function ViewToolbar() {
  const { mode } = useBottomBar();
  const readOnly = useEditorStore((s) => s.readOnly);
  // Normally the dense FloatingToolbar hosts the zoom controls, so this bar
  // hides there. In read-only mode the FloatingToolbar isn't rendered, so keep
  // this bar visible in every mode to preserve on-screen zoom/fit buttons.
  if (!readOnly && barAtLeast(mode, 'dense')) return null;
  return <ViewToolbarExpanded mode={mode} />;
}

function ViewToolbarExpanded({ mode }: { mode: BarMode }) {
  // The zoom-% pill goes as soon as the bottom row is short of room — the
  // same step that drops the main toolbar's labels.
  const hidePercentPill = barAtLeast(mode, 'tight');
  const rootRef = useRef<HTMLDivElement>(null);
  useReportBarWidth('right', rootRef);
  const readOnly = useEditorStore((s) => s.readOnly);
  useGridState();

  return (
    // z-50, not z-20: this container is its own stacking context, so the
    // Labels popover can never escape it however high the popover's own
    // z-index is. An embedding app that parks floating chrome over the
    // bottom-right corner — SmartSLD's help/feedback pills are `fixed z-40` —
    // would otherwise cover that popover and make its controls unclickable.
    // A toolbar's transient menu has to win over ambient host decoration.
    // Safe against host side panels: those are expected to move this toolbar
    // aside via `--ole-right-inset`, not to paint over it.
    <div
      ref={rootRef}
      className="absolute z-50"
      style={{
        bottom: 'calc(0.75rem + var(--ole-bottom-inset, 0px) + var(--ole-safe-bottom, 0px))',
        insetInlineEnd: 'calc(0.75rem + var(--ole-safe-end))',
      }}
    >
      <div className="ole-glass flex items-center gap-0.5 rounded-2xl border border-border p-1.5 shadow-sm">
        <ZoomOutBtn />
        {!hidePercentPill && <ZoomDisplayBtn />}
        <ZoomInBtn />
        <div aria-hidden className="mx-0.5 h-4 w-px bg-border" />
        <FitBtn />
        <GridMenuBtn />
        {/* These change the document — omit them in view-only mode. */}
        {!readOnly && <DrawingSettingsBtn iconOnly={hidePercentPill} />}
        {!readOnly && <HealthMenuBtn />}
      </div>
    </div>
  );
}
