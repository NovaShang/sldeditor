import { menuItems } from '../../canvas/menu-items';
import { useT } from '../../i18n';
import { useContextMenu, type ContextMenuEntry } from '../ContextMenu';

/** Opens what a right click on the selection offers, at a button. `extra`
 *  comes first. */
export function useMoreMenu(): (at: HTMLElement, extra?: ContextMenuEntry[]) => void {
  const t = useT();
  const menu = useContextMenu();
  return (at, extra = []) => {
    const r = at.getBoundingClientRect();
    const [x, y] = [r.left, r.bottom + 8];
    const items = menuItems(t, { x, y, target: null, empty: false, open: (next) => menu.open(x, y, next) });
    menu.open(x, y, [...extra, ...(extra.length && items.length ? [{ type: 'separator' } as const] : []), ...items]);
  };
}
