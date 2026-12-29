/**
 * Everything that is set and not drawn: how the whole drawing is drawn, the
 * sheet, its title block, and how it is looked at here. The first three are
 * saved with the drawing and undone like any edit; the last stays in this
 * browser. A drawing that is only looked at has the last alone.
 */

import { useLayoutEffect, useRef } from 'react';
import { fitToContent } from '../../canvas';
import { fillsWindow } from '../../canvas/fills-window';
import { useGrid } from '../../canvas/grid';
import { useSheetInView } from '../../canvas/sheet-nav';
import { useWheelDevice } from '../../canvas/wheel-device';
import { usePanels } from '../../hooks/use-panels';
import { usePhoneShell } from '../../hooks/use-phone';
import { shortcut, useT } from '../../i18n';
import { LABEL_FONT_SIZE_MAX, LABEL_FONT_SIZE_MIN, resolveLabelFontSize } from '../../lib/element-labels';
import { diagramTypeOf, type DiagramType, type LabelMode, type SymbolStandard } from '../../model';
import { useEditorStore } from '../../store';
import { useCardOverride } from '../../store/card-override';
import { useSettingsGoal } from '../../store/settings-goal';
import { LABEL_SIZES, setContactIndex, setGrid, setLabelFontSize, setLabelMode, setSymbolStandard, setWireHops, useStandardHint } from '../shell/drawing-settings';
import { Short } from '../shell/ShortFields';
import { ZoomStepper } from '../shell/Stepper';
import { Choice, Part, Switch } from './rows';
import { SheetPart, TitlePart } from './SheetPart';

export function SettingsCard() {
  const readOnly = useEditorStore((s) => s.readOnly);
  const sheets = useEditorStore((s) => s.diagram.sheets) ?? [];
  const selected = useEditorStore((s) => s.selectedSheet);
  const inView = useSheetInView();
  const sheet = sheets.find((s) => s.id === selected) ?? sheets[inView];
  const ref = useRef<HTMLDivElement>(null);

  // To the part that was pressed on the drawing. A sheet that is selected
  // otherwise, a new one say, to its own.
  const goal = useSettingsGoal((s) => s.key);
  useLayoutEffect(() => {
    if (!selected) return;
    const part = useSettingsGoal.getState().part ?? 'sheet';
    useSettingsGoal.getState().done();
    const el = ref.current?.querySelector<HTMLElement>(`[data-part="${part}"]`);
    const frame = el && scrollerOf(el);
    if (frame) frame.scrollTop += el.getBoundingClientRect().top - frame.getBoundingClientRect().top;
  }, [selected, goal]);

  return (
    <div ref={ref} className="ole-set">
      {!readOnly && <DrawingPart />}
      {/* By sheet, so that a half-typed text never lands on the next one. */}
      {!readOnly && sheet && <SheetPart key={`s ${sheet.id}`} sheetId={sheet.id} />}
      {!readOnly && sheet && <TitlePart key={`t ${sheet.id}`} sheetId={sheet.id} />}
      <DisplayPart />
    </div>
  );
}

function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

function DrawingPart() {
  const t = useT();
  const meta = useEditorStore((s) => s.diagram.meta);
  const type: DiagramType = useEditorStore((s) => diagramTypeOf(s.diagram));
  const size = resolveLabelFontSize(meta?.labelFontSize);
  /** Pressing what is set already is no edit. */
  const other =
    <T,>(now: T, set: (v: T) => void) =>
    (v: T) => {
      if (v !== now) set(v);
    };
  const standard: SymbolStandard = meta?.symbolStandard ?? 'iec';
  const labels: LabelMode = meta?.labelMode ?? 'all';
  const hops = meta?.wireHops === true;
  return (
    <Part>
      <Choice<DiagramType>
        label={t('view.diagramType')}
        hint={t('view.diagramTypeHint')}
        value={type}
        options={[
          { value: 'sld', label: t('view.diagramTypeSld') },
          { value: 'circuit', label: t('view.diagramTypeCircuit') },
        ]}
        onChange={other(type, useEditorStore.getState().setDiagramType)}
      />
      <Choice<SymbolStandard>
        label={t('view.standard')}
        hint={useStandardHint()}
        value={standard}
        options={[
          { value: 'iec', label: t('view.standardIec') },
          { value: 'ansi', label: t('view.standardAnsi') },
        ]}
        onChange={other(standard, setSymbolStandard)}
      />
      <Choice<LabelMode>
        label={t('view.label')}
        value={labels}
        options={[
          { value: 'off', label: t('view.labelOff') },
          { value: 'id', label: t('view.labelId') },
          { value: 'all', label: t('view.labelAll') },
        ]}
        onChange={other(labels, setLabelMode)}
      />
      <Choice<number>
        label={t('view.labelSize')}
        value={size}
        options={[
          { value: LABEL_SIZES.s, label: t('viewbar.small') },
          { value: LABEL_SIZES.m, label: t('viewbar.medium') },
          { value: LABEL_SIZES.l, label: t('viewbar.large') },
        ]}
        onChange={other(size, setLabelFontSize)}
      >
        <ExactSize size={size} />
      </Choice>
      <Choice<boolean>
        label={t('view.wireCrossing')}
        hint={t('view.wireCrossingHint')}
        value={hops}
        options={[
          { value: false, label: t('view.wireCrossingGap') },
          { value: true, label: t('view.wireCrossingHop') },
        ]}
        onChange={other(hops, setWireHops)}
      />
      {type === 'circuit' && (
        <Switch label={t('view.contactIndex')} hint={t('view.contactIndexHint')} on={meta?.contactIndex === true} onChange={setContactIndex} />
      )}
    </Part>
  );
}

/** The size as a number, for one that is none of the three. */
function ExactSize({ size }: { size: number }) {
  const t = useT();
  return (
    <Short
      label=""
      name={t('viewbar.sizeExact')}
      value={String(size)}
      numeric
      ltr
      onCommit={(v) => {
        const n = Number(v.trim().replace(',', '.'));
        if (!(n > 0)) return false;
        const next = Math.min(LABEL_FONT_SIZE_MAX, Math.max(LABEL_FONT_SIZE_MIN, Math.round(n * 10) / 10));
        if (next === size) return false;
        setLabelFontSize(next);
      }}
    />
  );
}

function DisplayPart() {
  const t = useT();
  const phone = usePhoneShell();
  const readOnly = useEditorStore((s) => s.readOnly);
  const grid = useGrid((s) => s.shown || s.snap);
  const markers = usePanels((s) => s.healthMarkers);
  const setMarkers = usePanels((s) => s.setHealthMarkers);
  const wheel = useWheelDevice((s) => (s.choice !== 'auto' ? s.choice : s.trackpad ? 'pan' : 'zoom'));
  return (
    <Part id="display" title={t('settings.display')}>
      <button
        type="button"
        className="ln"
        onClick={() => {
          // On a phone the card lies over most of it.
          if (phone) useCardOverride.getState().close();
          fitToContent();
        }}
      >
        <span>{t('viewbar.fit')}</span>
        {fillsWindow() && (
          <kbd dir="ltr" className="pointer-coarse:hidden">
            0
          </kbd>
        )}
      </button>
      <ZoomStepper row="ln" />
      <Switch label={t('viewbar.grid')} hint={`${t('view.gridShow')} G · ${t('view.snap')} ${shortcut('shift+G')}`} on={grid} onChange={setGrid} />
      {!readOnly && <Switch label={t('viewbar.checks')} on={markers} onChange={setMarkers} />}
      {!phone && (
        <Choice<'zoom' | 'pan'>
          label={t('settings.wheel')}
          value={wheel}
          options={[
            { value: 'zoom', label: t('settings.wheelZoom') },
            { value: 'pan', label: t('settings.wheelMove') },
          ]}
          onChange={useWheelDevice.getState().choose}
        />
      )}
    </Part>
  );
}
