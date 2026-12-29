/**
 * The card of what is selected: what can be changed, then what follows from
 * it, then what only this kind of thing can do. On a wide screen it floats at
 * the top end; on a phone it takes the toolbar's place, one row that scrolls
 * sideways, and unfolds from there.
 */

import { useEffect, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { deleteSelected, deleteSelectedWire } from '../canvas/delete-selection';
import { duplicateHere } from '../canvas/duplicate';
import { usePanels } from '../hooks/use-panels';
import { usePhoneShell } from '../hooks/use-phone';
import { useT } from '../i18n';
import { useEditorStore } from '../store';
import { useCardOverride, type OwnCard } from '../store/card-override';
import { BottomSheet } from './BottomSheet';
import { CircuitCard } from './shell/CircuitCard';
import { CircuitActs, CircuitParts, ToCircuit } from './shell/CircuitParts';
import { useCircuitInHand } from './shell/circuit-in-hand';
import { chooseCardTab, PROPERTIES, useCardContext, useCardTab, type CardContext, type CardTab } from './shell/card-tabs';
import { selectionTitle } from './shell/selection-title';
import { ShortFields } from './shell/ShortFields';
import { Sm, SmDots, Ti } from './shell/icons';
import { useMoreMenu } from './shell/more-menu';
import { useSupplyTabs } from './shell/SupplyTabs';
import { trackPointers, useInspectorWaits } from './inspector-sheet';
import { useInspectorSubject } from './inspector-subject';
import { InspectorSheet } from './InspectorSheet';
import { useKeepSelectionClear } from './keep-selection-clear';
import { PropertyPanel } from './PropertyPanel';
import { SETTINGS, settingsCard } from './settings/open';
import { SettingsCard } from './settings/SettingsCard';

/** Room the card keeps while the checks stand below it, px. */
const MIN_ABOVE_CHECKS = 200;

export function RightPanel() {
  useSupplyTabs();
  const t = useT();
  const subject = useInspectorSubject();
  const circuit = useCircuitInHand();
  const phone = usePhoneShell();
  const waits = useInspectorWaits();
  const readOnly = useEditorStore((s) => s.readOnly);
  const clear = useEditorStore((s) => s.clearSelection);
  const table = usePanels((s) => s.mainView === 'table');
  const open = usePanels((s) => s.inspectorOpen);
  const healthHeight = usePanels((s) => (s.healthOpen ? s.healthHeight : 0));
  const own = useCardOverride((s) => s.card);
  // The editor goes, and with it what was about its drawing.
  useEffect(() => () => useCardOverride.getState().close(), []);
  const nothing = subject === null || waits || table || (readOnly && subject.sheetId !== null);
  // What is set of a sheet is in the settings; on a phone behind its line.
  const card = own && (nothing || !own.yields) ? own : !phone && !nothing && subject.sheetId ? settingsCard() : null;
  const none = nothing || card !== null;
  const at = useCardContext(circuit);
  const { tabs, open: tab } = useCardTab(at);
  const ref = useRef<HTMLElement>(null);
  const covers = phone && !none;

  useEffect(() => trackPointers(), []);
  // One card at a time: that of what is selected now.
  const replaced = own?.id === SETTINGS && !nothing && subject.sheetId === null;
  useEffect(() => {
    if (replaced) useCardOverride.getState().close(SETTINGS);
  }, [replaced]);
  // The next thing selected starts with its line again.
  useEffect(() => {
    if (none) usePanels.getState().setInspectorOpen(false);
  }, [none]);
  useEffect(() => {
    usePanels.setState({ cardCoversBar: covers });
    return () => usePanels.setState({ cardCoversBar: false });
  }, [covers]);
  const column = !phone && (card !== null || !none);
  useLayoutEffect(() => {
    if (!column || !ref.current) return;
    const el = ref.current;
    const measure = () => usePanels.setState({ cardHeight: el.offsetHeight, cardWidth: el.offsetWidth });
    measure();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    watch?.observe(el);
    return () => {
      watch?.disconnect();
      usePanels.setState({ cardHeight: 0, cardWidth: 0 });
    };
  }, [column]);
  useKeepSelectionClear(card ? (phone ? 'sheet' : 'column') : none ? null : !phone ? 'column' : open ? 'sheet' : 'line');

  if (card && phone) return <OwnSheet key={card.id} card={card} />;
  if (card) {
    const close = () => {
      useCardOverride.getState().close(card.id);
      if (card.id === SETTINGS) clear();
    };
    return (
      <Column own={ref} title={titleOf(card)} closeLabel={t('common.close')} onClose={close} above={healthHeight}>
        <div key={card.id} className="ole-card-body">
          <div>{card.body}</div>
        </div>
      </Column>
    );
  }
  if (none || !at) return null;
  const { sheetId } = subject;
  const title = selectionTitle(t, subject, circuit);
  const body = sheetId ? (
    <SettingsCard />
  ) : circuit ? (
    <CircuitCard key={circuit.circuit.id} circuit={circuit.circuit} />
  ) : (
    <PropertyPanel />
  );
  /** What of the circuit is selected, or the way back to it. */
  const parts = (row: boolean) => (circuit ? <CircuitParts at={circuit} row={row} /> : <ToCircuit />);
  // A drawing that is only looked at: the same rows, and nothing to press.
  const shown = tab ? (
    <div className="ole-card-tab">
      <tab.Component at={at} row={false} />
    </div>
  ) : readOnly ? (
    <fieldset disabled className="ole-ro">
      {body}
    </fieldset>
  ) : (
    body
  );

  if (phone) {
    if (open) {
      return (
        <InspectorSheet title={title} count={null}>
          {parts(false)}
          <Tabs at={at} tabs={tabs} open={tab} />
          <div className="ole-card-body">{shown}</div>
          {circuit && !readOnly && !tab && <CircuitActs at={circuit} />}
        </InspectorSheet>
      );
    }
    return (
      <aside aria-label={title} data-ole-bottom-chrome="card" className="ole-glass ole-f ole-card phone ole-inspector-peek">
        <header>
          <h2 dir="auto">{title}</h2>
          {!readOnly && !sheetId && <Acts />}
          <button type="button" className="x" aria-label={t('card.unselect')} onClick={clear}>
            <Sm name="close" />
          </button>
        </header>
        <Tabs at={at} tabs={tabs} open={tab} />
        <div className="fs" key={tab?.id}>
          {!tab && parts(true)}
          {tab ? <tab.Component at={at} row /> : circuit ? <CircuitCard circuit={circuit.circuit} row /> : <ShortFields />}
          {!readOnly && !tab && (
            <button type="button" className="ole-b" onClick={() => usePanels.getState().setInspectorOpen(true)}>
              {t('card.all')}
            </button>
          )}
        </div>
      </aside>
    );
  }

  return (
    <Column own={ref} title={title} closeLabel={t('card.unselect')} onClose={clear} above={healthHeight}>
      {parts(false)}
      <Tabs at={at} tabs={tabs} open={tab} />
      <div className="ole-card-body">{shown}</div>
      {circuit && !readOnly && !tab && <CircuitActs at={circuit} />}
    </Column>
  );
}

/** The card on a wide screen. */
function Column({
  own,
  title,
  closeLabel,
  onClose,
  above,
  children,
}: {
  own: Ref<HTMLElement>;
  title: string;
  closeLabel: string;
  onClose: () => void;
  /** Height of the checks, which stand at its foot while they are open: it
   *  ends there. */
  above: number;
  children: ReactNode;
}) {
  const top = '72px + var(--ole-safe-top, 0px)';
  return (
    <aside
      ref={own}
      aria-label={title}
      // Fit view keeps the drawing out from under it.
      data-ole-occludes=""
      className="ole-glass ole-f ole-card ole-right-panel"
      style={{
        maxHeight: above
          ? `max(${MIN_ABOVE_CHECKS}px, calc(100% - (${top}) - ${above}px - 8px))`
          : `calc(100% - (${top}) - var(--ole-foot))`,
      }}
    >
      <header>
        <h2 dir="auto">{title}</h2>
        <button type="button" className="x" aria-label={closeLabel} title={closeLabel} onClick={onClose}>
          <Sm name="close" />
        </button>
      </header>
      {children}
    </aside>
  );
}

const titleOf = ({ title }: OwnCard) => (typeof title === 'string' ? title : title());

/** A block's own card on a phone. */
function OwnSheet({ card }: { card: OwnCard }) {
  const close = () => useCardOverride.getState().close(card.id);
  return (
    <BottomSheet title={titleOf(card)} className="z-40" onDismiss={close} onClose={close}>
      <div className="ole-card-body">
        <div>{card.body}</div>
      </div>
    </BottomSheet>
  );
}

/** What the card shows, when there is a choice. */
function Tabs({ at, tabs, open }: { at: CardContext; tabs: readonly CardTab[]; open: CardTab | null }) {
  const t = useT();
  if (!tabs.length) return null;
  const all = [{ id: PROPERTIES, label: 'props.title' as const }, ...tabs];
  const now = open?.id ?? PROPERTIES;
  return (
    <div className="ole-tabs" role="tablist">
      {all.map((x) => (
        <button
          key={x.id}
          type="button"
          role="tab"
          aria-selected={x.id === now}
          tabIndex={x.id === now ? 0 : -1}
          onClick={() => chooseCardTab(x.id, at.kind)}
          onKeyDown={(e) => {
            const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
            if (!step) return;
            // Not the device on the drawing.
            e.preventDefault();
            e.stopPropagation();
            const way = getComputedStyle(e.currentTarget).direction === 'rtl' ? -step : step;
            const i = (all.findIndex((y) => y.id === now) + way + all.length) % all.length;
            chooseCardTab(all[i].id, at.kind);
            (e.currentTarget.parentElement?.children[i] as HTMLElement | undefined)?.focus();
          }}
        >
          {t(x.label)}
        </button>
      ))}
    </div>
  );
}

/** What the bar beside the selection has, on a phone: in the card's head. */
function Acts() {
  const t = useT();
  const more = useMoreMenu();
  const s = useEditorStore();
  const wire = s.selection.length + s.selectedAnnotations.length === 0;
  const turns = s.selection.some((id) => s.internal.elements.get(id)?.libraryDef);
  const del = () => (s.selectedWire && wire ? deleteSelectedWire() : s.selectedNode && wire ? s.deleteSelectedNode() : deleteSelected());
  return (
    <span className="acts">
      {!wire && (
        <button type="button" aria-label={t('menu.duplicate')} onClick={duplicateHere}>
          <Sm name="copy" />
        </button>
      )}
      {turns && (
        <button type="button" aria-label={t('ctx.rotate')} onClick={() => s.rotateSelection(90)}>
          <Sm name="rotate" />
        </button>
      )}
      <button type="button" aria-label={t('ctx.delete')} onClick={del}>
        <Sm name="bin" />
      </button>
      {!wire && (
        <button type="button" aria-label={t('tool.more')} aria-haspopup="menu" onClick={(e) => more(e.currentTarget)}>
          <SmDots />
        </button>
      )}
      <button type="button" aria-label={t('tool.undo')} onClick={s.undo} disabled={s.past.length === 0}>
        <Ti name="undo" />
      </button>
    </span>
  );
}
