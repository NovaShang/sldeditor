/**
 * The top row: in the middle what one looks at, the drawing or the table of its
 * circuits; at the end the settings. On a phone both are in one bar at the end.
 *
 * The bar in the middle stays in the middle of the editor. Where the host's own
 * bar comes too near it folds to one name with a menu, then the settings are
 * their icon.
 */

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { openChecks, useOpenProblems } from '../../health/open';
import { useHostActions } from '../../hooks/use-host-actions';
import { usePanels } from '../../hooks/use-panels';
import { usePhoneShell } from '../../hooks/use-phone';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import { diagramTypeOf } from '../../model';
import { useEditorStore } from '../../store';
import { useCardOverride } from '../../store/card-override';
import { openSettings, SETTINGS } from '../settings/open';
import { DownCaret, Sm } from '../shell/icons';
import { MenuItem, ShellMenu } from '../shell/ShellMenu';
import { useGridState } from './grid-state';
import { useWidthOnPage } from './page-width';
import { useRoom } from './room';
import { ViewsRuler } from './ViewsRuler';

/** Kept free between two bars. */
const GAP = 8;
/** From the end of the editor to its bar. */
const EDGE = 14;

export function TopBars() {
  const phone = usePhoneShell();
  // Only a single-line diagram has circuits to put in a table.
  const hasTable = useEditorStore((s) => diagramTypeOf(s.diagram) === 'sld');
  const setView = usePanels((s) => s.setMainView);
  useGridState();
  useEffect(() => {
    if (!hasTable) setView('drawing');
  }, [hasTable, setView]);
  // A host that shows another drawing starts with the drawing.
  useEffect(() => () => setView('drawing'), [setView]);
  const t = useT();
  const nav = useRef<HTMLDivElement>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useWidthOnPage(end, '--ole-viewbar-width');
  const { folded, icon, host } = useFolding(nav, ruler, end, hasTable && !phone);
  return (
    <>
      <ViewsRuler own={ruler} there={hasTable && !phone} />
      {hasTable && !phone && (
        <div ref={nav} role="toolbar" aria-label={t('view.menu')} data-ole-top-chrome="own" className="ole-glass ole-f ole-bar ole-nav">
          {folded ? <ViewMenu /> : <Views />}
        </div>
      )}
      <div ref={end} data-ole-top-chrome="own" className={cn('ole-glass ole-f ole-bar ole-viewbar', phone && 'phone')}>
        {phone && <PhoneViews hasTable={hasTable} alone={!host} />}
        <SettingsButton icon={phone || icon} />
      </div>
    </>
  );
}

const VIEWS = [
  ['drawing', 'viewbar.drawing'],
  ['table', 'viewbar.table'],
] as const;

function Views() {
  const t = useT();
  const view = usePanels((s) => s.mainView);
  const setView = usePanels((s) => s.setMainView);
  return VIEWS.map(([v, name]) => (
    <button key={v} type="button" aria-pressed={view === v} className={cn(view === v && 'on')} onClick={() => setView(v)}>
      {t(name)}
    </button>
  ));
}

function ViewMenu({ children, views = true }: { children?: (close: () => void) => React.ReactNode; views?: boolean }) {
  const t = useT();
  const view = usePanels((s) => s.mainView);
  const setView = usePanels((s) => s.setMainView);
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  return (
    <span className="sw">
      <button ref={btn} type="button" data-view-menu="" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(view === 'table' ? 'viewbar.table' : 'viewbar.drawing')}
        <DownCaret />
      </button>
      {open && (
        <ShellMenu anchor={btn} onClose={close} label={t('view.menu')}>
          {views &&
            VIEWS.map(([v, name]) => (
              <MenuItem
                key={v}
                on={view === v}
                onClick={() => {
                  close();
                  setView(v);
                }}
              >
                {t(name)}
              </MenuItem>
            ))}
          {children?.(close)}
        </ShellMenu>
      )}
    </span>
  );
}

/** On a phone there is no checks button. A host has the entry in its menu;
 *  without one (`alone`) it is here, as are the entries a host adds. */
function PhoneViews({ hasTable, alone }: { hasTable: boolean; alone: boolean }) {
  const t = useT();
  const items = useHostActions((s) => s.menuItems);
  const readOnly = useEditorStore((s) => s.readOnly);
  const problems = useOpenProblems();
  const checks = alone && !readOnly;
  if (!hasTable && !checks && !items.length) return null;
  return (
    <ViewMenu views={hasTable}>
      {(close) => (
        <>
          {hasTable && (checks || items.length > 0) && <hr />}
          {checks && (
            <MenuItem
              small={problems > 0 ? <b className="bad">{problems}</b> : undefined}
              onClick={() => {
                close();
                openChecks();
              }}
            >
              {t('health.title')}
            </MenuItem>
          )}
          {items.map((item) => (
            <MenuItem
              key={item.id}
              onClick={() => {
                close();
                item.onSelect();
              }}
            >
              {item.label}
            </MenuItem>
          ))}
        </>
      )}
    </ViewMenu>
  );
}

function SettingsButton({ icon }: { icon: boolean }) {
  const t = useT();
  const own = useCardOverride((s) => s.card?.id === SETTINGS);
  // A sheet that is selected brings them up by itself.
  const sheet = useEditorStore((s) => !s.readOnly && s.selectedSheet !== null);
  const phone = usePhoneShell();
  const open = own || (sheet && !phone);
  const name = t('view.settings');
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={name}
      title={icon ? name : undefined}
      onClick={() => {
        if (!open) return openSettings();
        useCardOverride.getState().close(SETTINGS);
        useEditorStore.getState().setSelectedSheet(null);
      }}
    >
      <Sm name="sliders" />
      {!icon && <span data-bold={name}>{name}</span>}
    </button>
  );
}

/** What each bar needs to be folded, measured; and whether a host has a bar of
 *  its own up there. */
function useFolding(nav: RefObject<HTMLElement | null>, ruler: RefObject<HTMLElement | null>, end: RefObject<HTMLElement | null>, there: boolean) {
  const t = useT();
  const { width } = useRoom();
  const [state, setState] = useState({ folded: false, icon: false, host: false });
  /** The settings with their word, as wide as they were last. */
  const full = useRef(0);
  useLayoutEffect(() => {
    full.current = 0;
    setState((s) => (s.icon ? { ...s, icon: false } : s));
  }, [t]);
  useLayoutEffect(() => {
    const root = end.current?.parentElement;
    if (!root) return;
    let bars: Element[] = [];
    let sizes: ResizeObserver | null = null;
    const fit = () => {
      const all = root.getBoundingClientRect();
      const own = end.current?.getBoundingClientRect();
      if (!all.width || !own) return;
      setState((s) => {
        if (!s.icon) full.current = own.width;
        const [y0, y1] = [own.top, own.bottom];
        const rects = bars.map((b) => b.getBoundingClientRect()).filter((r) => r.width > 0 && r.bottom > y0 && r.top < y1);
        let folded = false;
        let icon = false;
        if (there) {
          const mid = (all.left + all.right) / 2;
          // Half the row on either side; what is nearest to the middle counts.
          const free = (bar: number) =>
            Math.min(all.width / 2 - EDGE - bar, ...rects.map((r) => ((r.left + r.right) / 2 < mid ? mid - r.right : r.left - mid))) - GAP;
          const half = (ruler.current?.getBoundingClientRect().width ?? 0) / 2;
          // The host may have made its bar just as short as it takes.
          folded = half > free(full.current) + 1;
          const now = folded && s.folded ? (nav.current?.getBoundingClientRect().width ?? 0) / 2 : half;
          icon = folded && s.folded && now > all.width / 2 - EDGE - full.current - GAP;
        }
        const host = rects.length > 0;
        return s.folded === folded && s.icon === icon && s.host === host ? s : { folded, icon, host };
      });
    };
    const find = () => {
      const now = [...document.querySelectorAll('[data-ole-top-chrome]')].filter((b) => b.getAttribute('data-ole-top-chrome') !== 'own');
      if (sizes && now.length === bars.length && now.every((b, i) => b === bars[i])) return fit();
      bars = now;
      sizes?.disconnect();
      if (typeof ResizeObserver !== 'undefined') {
        sizes = new ResizeObserver(fit);
        for (const b of [...bars, nav.current, ruler.current, end.current]) if (b) sizes.observe(b);
      }
      fit();
    };
    find();
    // A host's bar may come later, beside the editor or beside a box around it.
    const watch = typeof MutationObserver === 'undefined' ? null : new MutationObserver(find);
    for (let p = root.parentElement; p; p = p.parentElement) watch?.observe(p, { childList: true });
    return () => {
      watch?.disconnect();
      sizes?.disconnect();
    };
  }, [nav, ruler, end, there, width, t, state.folded, state.icon]);
  return state;
}
