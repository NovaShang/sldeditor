import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Grid2x2,
  Maximize2,
  Minus,
  Plus,
  Stethoscope,
  Type,
} from 'lucide-react';
import { BottomSheet, SheetButton } from './BottomSheet';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { UpwardPopover } from './ui/upward-popover';
import { HealthControls, HealthMenuBtn } from './HealthPanel';
import { usePanels } from '../hooks/use-panels';
import { openProblems } from '../health/use-health';
import { useTimelyHealth } from '../health/pace';
import {
  FULL_SIZE,
  fitToContent,
  getViewportApi,
  getScale,
  subscribeScale,
} from '../canvas';
import {
  barAtLeast,
  DenseSlotContext,
  useBottomBar,
  useReportBarWidth,
  type BarMode,
} from '../hooks/bottom-bar';
import { useT } from '../i18n';
import {
  LABEL_FONT_SIZE,
  LABEL_FONT_SIZE_MAX,
  LABEL_FONT_SIZE_MIN,
  resolveLabelFontSize,
} from '../lib/element-labels';
import { isTypingKeyEvent, latinKey } from '../lib/text-entry';
import { cn } from '../lib/utils';
import { useEditorStore } from '../store';
import { diagramTypeOf, type DiagramType, type LabelMode, type SymbolStandard } from '../model';

/** Stops of the zoom buttons, as shown (1 = 100%). */
const ZOOM_STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((z) => z * FULL_SIZE);
const MIN_SCALE = 0.1;
const MAX_SCALE = 8;

const GRID_STORAGE_KEY = 'ole-grid';

function readGrid(): boolean {
  try {
    const v = window.localStorage.getItem(GRID_STORAGE_KEY);
    return v == null ? true : v === '1';
  } catch {
    return true;
  }
}
function writeGrid(v: boolean): void {
  try {
    window.localStorage.setItem(GRID_STORAGE_KEY, v ? '1' : '0');
  } catch {
    // ignore
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function getCanvasRoot(): HTMLElement | null {
  return document.querySelector('.ole-canvas-root');
}

/** Apply a target scale, anchored at the canvas viewport center. */
function zoomTo(target: number): void {
  const api = getViewportApi();
  const root = getCanvasRoot();
  if (!api || !root) return;
  const rect = root.getBoundingClientRect();
  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const vp = api.getViewport();
  const next = clamp(target, MIN_SCALE, MAX_SCALE);
  const ratio = next / vp.scale;
  api.setViewport({
    tx: cx - (cx - vp.tx) * ratio,
    ty: cy - (cy - vp.ty) * ratio,
    scale: next,
  });
}

function zoomIn(): void {
  const api = getViewportApi();
  if (!api) return;
  const cur = api.getViewport().scale;
  const next = ZOOM_STEPS.find((z) => z > cur + 1e-6) ?? MAX_SCALE;
  zoomTo(next);
}

function zoomOut(): void {
  const api = getViewportApi();
  if (!api) return;
  const cur = api.getViewport().scale;
  let next = MIN_SCALE;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    if (ZOOM_STEPS[i] < cur - 1e-6) {
      next = ZOOM_STEPS[i];
      break;
    }
  }
  zoomTo(next);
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
 * standalone ViewToolbar at wider widths, or the phone's ViewSheet at
 * dense+). Owns the keyboard `G` shortcut so it works regardless of whether
 * the popover happens to be open.
 */
function useGridState(): [boolean, React.Dispatch<React.SetStateAction<boolean>>] {
  const [grid, setGrid] = useState<boolean>(() => readGrid());

  useEffect(() => {
    const root = getCanvasRoot();
    root?.classList.toggle('hide-grid', !grid);
    writeGrid(grid);
  }, [grid]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (latinKey(e).toLowerCase() !== 'g') return;
      if (isTypingKeyEvent(e)) return;
      e.preventDefault();
      setGrid((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return [grid, setGrid];
}

function ZoomOutBtn() {
  const t = useT();
  return (
    <Tooltip
      content={
        <div className="space-y-0.5">
          <div className="font-medium">{t('view.zoomOut')}</div>
          <div className="text-muted-foreground">{t('view.zoomOutHint')}</div>
        </div>
      }
    >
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
    <Tooltip
      content={
        <div className="space-y-0.5">
          <div className="font-medium">{t('view.zoomIn')}</div>
          <div className="text-muted-foreground">{t('view.zoomInHint')}</div>
        </div>
      }
    >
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
    <Tooltip
      content={
        <div className="space-y-0.5">
          <div className="font-medium">{t('view.reset')}</div>
          <div className="text-muted-foreground">
            {t('view.current', { z: percent })}
          </div>
        </div>
      }
    >
      <button
        type="button"
        onClick={() => zoomTo(FULL_SIZE)}
        className="min-w-12 rounded-md px-2 py-1 text-center text-xs tabular-nums text-muted-foreground hover:bg-accent hover:text-accent-foreground"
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
    <Tooltip
      content={
        <div className="space-y-0.5">
          <div className="font-medium">{t('view.fit')}</div>
          <div className="text-muted-foreground">{t('view.fitHint')}</div>
        </div>
      }
    >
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

function GridBtn({
  grid,
  setGrid,
}: {
  grid: boolean;
  setGrid: React.Dispatch<React.SetStateAction<boolean>>;
}) {
  const t = useT();
  return (
    <Tooltip
      content={
        <div className="space-y-0.5">
          <div>
            <span className="font-medium">
              {grid ? t('view.gridHide') : t('view.gridShow')}
            </span>
            <span className="ms-1.5 text-muted-foreground">
              {t('view.gridHotkey')}
            </span>
          </div>
          <div className="text-muted-foreground">
            {grid ? t('view.gridHideHint') : t('view.gridShowHint')}
          </div>
        </div>
      }
    >
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setGrid((v) => !v)}
        aria-label={grid ? t('view.gridHideAria') : t('view.gridShowAria')}
        aria-pressed={grid}
        className={cn(!grid && 'text-muted-foreground/60')}
      >
        <Grid2x2 />
      </Button>
    </Tooltip>
  );
}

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
 * Rendered inline in the phone's view sheet and inside `LabelMenuBtn`'s popover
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
  const standard: SymbolStandard = useEditorStore(
    (s) => s.diagram.meta?.symbolStandard ?? 'iec',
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
      <div className="max-w-[210px] in-[.ole-bottom-sheet]:max-w-none in-[.ole-bottom-sheet]:text-[11px] text-[10px] leading-snug text-muted-foreground">
        {t('view.standardHint')}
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
      <div className="max-w-[210px] in-[.ole-bottom-sheet]:max-w-none in-[.ole-bottom-sheet]:text-[11px] text-[10px] leading-snug text-muted-foreground">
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
      <div className="max-w-[210px] in-[.ole-bottom-sheet]:max-w-none in-[.ole-bottom-sheet]:text-[11px] text-[10px] leading-snug text-muted-foreground">
        {t('view.diagramTypeHint')}
      </div>
    </div>
  );
}

/** Popover trigger wrapping `LabelControls` for the wide (icon-row) toolbar. */
function LabelMenuBtn() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const labelMode: LabelMode = useEditorStore(
    (s) => s.diagram.meta?.labelMode ?? 'all',
  );
  return (
    <UpwardPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Tooltip
          content={
            <div className="space-y-0.5">
              <div className="font-medium">{t('view.label')}</div>
              <div className="text-muted-foreground">{t('view.labelHint')}</div>
            </div>
          }
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setOpen((v) => !v)}
            aria-label={t('view.label')}
            aria-expanded={open}
            className={cn(labelMode === 'off' && 'text-muted-foreground/60')}
          >
            <Type />
          </Button>
        </Tooltip>
      }
    >
      <LabelControls />
      <div aria-hidden className="my-1 h-px bg-border" />
      <DiagramTypeControls />
      <div aria-hidden className="my-1 h-px bg-border" />
      <StandardControls />
      <div aria-hidden className="my-1 h-px bg-border" />
      <WireCrossingControls />
    </UpwardPopover>
  );
}

/**
 * The View button of the phone's bottom bar. What it opens is `ViewSheet`,
 * which stands on its own over the bar.
 */
export function ViewMenuButton() {
  const t = useT();
  const open = usePanels((s) => s.viewOpen || s.healthOpen);
  const slot = useContext(DenseSlotContext);
  return (
    <Tooltip
      content={
        <div className="space-y-0.5">
          <div className="font-medium">{t('view.menu')}</div>
          <div className="text-muted-foreground">{t('view.menuHint')}</div>
        </div>
      }
    >
      <button
        type="button"
        data-view-menu=""
        onClick={() => (open ? closeView() : usePanels.getState().setViewOpen(true))}
        aria-label={t('view.menu')}
        aria-expanded={open}
        style={{ width: slot.button }}
        className={cn(
          'flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-md text-[10px] font-medium leading-tight transition-colors',
          slot.labels ? 'h-12' : 'h-11',
          open
            ? 'bg-primary text-primary-foreground'
            : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        )}
      >
        <Eye className="size-4" />
        {slot.labels && <span className="max-w-full truncate">{t('view.menu')}</span>}
      </button>
    </Tooltip>
  );
}

function closeView(): void {
  const panels = usePanels.getState();
  panels.setViewOpen(false);
  if (panels.healthOpen) panels.setHealthOpen(false);
}

/**
 * Everything the view toolbar has, for the phone's bar, which has room for one
 * button: the zoom, how the drawing is shown, and the drawing check on a page
 * of its own (where a tap on a marker lands too). A tap on the drawing, Esc,
 * the ✕ or a pull down closes it.
 */
export function ViewSheet() {
  const { mode } = useBottomBar();
  const readOnly = useEditorStore((s) => s.readOnly);
  return !readOnly && barAtLeast(mode, 'dense') ? <DenseViewSheet /> : null;
}

function DenseViewSheet() {
  const t = useT();
  // Here, not in the sheet: its shortcut works with the sheet closed.
  const [grid, setGrid] = useGridState();
  const viewOpen = usePanels((s) => s.viewOpen);
  const checks = usePanels((s) => s.healthOpen);
  const open = viewOpen || checks;
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const at = e.target as Element | null;
      if (!at?.closest?.('.ole-view-sheet, [data-view-menu], .ole-health-marker')) closeView();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeView();
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  // Not left open behind the wide layout when the window grows.
  useEffect(() => () => usePanels.getState().setViewOpen(false), []);
  if (!open) return null;
  return (
    <BottomSheet
      key={checks ? 'checks' : 'view'}
      title={t(checks ? 'health.title' : 'view.menu')}
      className="ole-view-sheet z-50"
      onDismiss={closeView}
      onClose={closeView}
      leading={
        checks && (
          <SheetButton
            label={t('view.menu')}
            onClick={() => {
              usePanels.getState().setHealthOpen(false);
              usePanels.getState().setViewOpen(true);
            }}
          >
            <ChevronLeft className="size-5 rtl:rotate-180" />
          </SheetButton>
        )
      }
    >
      {checks ? (
        <div className="px-2 py-2">
          <HealthControls sheet />
        </div>
      ) : (
        <div className="flex flex-col gap-2 px-3 py-2">
          <div className="flex items-center justify-between gap-0.5">
            <ZoomOutBtn />
            <ZoomDisplayBtn />
            <ZoomInBtn />
            <FitBtn />
            <GridBtn grid={grid} setGrid={setGrid} />
          </div>
          <ChecksRow />
          <LabelControls />
          <DiagramTypeControls />
          <StandardControls />
          <WireCrossingControls />
        </div>
      )}
    </BottomSheet>
  );
}

/** The way to the drawing check, with the number of open problems. */
function ChecksRow() {
  const t = useT();
  const count = openProblems(useTimelyHealth()).length;
  return (
    <button
      type="button"
      onClick={() => {
        usePanels.getState().setHealthOpen(true);
        usePanels.getState().setViewOpen(false);
      }}
      className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-border/60 px-3 text-start text-sm active:bg-accent"
    >
      <Stethoscope className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex-1">{t('health.title')}</span>
      {count > 0 && (
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 text-[11px] font-semibold text-white">
          {count > 99 ? '99+' : count}
        </span>
      )}
      <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" />
    </button>
  );
}

/** Fit view within reach of the thumb, on the drawing. */
export function TouchFit() {
  const t = useT();
  return (
    <button
      type="button"
      onClick={fitToContent}
      aria-label={t('view.fit')}
      className="ole-glass pointer-events-auto flex size-[46px] shrink-0 items-center justify-center rounded-2xl border border-border text-muted-foreground shadow-sm active:bg-accent"
    >
      <Maximize2 className="size-5" />
    </button>
  );
}

/**
 * Bottom-right view toolbar. Above `dense` (>520px) it renders an expanded
 * row with explicit zoom controls. At `dense` and below it returns null —
 * its content is a sheet (`ViewSheet`) behind the View button of the unified
 * FloatingToolbar bottom bar, so the chrome stays on a single line.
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
  const [grid, setGrid] = useGridState();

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
        <div aria-hidden className="mx-1 h-4 w-px bg-border" />
        <FitBtn />
        <GridBtn grid={grid} setGrid={setGrid} />
        {/* Label settings mutate the document — omit them in view-only mode. */}
        {!readOnly && <LabelMenuBtn />}
        {!readOnly && <HealthMenuBtn />}
      </div>
    </div>
  );
}
