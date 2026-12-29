/**
 * The strip over the toolbar: what is in hand, its values or how it is used,
 * and the way out. A tool stays in hand for one wire, symbol or frame after
 * another; on a phone, without an Esc, the strip has the button that ends it.
 */

import { finishDrawingOnPhone } from '../../canvas/touch';
import { useCoarsePointer } from '../../hooks/use-media-query';
import { useNotice } from '../../hooks/use-notice';
import { useT, type LocaleKey } from '../../i18n';
import { termKey } from '../../i18n/circuit-terms';
import { useLibT } from '../../i18n/library';
import { touchKey, withoutKeys } from '../../i18n/touch-terms';
import { cn } from '../../lib/utils';
import { isCircuitDiagram } from '../../model';
import { useEditorStore, type ToolId } from '../../store';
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
  const { text: notice, acts, done } = useNotice();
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
        {acts.length ? <span className="says">{notice}</span> : notice}
        {acts.map((a) => (
          <button
            key={a.label}
            type="button"
            className="ole-b"
            onClick={() => {
              done(notice);
              a.run();
            }}
          >
            {a.label}
          </button>
        ))}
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
  // The circuit tool asks beside the drawing.
  if (tool === 'select' || tool === 'pan' || tool === 'circuit' || (tool === 'place' && !entry)) return null;

  const def = toolFor(tool, circuit);
  return (
    <div
      className={cn('ole-glass ole-f ole-params', coarse && dragging && 'invisible')}
      data-tool={tool}
      role="toolbar"
      aria-label={t(def.name)}
    >
      <b>{tool === 'place' && entry ? libT(`${entry.id}.name`, entry.name) : t(def.name)}</b>
      <span className="sub">{use}</span>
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
