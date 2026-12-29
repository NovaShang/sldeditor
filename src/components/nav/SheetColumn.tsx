/**
 * The sheets, small, in a column at the end side: a press goes to one, the one
 * the view is on is marked, a red dot says that it has problems. Below them one
 * more. Where the drawing has little room, and on a phone, only their numbers.
 *
 * Cards and menus stand beside it: `--ole-card-end` is what it takes.
 */

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { goToSheet, useSheetInView } from '../../canvas/sheet-nav';
import { useSheetThumb, useSheetThumbs } from '../../canvas/sheet-thumb';
import { useProblemsBySheet } from '../../health/by-sheet';
import { useHostActions } from '../../hooks/use-host-actions';
import { usePhoneShell } from '../../hooks/use-phone';
import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import type { Sheet } from '../../model';
import { sheetRect } from '../../model/sheet';
import { useEditorStore } from '../../store';
import { useSettingsGoal } from '../../store/settings-goal';
import { AddSheet } from '../AddSheet';
import { openSettings } from '../settings/open';
import { requestSheetDelete } from '../sheet-delete';
import { Sm, SmDots } from '../shell/icons';
import { MenuItem, ShellMenu } from '../shell/ShellMenu';
import { saveTitleValue } from '../TitleCellEditor';
import { Tooltip } from '../ui/tooltip';
import { useRoom } from './room';

/** Less canvas than this beside the pictures, px: numbers. */
const LEAST_CANVAS = 560;
/** What the column with pictures takes, its gaps included, px. */
const PICTURES = 136;
const HOLD_MS = 500;
const HOLD_SLOP = 10;

export function SheetColumn() {
  const t = useT();
  const phone = usePhoneShell();
  const room = useRoom();
  const sheets = useEditorStore((s) => s.diagram.sheets) ?? [];
  const readOnly = useEditorStore((s) => s.readOnly);
  const at = useSheetInView();
  const problems = useProblemsBySheet();
  const numbers = phone || (room.width > 0 && room.width - room.start - room.end - PICTURES < LEAST_CANVAS);
  useSheetThumbs(!numbers && sheets.length > 0);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const ref = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const plus = useRef<HTMLButtonElement>(null);
  const none = sheets.length === 0;
  const there = !none || !readOnly;
  useTaken(ref, there);

  const current = sheets[at]?.id;
  useEffect(() => {
    // Not `scrollIntoView`: it may move the page around the editor.
    const box = list.current;
    const el = box?.querySelector<HTMLElement>('[aria-current]')?.closest('li');
    if (!box || !el) return;
    const [a, b] = [el.getBoundingClientRect(), box.getBoundingClientRect()];
    // In a row over a table on a phone, else in a column.
    box.scrollTop += a.top < b.top ? a.top - b.top : Math.max(0, a.bottom - b.bottom);
    box.scrollLeft += a.left < b.left ? a.left - b.left : Math.max(0, a.right - b.right);
  }, [current, sheets.length, numbers]);

  if (!there) return null;
  return (
    <nav ref={ref} aria-label={t('sheets.all')} data-ole-occludes="" data-numbers={numbers || undefined} className={cn('ole-glass ole-f ole-sheets', none && 'none', phone && 'phone')}>
      {!none && (
        <ul ref={list}>
          {sheets.map((s, i) => (
            <Item
              key={s.id}
              sheet={s}
              index={i}
              on={i === at}
              numbers={numbers}
              keys={i === at - 1 ? 'PgUp' : i === at + 1 ? 'PgDn' : undefined}
              problems={readOnly ? 0 : (problems.get(i) ?? 0)}
              menu={!readOnly && menu === s.id}
              setMenu={readOnly ? undefined : (open) => setMenu(open ? s.id : null)}
              last={i === sheets.length - 1}
            />
          ))}
        </ul>
      )}
      {!readOnly && (
        <button
          ref={plus}
          type="button"
          className="add"
          aria-haspopup="dialog"
          aria-expanded={adding}
          aria-label={none ? undefined : t('viewbar.addSheet')}
          title={none ? undefined : t('viewbar.addSheet')}
          onClick={() => setAdding(!adding)}
        >
          <Sm name="plus" />
          {none && <span>{t('sheets.first')}</span>}
        </button>
      )}
      {adding && (
        <ShellMenu role="dialog" beside anchor={plus} onClose={() => setAdding(false)} label={t('viewbar.addSheet')}>
          <AddSheet onAdded={() => setAdding(false)} />
        </ShellMenu>
      )}
    </nav>
  );
}

/** The width of the column with its gap, for what stands beside it. */
function useTaken(ref: RefObject<HTMLElement | null>, there: boolean): void {
  useLayoutEffect(() => {
    const el = ref.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    const say = () => {
      const edge = el.classList.contains('phone') ? 10 : 14;
      root.style.setProperty('--ole-card-end', `${el.offsetWidth + edge + 8}px`);
    };
    say();
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(say);
    sizes?.observe(el, { box: 'border-box' });
    return () => {
      sizes?.disconnect();
      root.style.removeProperty('--ole-card-end');
    };
  }, [ref, there]);
}

function Item({
  sheet,
  index,
  on,
  numbers,
  keys,
  problems,
  menu,
  setMenu,
  last,
}: {
  sheet: Sheet;
  index: number;
  on: boolean;
  numbers: boolean;
  keys?: string;
  problems: number;
  menu: boolean;
  /** Not where nothing can be changed. */
  setMenu?: (open: boolean) => void;
  last: boolean;
}) {
  const t = useT();
  const li = useRef<HTMLLIElement>(null);
  const number = t('sheet.nameN', { n: index + 1 });
  const title = sheet.title?.replace(/\s+/g, ' ').trim();
  const name = [number, title].filter(Boolean).join(' ');
  const hold = useHold(setMenu && (() => setMenu(true)));
  return (
    <li ref={li} className={cn(on && 'on')}>
      <Tooltip
        disabled={menu}
        content={
          <span dir="auto">
            {name}
            {keys && <kbd className="pointer-coarse:hidden">{keys}</kbd>}
          </span>
        }
      >
        <button
          type="button"
          className="go"
          aria-current={on ? 'true' : undefined}
          aria-label={problems ? `${name}${t('contacts.comma')}${problems === 1 ? t('sheets.problem') : t('sheets.problems', { n: problems })}` : name}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu?.(true);
          }}
          {...hold.on}
          onClick={() => !hold.held() && goToSheet(index)}
        >
          {numbers ? <span className="no">{index + 1}</span> : <Picture sheet={sheet} />}
          {!numbers && (
            <span className="cp" dir="auto">
              {title || number}
            </span>
          )}
          {problems > 0 && <i aria-hidden className="dot" />}
        </button>
      </Tooltip>
      {setMenu && (
        <button type="button" className="more" aria-label={t('bar.more', { name })} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <SmDots />
        </button>
      )}
      {menu && setMenu && <SheetMenu anchor={li} sheet={sheet} number={number} first={index === 0} last={last} close={() => setMenu(false)} />}
    </li>
  );
}

function Picture({ sheet }: { sheet: Sheet }) {
  const url = useSheetThumb(sheet.id);
  const { w, h } = sheetRect(sheet);
  return (
    <span className="pic" style={{ aspectRatio: `${w} / ${h}` }}>
      {url && <img src={url} alt="" draggable={false} decoding="async" />}
    </span>
  );
}

/** A finger held on it opens its menu, and the click that follows is none. */
function useHold(run?: () => void) {
  const timer = useRef(0);
  const from = useRef<{ x: number; y: number } | null>(null);
  const done = useRef(false);
  const stop = () => {
    window.clearTimeout(timer.current);
    from.current = null;
  };
  useEffect(() => stop, []);
  return {
    held: () => done.current,
    on: {
      onPointerDown: (e: React.PointerEvent) => {
        done.current = false;
        if (!run || e.pointerType !== 'touch') return;
        from.current = { x: e.clientX, y: e.clientY };
        timer.current = window.setTimeout(() => {
          done.current = true;
          run();
        }, HOLD_MS);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const p = from.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > HOLD_SLOP) stop();
      },
      onPointerUp: stop,
      onPointerCancel: stop,
    },
  };
}

function SheetMenu({ anchor, sheet, number, first, last, close }: { anchor: RefObject<HTMLElement | null>; sheet: Sheet; number: string; first: boolean; last: boolean; close: () => void }) {
  const t = useT();
  const onExportSheet = useHostActions((s) => s.onExportSheet);
  const [naming, setNaming] = useState(false);
  const store = () => useEditorStore.getState();
  const pick = (run: () => void) => () => {
    close();
    run();
  };
  if (naming) {
    return (
      // Another one than the menu, which gives the focus back when it goes.
      <ShellMenu key="name" role="dialog" beside anchor={anchor} onClose={close} label={t('sheets.rename')}>
        <Rename sheet={sheet} number={number} close={close} />
      </ShellMenu>
    );
  }
  return (
    <ShellMenu beside anchor={anchor} onClose={close}>
      <MenuItem onClick={() => setNaming(true)}>{t('sheets.rename')}</MenuItem>
      <MenuItem
        onClick={pick(() => {
          useSettingsGoal.getState().ask('sheet');
          store().setSelectedSheet(sheet.id);
          openSettings();
        })}
      >
        {t('sheets.paper')}
      </MenuItem>
      {!first && <MenuItem onClick={pick(() => store().reorderSheet(sheet.id, -1))}>{t('sheet.moveEarlier')}</MenuItem>}
      {!last && <MenuItem onClick={pick(() => store().reorderSheet(sheet.id, 1))}>{t('sheet.moveLater')}</MenuItem>}
      {onExportSheet && <MenuItem onClick={pick(() => onExportSheet(sheet.id))}>{t('sheet.export')}</MenuItem>}
      <hr />
      <MenuItem
        red
        onClick={pick(() => {
          const r = anchor.current?.getBoundingClientRect();
          requestSheetDelete(sheet.id, r && { x: r.left - 8, y: r.top });
        })}
      >
        {t('ctx.delete')}
      </MenuItem>
    </ShellMenu>
  );
}

/** The name is the title in its title block. */
function Rename({ sheet, number, close }: { sheet: Sheet; number: string; close: () => void }) {
  const t = useT();
  const [text, setText] = useState(sheet.title ?? '');
  const ref = useRef<HTMLInputElement>(null);
  const left = useRef(false);
  useEffect(() => ref.current?.select(), []);
  const save = () => {
    if (left.current) return;
    left.current = true;
    saveTitleValue(sheet.id, 'title', text);
    close();
  };
  return (
    <input
      ref={ref}
      autoFocus
      dir="auto"
      className="ole-rename"
      aria-label={t('sheet.field.title')}
      value={text}
      // What it goes by without one.
      placeholder={number}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) save();
      }}
    />
  );
}
