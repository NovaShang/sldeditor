/**
 * The strip over the toolbar: what is in hand, its values or how it is used,
 * and the way out. A tool stays in hand for one wire, symbol or frame after
 * another; on a phone, without an Esc, the strip has the button that ends it.
 */

import { useState } from 'react';
import { finishDrawingOnPhone } from '../../canvas/touch';
import { libraryById } from '../../element-library';
import { useCoarsePointer } from '../../hooks/use-media-query';
import { useNotice } from '../../hooks/use-notice';
import { useT, type LocaleKey } from '../../i18n';
import { termKey } from '../../i18n/circuit-terms';
import { useLibT } from '../../i18n/library';
import { touchKey, withoutKeys } from '../../i18n/touch-terms';
import { CIRCUIT_LOADS, takesPower } from '../../lib/circuits';
import { cn } from '../../lib/utils';
import { isCircuitDiagram } from '../../model';
import { useEditorStore, type ToolId } from '../../store';
import { useCircuitDraft } from '../../store/circuit-draft';
import { addCircuitNow } from './add-circuit';
import { toolFor } from './tools';

const NOTE_USE: Partial<Record<ToolId, LocaleKey>> = {
  text: 'mode.text',
  rect: 'mode.rect',
  ellipse: 'mode.ellipse',
  enclosure: 'mode.enclosure',
  line: 'mode.line',
  table: 'mode.table',
  junction: 'mode.junction',
};
/** What a finger does with the tools that do not simply draw by dragging. */
const TOUCH_USE: Partial<Record<ToolId, LocaleKey>> = {
  place: 'touch.placeHint',
  wire: 'touch.wireHint',
  junction: 'mode.junctionTouch',
  text: 'touch.textHint',
};

function useUse(phone: boolean): string | null {
  const t = useT();
  const coarse = useCoarsePointer();
  const tool = useEditorStore((s) => s.activeTool);
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const placeFrom = useEditorStore((s) => s.placeFromTerminal);
  const contactOf = useEditorStore((s) => s.placeTemplate?.tag);
  const wireFrom = useEditorStore((s) => s.wireDragFrom);
  const busStart = useEditorStore((s) => s.busbarDrawStart);
  if (phone && coarse) return t(TOUCH_USE[tool] ?? 'touch.dragHint');
  const say = (key: LocaleKey) => {
    const text = t(touchKey(termKey(key, circuit), coarse));
    return coarse ? withoutKeys(text) : text;
  };
  switch (tool) {
    case 'wire':
      return say(wireFrom ? 'mode.wireDragging' : 'mode.wireInit');
    case 'busbar':
      return say(busStart ? 'mode.busDragging' : 'mode.busInit');
    case 'place':
      if (placeFrom) return t('mode.placeFromTerm');
      return contactOf ? t('mode.placeContact', { tag: contactOf }) : say('mode.placeNormal');
    default: {
      const key = NOTE_USE[tool];
      return key ? say(key) : null;
    }
  }
}

export function ParamStrip({ phone }: { phone: boolean }) {
  const t = useT();
  const libT = useLibT();
  const coarse = useCoarsePointer();
  const notice = useNotice((s) => s.text);
  const tool = useEditorStore((s) => s.activeTool);
  const entry = useEditorStore((s) => (s.placeKind ? s.internal.library.get(s.placeKind) : undefined));
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const editing = useEditorStore((s) => (s.editingCell ? 'cell' : s.editingAnnotation ? 'text' : null));
  const dragging = useEditorStore((s) => s.wireDragFrom != null || s.placeFromTerminal != null);
  const use = useUse(phone);

  // What just happened comes before what could be done next.
  if (notice) {
    return (
      <div role="status" className="ole-glass ole-f ole-params">
        {notice}
      </div>
    );
  }
  if (editing) {
    const text = t(editing === 'cell' ? 'mode.cellEditing' : 'mode.annEditing');
    return (
      <div className="ole-glass ole-f ole-params">
        <span className="sub">{coarse ? withoutKeys(text) : text}</span>
      </div>
    );
  }
  if (tool === 'select' || tool === 'pan' || (tool === 'place' && !entry)) return null;

  const def = toolFor(tool, circuit);
  return (
    <div
      className={cn('ole-glass ole-f ole-params', coarse && dragging && 'invisible')}
      data-tool={tool}
      role="toolbar"
      aria-label={t(def.name)}
    >
      <b>{tool === 'place' && entry ? libT(`${entry.id}.name`, entry.name) : t(def.name)}</b>
      {tool === 'circuit' ? <CircuitFields /> : <span className="sub">{use}</span>}
      {phone || coarse ? (
        <button
          type="button"
          className="ole-b"
          onClick={() => (phone ? finishDrawingOnPhone() : useEditorStore.getState().setActiveTool('select'))}
        >
          {t('touch.done')}
        </button>
      ) : (
        <em>{t('bar.esc')}</em>
      )}
    </div>
  );
}

function CircuitFields() {
  const t = useT();
  const libT = useLibT();
  const { load, powerKw, lengthM } = useCircuitDraft();
  return (
    <>
      <label>
        {t('circ.load')}
        <select
          className="ole-fi wide"
          value={load}
          onChange={(e) => useCircuitDraft.setState({ load: e.target.value })}
        >
          {CIRCUIT_LOADS.map((l) => (
            <option key={l} value={l}>
              {libT(`${l}.name`, libraryById[l]?.name ?? l)}
            </option>
          ))}
        </select>
      </label>
      {takesPower(load) && (
        <NumberField label={`${t('circ.power')} kW`} value={powerKw} max={10000} onChange={(powerKw) => useCircuitDraft.setState({ powerKw })} />
      )}
      <NumberField label={`${t('circ.length')} m`} value={lengthM} max={10000} onChange={(lengthM) => useCircuitDraft.setState({ lengthM })} />
      <button type="button" className="ole-b p" onClick={() => addCircuitNow(t, libT)}>
        {t('circ.add')}
      </button>
    </>
  );
}

function NumberField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  const t = useT();
  const libT = useLibT();
  const [text, setText] = useState<string | null>(null);
  return (
    <label>
      {label}
      <input
        className="ole-fi"
        inputMode="decimal"
        value={text ?? String(value)}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value);
          const n = parseFloat(e.target.value.replace(',', '.'));
          if (n > 0 && n <= max) onChange(n);
        }}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== 'Escape') return;
          e.stopPropagation();
          e.currentTarget.blur();
          if (e.key === 'Enter') addCircuitNow(t, libT);
        }}
      />
    </label>
  );
}
