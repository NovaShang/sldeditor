/**
 * What the canvas menu offers: the commands of the thing under the pointer,
 * the most used first, and only those that can do something here. The empty
 * canvas has its own: paste, insert, the view, undo.
 */

import {
  AlignStartVertical,
  BoxSelect,
  Clipboard,
  Copy,
  CopyPlus,
  FlipHorizontal,
  Maximize2,
  Network,
  Redo2,
  Replace,
  RotateCw,
  Scan,
  Scissors,
  Search,
  SlidersHorizontal,
  Spline,
  Trash2,
  Undo2,
  Unplug,
} from 'lucide-react';
import { arrangeItems } from '../components/arrange-items';
import { addContactItems } from '../components/contact-actions';
import type { ContextMenuEntry, ContextMenuItem } from '../components/ContextMenu';
import { openChangeKind, openQuickInsert } from '../components/quick-insert-state';
import { requestSheetDelete } from '../components/sheet-delete';
import { usePanels } from '../hooks/use-panels';
import { shortcut, type LocaleKey } from '../i18n';
import { hasContent } from '../model';
import { arrangeable, useEditorStore, wiresOfNode } from '../store';
import { DELETE_CLOSES_WIRE, healSeries } from '../store/series';
import { cutSelected, deleteSelected } from './delete-selection';
import { duplicateHere } from './duplicate';
import { fillsWindow } from './fills-window';
import { fitToContent } from './fit-to-content';
import { FULL_SIZE } from './full-size';
import { hitNode, hitWire } from './hit-test';
import { pasteHere } from './paste';
import { selectAll } from './select-all';
import { fitSelection, zoomTo } from './zoom';

type T = (key: LocaleKey, params?: Record<string, string | number>) => string;
type Group = (ContextMenuItem | false | '' | null | undefined)[];

/** Groups with a line between them; empty ones leave none behind. */
function grouped(groups: Group[]): ContextMenuEntry[] {
  return groups
    .map((g) => g.filter((i): i is ContextMenuItem => !!i))
    .filter((g) => g.length > 0)
    .flatMap((g, i) => (i === 0 ? g : [{ type: 'separator' } as const, ...g]));
}

export interface MenuPlace {
  x: number;
  y: number;
  target: EventTarget | null;
  /** Nothing drawn is under the pointer, nor a selection around it. */
  empty: boolean;
  /** Opens a menu in place of this one. */
  open: (items: ContextMenuEntry[]) => void;
}

export function menuItems(t: T, { x, y, target, empty, open }: MenuPlace): ContextMenuEntry[] {
  const s = useEditorStore.getState();
  const store = () => useEditorStore.getState();
  const zoomKeys = (keys: string) => (fillsWindow() ? shortcut(keys) : undefined);

  const paste: Group[number] = s.clipboard && {
    label: t('menu.pasteHere'),
    shortcut: shortcut('mod+V'),
    icon: Clipboard,
    onSelect: () => pasteHere([x, y]),
  };
  const insert: ContextMenuItem = {
    label: t('menu.insertSymbol'),
    shortcut: '/',
    icon: Search,
    onSelect: () => openQuickInsert(x, y),
  };

  if (empty) {
    const drawn = hasContent(s.diagram);
    return grouped([
      [paste, insert],
      [
        drawn && { label: t('view.fit'), shortcut: zoomKeys('shift+1'), icon: Maximize2, onSelect: () => fitToContent() },
        { label: t('menu.zoomFull'), shortcut: zoomKeys('mod+0'), icon: Scan, onSelect: () => zoomTo(FULL_SIZE) },
        drawn && { label: t('menu.selectAll'), shortcut: shortcut('mod+A'), icon: BoxSelect, onSelect: selectAll },
      ],
      [
        s.past.length > 0 && { label: t('menu.undo'), shortcut: shortcut('mod+Z'), icon: Undo2, onSelect: () => store().undo() },
        s.future.length > 0 && { label: t('menu.redo'), shortcut: shortcut('mod+shift+Z'), icon: Redo2, onSelect: () => store().redo() },
      ],
      [{ label: t('view.settings'), icon: SlidersHorizontal, onSelect: () => usePanels.getState().setSettingsOpen(true) }],
    ]);
  }

  const things = s.selection.length + s.selectedAnnotations.length;
  if (things === 0) {
    const nodeId = hitNode(target);
    const wireId = nodeId ? hitWire(target) : null;
    if (wireId && nodeId) {
      const wire = s.diagram.wires?.find((w) => w.id === wireId);
      // Every wire on the same potential: one busbar's worth of feeders.
      const joined = wiresOfNode(s.diagram, s.internal, nodeId).length;
      return grouped([
        [insert],
        [
          !!wire?.path && { label: t('ctx.resetWirePath'), icon: Spline, onSelect: () => store().resetWirePath(wireId) },
          joined > 1 && { label: t('props.selectWholeNode'), icon: Network, onSelect: () => store().setSelectedNode(nodeId) },
        ],
        [
          {
            label: t('menu.disconnect'),
            shortcut: shortcut('del'),
            icon: Trash2,
            destructive: true,
            onSelect: () => {
              store().setSelectedWire(wireId);
              store().deleteSelectedWire();
            },
          },
          joined > 1 && {
            label: t('menu.disconnectAll', { n: joined }),
            icon: Unplug,
            destructive: true,
            onSelect: () => {
              store().setSelectedNode(nodeId);
              store().deleteSelectedNode();
            },
          },
        ],
      ]);
    }
    const sheet = s.selectedSheet;
    return grouped([
      [paste],
      [
        sheet && {
          label: t('sheet.delete'),
          shortcut: shortcut('del'),
          icon: Trash2,
          destructive: true,
          onSelect: () => requestSheetDelete(sheet, { x, y }),
        },
      ],
    ]);
  }

  const ids = new Set(s.selection);
  // Joints and buses have no way round to turn.
  const devices = s.selection.filter((id) => s.internal.elements.get(id)?.libraryDef);
  const sole = things === 1 ? (devices[0] ?? null) : null;
  const movedLabel = [...s.diagram.elements, ...(s.diagram.buses ?? [])].some((e) => ids.has(e.id) && e.labelOffset !== undefined);
  const inWire =
    s.selection.some((id) => (s.internal.junctions.get(id)?.degree ?? 0) > 1) ||
    (s.selection.length > 0 && healSeries(s.diagram, s.internal, ids).wires.length > 0);
  return grouped([
    s.selection.length === 1 ? addContactItems(t, s.selection[0]) : [],
    [
      { label: t('menu.cut'), shortcut: shortcut('mod+X'), icon: Scissors, onSelect: () => cutSelected() },
      { label: t('menu.copy'), shortcut: shortcut('mod+C'), icon: Copy, onSelect: () => store().copySelection() },
      paste,
      { label: t('menu.duplicate'), shortcut: shortcut('mod+D'), icon: CopyPlus, onSelect: duplicateHere },
    ],
    [
      devices.length > 0 && { label: t('menu.rotate'), shortcut: 'R', icon: RotateCw, onSelect: () => store().rotateSelection(90) },
      devices.length > 0 && { label: t('menu.mirror'), shortcut: 'M', icon: FlipHorizontal, onSelect: () => store().mirrorSelection() },
      arrangeable(s.diagram, s.internal, s.selection, s.selectedAnnotations).align && {
        label: t('arrange.menu'),
        icon: AlignStartVertical,
        onSelect: () => open(arrangeItems(t)),
      },
      sole && { label: t('kind.menu'), icon: Replace, onSelect: () => openChangeKind(sole, x, y) },
      movedLabel && { label: t('menu.resetLabel'), icon: Undo2, onSelect: () => store().resetSelectionLabelOffset() },
    ],
    [{ label: t('view.fitSelection'), shortcut: zoomKeys('shift+2'), icon: Scan, onSelect: fitSelection }],
    [
      { label: t('menu.delete'), shortcut: shortcut('del'), icon: Trash2, destructive: true, onSelect: () => deleteSelected() },
      // What Delete does not do by itself (see `DELETE_CLOSES_WIRE`).
      inWire && {
        label: t(DELETE_CLOSES_WIRE ? 'menu.deleteWithWire' : 'menu.deleteCloseWire'),
        shortcut: shortcut('shift+del'),
        icon: Trash2,
        destructive: true,
        onSelect: () => deleteSelected({ closeWires: !DELETE_CLOSES_WIRE }),
      },
    ],
  ]);
}
