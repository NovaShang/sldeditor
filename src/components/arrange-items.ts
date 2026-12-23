/** The align and distribute commands as menu entries: the right-click menu and
 *  the button of the selection toolbar open the same list. */

import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
} from 'lucide-react';
import { arrangeSelection } from '../canvas/arrange-selection';
import { ARRANGE_KEYS } from '../canvas/useKeyboardShortcuts';
import type { LocaleKey } from '../i18n';
import { ALT, SHIFT } from '../lib/platform-keys';
import { arrangeable, useEditorStore, type ArrangeOp } from '../store';
import type { ContextMenuEntry } from './ContextMenu';

const OPS: readonly (readonly [ArrangeOp, React.ComponentType<{ className?: string }>] | null)[] = [
  ['left', AlignStartVertical],
  ['centerX', AlignCenterVertical],
  ['right', AlignEndVertical],
  null,
  ['top', AlignStartHorizontal],
  ['centerY', AlignCenterHorizontal],
  ['bottom', AlignEndHorizontal],
  null,
  ['distributeX', AlignHorizontalSpaceAround],
  ['distributeY', AlignVerticalSpaceAround],
];

export function arrangeItems(t: (key: LocaleKey) => string): ContextMenuEntry[] {
  const { diagram, internal, selection, selectedAnnotations } = useEditorStore.getState();
  const { distribute } = arrangeable(diagram, internal, selection, selectedAnnotations);
  return OPS.map((o): ContextMenuEntry => {
    if (!o) return { type: 'separator' };
    const [op, icon] = o;
    const spreads = op === 'distributeX' || op === 'distributeY';
    return {
      label: t(`arrange.${op}`),
      icon,
      shortcut: `${spreads ? SHIFT : ''}${ALT}${ARRANGE_KEYS[op]}`,
      disabled: spreads && !distribute,
      onSelect: () => arrangeSelection(op),
    };
  });
}
