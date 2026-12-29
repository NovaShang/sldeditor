/**
 * The small bar beside the selection: ask the AI, copy, turn (a whole circuit
 * moves one place along the busbar instead), delete, and the rest behind ⋯.
 * Where it stands is `useToolbarPlacement`'s business. A phone has these in
 * the head of the card.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { deleteSelected, deleteSelectedWire } from '../canvas/delete-selection';
import { duplicateHere } from '../canvas/duplicate';
import { useHostActions } from '../hooks/use-host-actions';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { shortcut, useT } from '../i18n';
import { circuitOf, moveCircuit } from '../lib/circuits';
import { isTypingKeyEvent, latinKey } from '../lib/text-entry';
import { isCircuitDiagram } from '../model';
import { useEditorStore } from '../store';
import { DELETE_CLOSES_WIRE } from '../store/series';
import { ColorMenu } from './ColorMenu';
import { addContactItems, addContactSource } from './contact-actions';
import { useContextMenu, type ContextMenuEntry } from './ContextMenu';
import { useSelectedCircuit } from './shell/circuit-in-hand';
import { useActedOn } from './shell/selection-title';
import { Sm, SmDots } from './shell/icons';
import { useMoreMenu } from './shell/more-menu';
import { Tooltip } from './ui/tooltip';
import { useStrayPress } from './stray-press';
import { useToolbarPlacement } from './use-toolbar-placement';

function Tip({ name, keys, text }: { name: string; keys?: string; text?: string }) {
  return (
    <div>
      <div>
        {name}
        {keys && (
          <kbd dir="ltr" className="pointer-coarse:hidden">
            {keys}
          </kbd>
        )}
      </div>
      {text && <div className="text-muted-foreground">{text}</div>}
    </div>
  );
}

function AskLine({ onDone }: { onDone: (text: string | null) => void }) {
  const t = useT();
  const [text, setText] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) onDone(text.trim());
      }}
    >
      <input
        autoFocus
        dir="auto"
        value={text}
        aria-label={t('card.askAiFor')}
        placeholder={t('card.askAiFor')}
        autoComplete="off"
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onDone(null);
        }}
        onBlur={(e) => {
          if (!text.trim() && !e.currentTarget.form?.contains(e.relatedTarget)) onDone(null);
        }}
      />
      <button type="submit" className="ole-go" aria-label={t('card.askAiSend')}>
        <Sm name="up" />
      </button>
    </form>
  );
}

export function ContextualToolbar() {
  const t = useT();
  const phone = usePhoneShell();
  const table = usePanels((s) => s.mainView === 'table');
  const askAi = useHostActions((s) => s.onAskAi);
  const selection = useEditorStore((s) => s.selection);
  const selectedNode = useEditorStore((s) => s.selectedNode);
  const selectedWire = useEditorStore((s) => s.selectedWire);
  const activeTool = useEditorStore((s) => s.activeTool);
  const rotate = useEditorStore((s) => s.rotateSelection);
  const delNode = useEditorStore((s) => s.deleteSelectedNode);
  const resetWirePath = useEditorStore((s) => s.resetWirePath);
  const wireRenders = useEditorStore((s) => s.internal.wireRenders);
  const wireIsManual = selectedWire != null && wireRenders.get(selectedWire)?.userEdited === true;
  const whole = useSelectedCircuit();
  const more = useMoreMenu();
  /** "circuit breaker F4": every button says what it will act on. */
  const what = useActedOn();

  const [asking, setAsking] = useState(false);
  const about = `${selection.join()}|${selectedWire}|${selectedNode}`;
  const [askedAbout, setAskedAbout] = useState(about);
  if (askedAbout !== about) {
    setAskedAbout(about);
    setAsking(false);
  }

  useStrayPress();
  const ref = useRef<HTMLDivElement>(null);
  const contextMenu = useContextMenu();
  // Re-evaluated on every document change: renaming a coil makes it (or
  // stops it being) a device contacts can be added to.
  const elements = useEditorStore((s) => s.diagram.elements);
  const soleId = selection.length === 1 ? selection[0] : undefined;
  const contactSource = useMemo(
    () => (soleId ? addContactSource(soleId) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [soleId, elements],
  );
  const openContacts = useCallback(() => {
    const bar = ref.current;
    if (!bar || !soleId) return;
    const items = addContactItems(t, soleId);
    if (items.length === 0) return;
    const r = bar.getBoundingClientRect();
    contextMenu.open(r.left, r.bottom + 4, items);
  }, [contextMenu, soleId, t]);

  // C: "add contact" for the selected coil / contactor / timer.
  useEffect(() => {
    if (!contactSource) return;
    const onKey = (e: KeyboardEvent) => {
      if (latinKey(e).toLowerCase() !== 'c') return;
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingKeyEvent(e)) return;
      const st = useEditorStore.getState();
      if (st.readOnly || st.editingElement || st.editingAnnotation) return;
      if (st.activeTool !== 'select' && st.activeTool !== 'pan') return;
      e.preventDefault();
      openContacts();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contactSource, openContacts]);

  const visible =
    !phone &&
    !table &&
    (selection.length > 0 || selectedWire != null || selectedNode != null) &&
    (activeTool === 'select' || activeTool === 'pan');
  useToolbarPlacement(ref, { elements: selection, wire: selectedWire, node: selectedNode, band: whole?.circuit.wireIds }, visible, asking);

  const isWireMode = selection.length === 0 && selectedWire != null;
  const isNodeMode = selection.length === 0 && !isWireMode && selectedNode != null;
  // A joint is a dot, a busbar has no way round: nothing to turn.
  const turns = useEditorStore((s) => s.selection.some((id) => s.internal.elements.get(id)?.libraryDef));
  const onlyJoints = useEditorStore(
    (s) => s.selection.length > 0 && s.selection.every((id) => s.internal.junctions.has(id)),
  );

  const step = (dir: -1 | 1) => {
    const st = useEditorStore.getState();
    const next = moveCircuit(st.diagram, st.internal, selection[0], dir);
    if (next) st.dispatch(() => next);
  };
  const openMore = (at: HTMLElement) => {
    const st = useEditorStore.getState();
    const own = soleId && !isCircuitDiagram(st.diagram) ? circuitOf(st.diagram, st.internal, soleId) : null;
    const extra: ContextMenuEntry[] =
      own && own.ids.length > 1 ? [{ label: t('circ.selectWhole'), onSelect: () => st.setSelection(own.ids) }] : [];
    more(at, extra);
  };

  // The bar becomes a line to write on, in the same place.
  if (asking && askAi && visible) {
    return (
      <div ref={ref} className="ole-glass ole-f ole-sbar ole-say pointer-events-auto">
        <AskLine
          onDone={(text) => {
            setAsking(false);
            if (text) askAi(text);
          }}
        />
      </div>
    );
  }

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label={t(isWireMode ? 'ctx.ariaWire' : isNodeMode ? 'ctx.ariaNode' : 'ctx.ariaElement')}
      className="ole-glass ole-f ole-sbar ole-selection-toolbar pointer-events-auto"
    >
      {askAi && (
        <>
          <button type="button" className="tk" onClick={() => setAsking(true)}>
            <Sm name="chat" />
            <span>{t('card.askAi')}</span>
          </button>
          <hr />
        </>
      )}
      {isWireMode && wireIsManual && selectedWire && (
        <Tooltip content={<Tip name={t('ctx.resetWirePath')} text={t('ctx.resetWirePathHint')} />}>
          <button type="button" onClick={() => resetWirePath(selectedWire)} aria-label={t('ctx.resetWirePath')}>
            <Sm name="spline" />
          </button>
        </Tooltip>
      )}
      {!isNodeMode && !isWireMode && !onlyJoints && (
        <Tooltip content={<Tip name={t('ctx.duplicateIt', { what })} keys={shortcut('mod+D')} text={t('ctx.duplicateHint')} />}>
          <button type="button" onClick={duplicateHere} aria-label={t('ctx.duplicateIt', { what })}>
            <Sm name="copy" />
          </button>
        </Tooltip>
      )}
      {whole ? (
        <>
          <Tooltip content={<Tip name={t('circ.before')} />}>
            <button type="button" onClick={() => step(-1)} aria-label={t('circ.before')}>
              <Sm name="left" />
            </button>
          </Tooltip>
          <Tooltip content={<Tip name={t('circ.after')} />}>
            <button type="button" onClick={() => step(1)} aria-label={t('circ.after')}>
              <Sm name="right" />
            </button>
          </Tooltip>
        </>
      ) : (
        turns && (
          <Tooltip content={<Tip name={t('ctx.rotateIt', { what })} keys="R" text={t('ctx.rotateHint')} />}>
            <button type="button" onClick={() => rotate(90)} aria-label={t('ctx.rotateIt', { what })}>
              <Sm name="rotate" />
            </button>
          </Tooltip>
        )
      )}
      {isWireMode && <ColorMenu selectionKey={selectedWire} />}
      <Tooltip
        content={
          <Tip
            name={t('ctx.deleteIt', { what })}
            keys={shortcut('del')}
            text={t(
              isWireMode
                ? 'ctx.deleteHintWire'
                : isNodeMode
                  ? 'ctx.deleteHintNode'
                  : DELETE_CLOSES_WIRE
                    ? 'ctx.deleteHintClose'
                    : 'ctx.deleteHintElement',
            )}
          />
        }
      >
        <button
          type="button"
          onClick={() => (isWireMode ? deleteSelectedWire() : isNodeMode ? delNode() : deleteSelected())}
          aria-label={t('ctx.deleteIt', { what })}
        >
          <Sm name="bin" />
        </button>
      </Tooltip>
      {!isWireMode && !isNodeMode && (
        <button
          type="button"
          aria-label={t('tool.more')}
          aria-haspopup="menu"
          onClick={(e) => openMore(e.currentTarget)}
        >
          <SmDots />
        </button>
      )}
    </div>
  );
}
