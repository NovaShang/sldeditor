/**
 * The bar at the top end: which sheet, which view of it (the drawing or the
 * table of its circuits), and behind the eye how it is shown. On a phone the
 * views and the settings share one menu.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { FULL_SIZE, fitToContent, getScale, subscribeScale } from '../canvas';
import { fillsWindow } from '../canvas/fills-window';
import { useGrid } from '../canvas/grid';
import { addSheetLikeLast, goToSheet, useSheetInView } from '../canvas/sheet-nav';
import { zoomIn, zoomOut, zoomTo } from '../canvas/zoom';
import { libraryEntries } from '../element-library';
import { useTimelyHealth } from '../health/pace';
import { openProblems } from '../health/use-health';
import { useHostActions } from '../hooks/use-host-actions';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { shortcut, useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { LABEL_FONT_SIZE, LABEL_FONT_SIZE_MAX, LABEL_FONT_SIZE_MIN, resolveLabelFontSize } from '../lib/element-labels';
import { isTypingKeyEvent, latinKey } from '../lib/text-entry';
import { cn } from '../lib/utils';
import { diagramTypeOf, PAPER_LABEL, type DiagramType, type LabelMode, type SymbolStandard } from '../model';
import { entryFitsDiagramType } from '../model/diagram-type';
import { useEditorStore } from '../store';
import {
  LABEL_SIZES,
  setLabelFontSize,
  setLabelMode,
  setSymbolStandard,
  setWireHops,
  stepLabelFontSize,
} from './shell/drawing-settings';
import { DownCaret, Sm } from './shell/icons';
import { MenuItem, MenuSeg, MenuSwitch, ShellMenu } from './shell/ShellMenu';
import { Tooltip } from './ui/tooltip';

/** Shows and hides the grid, and its keys: G to see it, Shift+G to snap. */
function useGridState(): void {
  const shown = useGrid((s) => s.shown);
  useEffect(() => {
    document.querySelector('.ole-canvas-root')?.classList.toggle('hide-grid', !shown);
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

export function ViewToolbar() {
  const t = useT();
  useGridState();
  const phone = usePhoneShell();
  // Only a single-line diagram has circuits to put in a table.
  const hasTable = useEditorStore((s) => diagramTypeOf(s.diagram) === 'sld');
  const view = usePanels((s) => s.mainView);
  const setView = usePanels((s) => s.setMainView);
  // Its open state is shared: a host has an entry for it in its own menu.
  const open = usePanels((s) => s.settingsOpen);
  const setOpen = usePanels((s) => s.setSettingsOpen);
  const eye = useRef<HTMLButtonElement>(null);
  const table = hasTable && view === 'table';
  useEffect(() => {
    if (!hasTable) setView('drawing');
  }, [hasTable, setView]);
  // A host that shows another drawing starts with the drawing.
  useEffect(() => () => setView('drawing'), [setView]);

  const views = [
    ['drawing', t('viewbar.drawing')],
    ['table', t('viewbar.table')],
  ] as const;
  const menu = open && (
    <ShellMenu anchor={eye} onClose={() => setOpen(false)} label={t('viewbar.show')} className="ole-eye">
      {phone && hasTable && (
        <>
          {views.map(([v, name]) => (
            <MenuItem
              key={v}
              on={view === v}
              onClick={() => {
                setView(v);
                setOpen(false);
              }}
            >
              {name}
            </MenuItem>
          ))}
          <hr />
        </>
      )}
      <EyeItems close={() => setOpen(false)} />
    </ShellMenu>
  );

  return (
    <div role="toolbar" aria-label={t('view.menu')} data-ole-top-chrome="" className={cn('ole-glass ole-f ole-bar ole-viewbar', phone && 'phone')}>
      <SheetPicker line={!phone} />
      {phone ? (
        <span className="sw">
          <button
            ref={eye}
            type="button"
            data-view-menu=""
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t('view.menu')}
            onClick={() => setOpen(!open)}
          >
            {t(table ? 'viewbar.table' : 'viewbar.drawing')}
            <DownCaret />
          </button>
        </span>
      ) : (
        <>
          {hasTable && (
            <>
              {views.map(([v, name]) => (
                <button key={v} type="button" aria-pressed={view === v} className={cn(view === v && 'on')} onClick={() => setView(v)}>
                  {name}
                </button>
              ))}
              <hr />
            </>
          )}
          <Tooltip content={t('viewbar.show')} disabled={open}>
            <button
              ref={eye}
              type="button"
              data-view-menu=""
              aria-haspopup="menu"
              aria-expanded={open}
              aria-label={t('viewbar.show')}
              onClick={() => setOpen(!open)}
            >
              <Sm name="eye" />
            </button>
          </Tooltip>
        </>
      )}
      {menu}
    </div>
  );
}

/** Which sheet the view is on, and the others. With one sheet there is nothing
 *  to pick. */
function SheetPicker({ line }: { line: boolean }) {
  const t = useT();
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const readOnly = useEditorStore((s) => s.readOnly);
  const at = useSheetInView();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  if (!sheets || sheets.length < 2) return null;
  const go = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <>
      <span className="sw">
        <button ref={btn} type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t('sheet.nameN', { n: at + 1 })}
          <DownCaret />
        </button>
      </span>
      {line && <hr />}
      {open && (
        <ShellMenu anchor={btn} onClose={() => setOpen(false)}>
          {sheets.map((s, i) => (
            <MenuItem
              key={s.id}
              icon={s.orientation === 'portrait' ? 'sheetTall' : 'sheet'}
              on={i === at}
              small={PAPER_LABEL[s.paper]}
              onClick={go(() => goToSheet(i))}
            >
              {t('sheet.nameN', { n: i + 1 })}
              {s.title && <>&emsp;{s.title}</>}
            </MenuItem>
          ))}
          {!readOnly && (
            <>
              <hr />
              <MenuItem icon="plus" onClick={go(addSheetLikeLast)}>
                {t('viewbar.addSheet')}
              </MenuItem>
            </>
          )}
          <div className="hint pointer-coarse:hidden">
            <span>
              {t('viewbar.prev')}
              <kbd>PgUp</kbd>
            </span>
            <span>
              {t('viewbar.next')}
              <kbd>PgDn</kbd>
            </span>
          </div>
        </ShellMenu>
      )}
    </>
  );
}

function EyeItems({ close }: { close: () => void }) {
  const t = useT();
  const libT = useLibT();
  const phone = usePhoneShell();
  const hostItems = useHostActions((s) => s.menuItems);
  const readOnly = useEditorStore((s) => s.readOnly);
  const meta = useEditorStore((s) => s.diagram.meta);
  const type: DiagramType = useEditorStore((s) => diagramTypeOf(s.diagram));
  const setType = useEditorStore((s) => s.setDiagramType);
  const { shown, snap, toggle } = useGrid();
  const markers = usePanels((s) => s.healthMarkers);
  const setMarkers = usePanels((s) => s.setHealthMarkers);
  const problems = openProblems(useTimelyHealth()).length;
  const size = resolveLabelFontSize(meta?.labelFontSize);
  const grid = shown || snap;
  // Read from the library, so the hint cannot promise more than there is.
  const differing = libraryEntries
    .filter((e) => e.variants?.ansi && entryFitsDiagramType(e, type))
    .map((e) => libT(`${e.id}.name`, e.name).replace(/\s*[(（].*$/, ''));
  const setGrid = (on: boolean) => {
    if (shown !== on) toggle('shown');
    if (snap !== on) toggle('snap');
  };
  return (
    <>
      <MenuItem
        keys={fillsWindow() ? '0' : undefined}
        onClick={() => {
          close();
          fitToContent();
        }}
      >
        {t('viewbar.fit')}
      </MenuItem>
      <hr />
      {!readOnly && (
        <>
          <MenuSeg
            label={t('view.diagramType')}
            hint={t('view.diagramTypeHint')}
            value={type}
            options={[
              { value: 'sld', label: t('view.diagramTypeSld') },
              { value: 'circuit', label: t('view.diagramTypeCircuit') },
            ]}
            onChange={setType}
          />
          <MenuSeg<SymbolStandard>
            label={t('view.standard')}
            hint={t('view.standardHint', { names: differing.join(', ') })}
            value={meta?.symbolStandard ?? 'iec'}
            options={[
              { value: 'iec', label: t('view.standardIec') },
              { value: 'ansi', label: t('view.standardAnsi') },
            ]}
            onChange={setSymbolStandard}
          />
          <MenuSeg<LabelMode>
            label={t('view.label')}
            value={meta?.labelMode ?? 'all'}
            options={[
              { value: 'off', label: t('view.labelOff') },
              { value: 'id', label: t('view.labelId') },
              { value: 'all', label: t('view.labelAll') },
            ]}
            onChange={setLabelMode}
          />
          <MenuSeg<number>
            label={t('view.labelSize')}
            value={size}
            options={[
              { value: LABEL_SIZES.s, label: t('viewbar.small') },
              { value: LABEL_SIZES.m, label: t('viewbar.medium') },
              { value: LABEL_SIZES.l, label: t('viewbar.large') },
            ]}
            onChange={setLabelFontSize}
          />
          <MenuSeg<boolean>
            label={t('view.wireCrossing')}
            hint={t('view.wireCrossingHint')}
            value={meta?.wireHops === true}
            options={[
              { value: false, label: t('view.wireCrossingGap') },
              { value: true, label: t('view.wireCrossingHop') },
            ]}
            onChange={setWireHops}
          />
          <hr />
        </>
      )}
      <MenuSwitch on={grid} onChange={setGrid} title={`${t('view.gridShow')} G · ${t('view.snap')} ${shortcut('shift+G')}`}>
        {t('viewbar.grid')}
      </MenuSwitch>
      {!readOnly && (
        <MenuSwitch on={markers} onChange={setMarkers} title={t('health.hint')}>
          {t('viewbar.checks')}
        </MenuSwitch>
      )}
      <hr />
      {!readOnly && (
        <>
          <MenuItem
            small={problems > 0 ? <b className="bad">{problems > 99 ? '99+' : problems}</b> : undefined}
            onClick={() => usePanels.getState().setHealthOpen(true)}
          >
            {t('health.title')}
          </MenuItem>
          <MenuItem
            onClick={() => {
              close();
              usePanels.getState().setOutlineOpen(true);
            }}
          >
            {t('outline.title')}
          </MenuItem>
          <Stepper
            label={t('viewbar.sizeExact')}
            value={String(size)}
            less={{ label: t('view.labelSizeSmaller'), run: () => stepLabelFontSize(-1), off: size <= LABEL_FONT_SIZE_MIN }}
            more={{ label: t('view.labelSizeLarger'), run: () => stepLabelFontSize(1), off: size >= LABEL_FONT_SIZE_MAX }}
            reset={{ label: t('view.labelSizeReset'), run: () => setLabelFontSize(LABEL_FONT_SIZE) }}
          />
        </>
      )}
      <Zoom />
      {phone && hostItems.length > 0 && <hr />}
      {phone &&
        hostItems.map((item) => (
          <MenuItem
            key={item.id}
            onClick={() => {
              close();
              item.onSelect();
            }}
          >
            {item.label}
          </MenuItem>
        ))}
    </>
  );
}

function Zoom() {
  const t = useT();
  const scale = useSyncExternalStore(subscribeScale, getScale);
  return (
    <Stepper
      label={t('viewbar.zoom')}
      value={`${Math.round((scale / FULL_SIZE) * 100)}%`}
      less={{ label: t('view.zoomOut'), run: zoomOut }}
      more={{ label: t('view.zoomIn'), run: zoomIn }}
      reset={{ label: t('view.reset'), run: () => zoomTo(FULL_SIZE) }}
    />
  );
}

interface Press {
  label: string;
  run: () => void;
  off?: boolean;
}

/** − value +; a press on the value puts it back. */
function Stepper({ label, value, less, more, reset }: { label: string; value: string; less: Press; more: Press; reset: Press }) {
  const btn = (p: Press, sign: string) => (
    <button type="button" aria-label={p.label} title={p.label} disabled={p.off} onClick={p.run}>
      {sign}
    </button>
  );
  return (
    <div className="st">
      <span>{label}</span>
      <div role="group" aria-label={label} className="sg num">
        {btn(less, '−')}
        <button type="button" className="v" aria-label={reset.label} title={reset.label} onClick={reset.run}>
          {value}
        </button>
        {btn(more, '+')}
      </div>
    </div>
  );
}
