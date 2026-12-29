/**
 * The way to the checks, in the bottom corner at the end: always there, with
 * the number of problems. It makes way for the toolbar: where that comes too
 * near, it stands above it and above the row of options over it. The cards end
 * where it begins (`--ole-foot`).
 */

import { useLayoutEffect, useRef } from 'react';
import { useOpenProblems } from '../../health/open';
import { usePanels } from '../../hooks/use-panels';
import { usePhoneShell } from '../../hooks/use-phone';
import { useT } from '../../i18n';
import { useRoom } from './room';

const GAP = 8;

export function ChecksButton() {
  const phone = usePhoneShell();
  return phone ? null : <Button />;
}

function Button() {
  const t = useT();
  const n = useOpenProblems();
  const open = usePanels((s) => s.healthOpen);
  const setOpen = usePanels((s) => s.setHealthOpen);
  const table = usePanels((s) => s.mainView === 'table');
  const ref = useRef<HTMLButtonElement>(null);
  const { width, start, end } = useRoom();
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    const dock = root.querySelector('.ole-dock');
    const place = () => {
      el.style.bottom = '';
      const all = root.getBoundingClientRect();
      const own = el.getBoundingClientRect();
      const parts = [...(dock?.children ?? [])].filter((c) => !c.matches('.ole-corner, .ole-menu')).map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
      const meets = (r: DOMRect) => r.right + GAP > own.left && r.left - GAP < own.right && r.bottom > own.top && r.top < own.bottom;
      let top = own.top;
      if (parts.some(meets)) {
        const over = Math.min(...parts.map((r) => r.top)) - GAP;
        el.style.bottom = `${Math.round(all.bottom - over)}px`;
        top = over - own.height;
      }
      const px = `${Math.round(all.bottom - top + GAP)}px`;
      if (root.style.getPropertyValue('--ole-checks-top') !== px) root.style.setProperty('--ole-checks-top', px);
    };
    place();
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    sizes?.observe(el);
    if (dock) {
      sizes?.observe(dock);
      for (const c of dock.children) sizes?.observe(c);
    }
    // The row of options comes and goes, and `--ole-aside` moves the bar.
    const watch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(place);
    if (dock) watch?.observe(dock, { childList: true });
    watch?.observe(root, { attributes: true, attributeFilter: ['style'] });
    return () => {
      sizes?.disconnect();
      watch?.disconnect();
      root.style.removeProperty('--ole-checks-top');
    };
  }, [width, start, end, table]);
  return (
    <button ref={ref} type="button" aria-expanded={open} className="ole-glass ole-f ole-checks" onClick={() => setOpen(!open)}>
      {t('health.title')}
      {n > 0 && <b>{n}</b>}
    </button>
  );
}
