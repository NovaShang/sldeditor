/**
 * What the card of a selection can show besides its properties: "where it is
 * fed from", "what it feeds". A block registers its tab here; the card shows
 * the row of them as soon as there is more than the properties.
 */

import { useEffect, type ComponentType } from 'react';
import { create } from 'zustand';
import type { LocaleKey } from '../../i18n';
import type { Circuit } from '../../lib/circuits';
import { useEditorStore } from '../../store';

/** Going from one to another of a kind keeps the tab. */
export type CardKind = 'circuit' | 'device' | 'bus' | 'wire' | 'node' | 'junction' | 'note' | 'sheet' | 'several';

export interface CardContext {
  kind: CardKind;
  /** The devices, buses or junctions that are selected, or the wire. */
  ids: readonly string[];
  /** The circuit the card is about, also with one part of it selected. */
  circuit: Circuit | null;
  /** The drawing is only looked at. A tab is not switched off for that, as the
   *  properties are: leave out what changes something. */
  readOnly: boolean;
}

export interface CardTab {
  id: string;
  label: LocaleKey;
  /** Tabs stand by this after the properties, then as they were registered. */
  order?: number;
  when: (at: CardContext) => boolean;
  /** `row`: on a phone, in one row that scrolls sideways. */
  Component: ComponentType<{ at: CardContext; row: boolean }>;
}

/** The properties: always there, always first. */
export const PROPERTIES = 'properties';

interface CardTabsState {
  tabs: readonly CardTab[];
  /** The tab that was chosen, and the kind of thing it was chosen for. */
  chosen: { tab: string; kind: CardKind | 'next' } | null;
}

export const useCardTabs = create<CardTabsState>(() => ({ tabs: [], chosen: null }));

/** Add a tab, or put it in the place of the one with its id. Returns what takes
 *  it away again. */
export function registerCardTab(tab: CardTab): () => void {
  useCardTabs.setState(({ tabs }) => ({
    tabs: [...tabs.filter((x) => x.id !== tab.id), tab].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  }));
  return () => useCardTabs.setState(({ tabs }) => ({ tabs: tabs.filter((x) => x !== tab) }));
}

/** The kind of thing the card is about now. */
let shown: CardKind | undefined;

export const chooseCardTab = (tab: string, kind: CardKind): void => useCardTabs.setState({ chosen: { tab, kind } });

/** Select something else from inside a tab and stay in it, whatever kind it is:
 *  a press on a level of the supply path. `tab`: go to that one. */
export function selectInCardTab(select: () => void, tab?: string): void {
  const { chosen } = useCardTabs.getState();
  const to = tab ?? chosen?.tab;
  const key = selectionKey(useEditorStore.getState());
  if (to) useCardTabs.setState({ chosen: { tab: to, kind: 'next' } });
  select();
  // Selected already: nothing new will come for it.
  if (to && shown && selectionKey(useEditorStore.getState()) === key) chooseCardTab(to, shown);
}

type Selection = Pick<
  ReturnType<typeof useEditorStore.getState>,
  'selection' | 'selectedWire' | 'selectedNode' | 'selectedAnnotations' | 'selectedSheet'
>;
const selectionKey = (s: Selection) =>
  [s.selection.join(), s.selectedWire, s.selectedNode, s.selectedAnnotations.join(), s.selectedSheet].join('|');

/** What the card is about; null when nothing is selected. */
export function useCardContext(inHand: { circuit: Circuit; part?: string } | null): CardContext | null {
  const circuit = inHand?.circuit ?? null;
  const selection = useEditorStore((s) => s.selection);
  const wire = useEditorStore((s) => s.selectedWire);
  const node = useEditorStore((s) => s.selectedNode);
  const notes = useEditorStore((s) => s.selectedAnnotations.length);
  const sheet = useEditorStore((s) => s.selectedSheet);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const at = (kind: CardKind, ids: readonly string[]): CardContext => ({ kind, ids, circuit, readOnly });
  if (sheet) return at('sheet', []);
  // One device of it is still a device: the tab stays from it to the next, and
  // with the second press.
  if (circuit && (!inHand?.part || !selection.length)) return at('circuit', circuit.ids);
  if (selection.length + notes > 1) return at('several', selection);
  const [id] = selection;
  if (id) return at(internal.buses.has(id) ? 'bus' : internal.junctions.has(id) ? 'junction' : 'device', selection);
  if (notes) return at('note', []);
  if (wire) return at('wire', [wire]);
  return node ? at('node', []) : null;
}

/** The tabs there are for `at`, and the one that is open. Null: the properties. */
export function useCardTab(at: CardContext | null): { tabs: readonly CardTab[]; open: CardTab | null } {
  const all = useCardTabs((s) => s.tabs);
  const chosen = useCardTabs((s) => s.chosen);
  const kind = at?.kind;
  const key = useEditorStore(selectionKey);
  useEffect(() => {
    shown = kind;
    const now = useCardTabs.getState().chosen;
    if (!now) return;
    if (!kind) useCardTabs.setState({ chosen: null });
    else if (now.kind === 'next') useCardTabs.setState({ chosen: { ...now, kind } });
    else if (now.kind !== kind) useCardTabs.setState({ chosen: null });
  }, [kind, key]);
  if (!at) return { tabs: [], open: null };
  const tabs = all.filter((x) => x.when(at));
  const mine = chosen && (chosen.kind === 'next' || chosen.kind === kind) ? chosen.tab : PROPERTIES;
  return { tabs, open: tabs.find((x) => x.id === mine) ?? null };
}
