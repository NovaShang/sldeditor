/**
 * Typing into the title block where it stands: a click on a value opens a field
 * over that cell, Tab goes to the next one, Enter ends. How an edit ends is as
 * for all text on the canvas (`canvas/text-edit.ts`): what was typed is kept.
 *
 * Page markup over the canvas rather than part of the drawing: on a whole A1
 * in view a value is 4 px high, and nobody can type at that size.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { revealBox } from '../canvas/reveal';
import { isImeKey, markTypingEnded, useTextEdit } from '../canvas/text-edit';
import { editTitleCell, endTitleEdit, useTitleEdit } from '../canvas/title-edit';
import { getViewportApi } from '../canvas/viewport-bus';
import { isCoarsePointer } from '../hooks/use-media-query';
import { useHostActions } from '../hooks/use-host-actions';
import { useT } from '../i18n';
import { sheetFieldLabels, sheetOfText } from '../i18n/sheet-labels';
import { forget, isRemembered, recall, remember } from '../lib/title-memory';
import { cn } from '../lib/utils';
import { SHEET_SHARED_FIELDS, titleBlockSize, UNITS_PER_MM, clampSheetScale, type Sheet, type TitleBlockCell, type TitleBlockShared } from '../model';
import { sheetPrimitives, type SheetCellPrim } from '../model/sheet-render';
import { today, useEditorStore } from '../store';

const MIN_W = 180;
const MIN_H = 26;
const MIN_FONT = 13;
/** Below this Safari zooms the page into the field. */
const MIN_FONT_TOUCH = 16;
const ROW_H = 28;

const isShared = (f: TitleBlockCell): f is 'company' | (typeof SHEET_SHARED_FIELDS)[number] =>
  f === 'company' || (SHEET_SHARED_FIELDS as readonly string[]).includes(f);

function valueOf(sheet: Sheet, shared: TitleBlockShared | undefined, field: TitleBlockCell): string {
  return (isShared(field) ? shared?.[field] : sheet[field]) ?? '';
}

/** Write a value of the title block, as one undo step, and remember it for the
 *  next drawing. The panel's fields save through here too. */
export function saveTitleValue(sheetId: string, field: TitleBlockCell, raw: string): void {
  const st = useEditorStore.getState();
  const sheets = st.diagram.sheets ?? [];
  const i = sheets.findIndex((s) => s.id === sheetId);
  if (i < 0) return;
  let value = raw.trim();
  // The number the sheet has anyway stays automatic.
  if (field === 'sheetNo' && value === sheetOfText(i + 1, sheets.length)) value = '';
  if (value === valueOf(sheets[i], st.diagram.meta?.titleBlock, field)) return;
  if (isShared(field)) st.updateTitleBlock({ [field]: value });
  else st.updateSheet(sheetId, { [field]: value });
  remember(field, value);
}

export function TitleCellEditor() {
  const at = useTitleEdit((s) => s.at);
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const index = at ? (sheets ?? []).findIndex((s) => s.id === at.sheet) : -1;
  if (!at || index < 0) return null;
  return <CellField key={`${at.sheet} ${at.field}`} sheet={sheets![index]} index={index} total={sheets!.length} field={at.field} />;
}

function CellField({ sheet, index, total, field }: { sheet: Sheet; index: number; total: number; field: TitleBlockCell }) {
  const t = useT();
  const shared = useEditorStore((s) => s.diagram.meta?.titleBlock);
  const title = useEditorStore((s) => s.diagram.meta?.title);
  const projectName = useHostActions((s) => s.projectName);
  const cells = useMemo(
    () => sheetPrimitives(sheet, shared, sheetFieldLabels(), '').cells,
    [sheet, shared],
  );
  const cell = cells.find((c) => c.field === field);
  const value = valueOf(sheet, shared, field);
  const [text, setText] = useState(value);
  const [active, setActive] = useState(-1);
  const [gone, setGone] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const label =
    field === 'company' ? t('sheet.field.company') : shared?.labels?.[field] || t(`sheet.field.${field}`);

  const offers = useMemo(() => {
    const known =
      field === 'date' ? [today()]
      : field === 'project' ? [projectName, title]
      : field === 'title' ? [title]
      : isRemembered(field) ? recall(field)
      : [];
    const typed = text === value ? '' : text.trim().toLowerCase();
    return [...new Set(known.map((v) => v?.trim()))].filter(
      (v): v is string => !!v && v !== text.trim() && v.toLowerCase().includes(typed),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `gone`: one was taken off the list
  }, [field, text, value, title, projectName, gone]);

  const edit = useTextEdit({
    target: () => useEditorStore.getState().diagram.sheets?.find((s) => s.id === sheet.id),
    save: (v) => saveTitleValue(sheet.id, field, v),
    close: () => {
      // Only this cell's session: Tab has opened the next one by now.
      const now = useTitleEdit.getState().at;
      if (now?.sheet === sheet.id && now.field === field) endTitleEdit();
    },
  });
  const { node } = edit;

  useEffect(() => {
    const el = node.current as HTMLInputElement | null;
    el?.focus({ preventScroll: true });
    el?.select();
  }, [node]);

  // Over its cell, wherever the view goes.
  const k = UNITS_PER_MM * clampSheetScale(sheet.scale);
  const size = titleBlockSize(sheet.paper);
  useLayoutEffect(() => {
    const el = box.current;
    const api = getViewportApi();
    const root = document.querySelector('.ole-canvas-root');
    if (!el || !api || !root || !cell) return;
    const least = isCoarsePointer() ? MIN_FONT_TOUCH : MIN_FONT;
    const place = () => {
      const { tx, ty, scale } = api.getViewport();
      const width = root.clientWidth;
      // Never wider than the canvas: a long text then scrolls in its field.
      const w = Math.min(Math.max(MIN_W, cell.w * scale), width - 8);
      const h = Math.max(MIN_H, Math.min(cell.h, 14 * k) * scale);
      const mid = ty + (cell.y + cell.h / 2) * scale;
      const left = Math.max(4, Math.min(tx + cell.x * scale, width - w - 4));
      el.style.transform = `translate(${left}px, ${mid - h / 2}px)`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.fontSize = `${Math.max(least, size.value * k * scale)}px`;
      // Title blocks are at the bottom: the list opens upwards when it has to.
      el.dataset.up = String(mid + h / 2 + 5 * ROW_H + 12 > root.clientHeight);
    };
    place();
    return api.subscribe(place);
  }, [cell, k, size]);

  useEffect(() => {
    if (!cell) return;
    const world = { minX: cell.x, minY: cell.y, maxX: cell.x + cell.w, maxY: cell.y + cell.h };
    revealBox(world, { except: box.current, nearest: true });
    // The view goes to a cell once, when it is entered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!cell) return null;

  const change = (v: string) => {
    setText(v);
    edit.typed(v);
  };
  const pick = (v: string) => {
    change(v);
    edit.finish();
  };
  const go = (step: 1 | -1) => {
    const all: SheetCellPrim[] = cells;
    const next = all[all.findIndex((c) => c.field === field) + step];
    // The cell being left saves itself as it goes away.
    if (next) editTitleCell(sheet.id, next.field);
    else edit.finish();
  };

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>): void {
    e.stopPropagation();
    if (isImeKey(e.nativeEvent)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!offers.length) return;
      e.preventDefault();
      const n = offers.length + 1; // one place is the text as typed
      setActive(((active + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      markTypingEnded();
      if (offers[active]) pick(offers[active]);
      else edit.finish();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (offers[active]) change(offers[active]);
      go(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      edit.onEscape();
    }
  }

  return (
    <div
      ref={box}
      className="ole-title-edit group absolute start-0 top-0 z-40"
      // The view is measured from the left in every language.
      style={{ left: 0, right: 'auto' }}
      data-cell={field}
      // A press on the list is part of the edit: the field keeps the focus.
      data-text-edit-toolbar
    >
      <input
        ref={node as React.RefObject<HTMLInputElement | null>}
        value={text}
        placeholder={field === 'sheetNo' ? sheetOfText(index + 1, total) : label}
        aria-label={label}
        dir="auto"
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={offers.length > 0}
        aria-controls="ole-title-offers"
        aria-activedescendant={active >= 0 ? `ole-title-offer-${active}` : undefined}
        onChange={(e) => {
          change(e.target.value);
          setActive(-1);
        }}
        onBlur={edit.finish}
        onKeyDown={onKeyDown}
        className="size-full rounded-[3px] bg-background px-1.5 text-foreground shadow-md outline-2 outline-[var(--selection)] placeholder:text-muted-foreground"
        style={{ fontSize: 'inherit' }}
      />
      {offers.length > 0 && (
        <ul
          id="ole-title-offers"
          role="listbox"
          aria-label={label}
          className="ole-glass absolute inset-x-0 top-full mt-1 rounded-md border border-border p-1 text-xs shadow-lg group-data-[up=true]:bottom-full group-data-[up=true]:top-auto group-data-[up=true]:mb-1"
        >
          {offers.map((v, i) => (
            <li
              key={v}
              id={`ole-title-offer-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerEnter={() => setActive(i)}
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(v)}
              className={cn('flex cursor-pointer items-center gap-1 rounded px-1.5', i === active && 'bg-accent text-accent-foreground')}
              style={{ height: ROW_H }}
            >
              <span dir="auto" className="min-w-0 flex-1 truncate">{v}</span>
              {isRemembered(field) && (
                <button
                  type="button"
                  aria-label={t('sheet.forget', { text: v })}
                  title={t('sheet.forget', { text: v })}
                  onClick={(e) => {
                    e.stopPropagation();
                    forget(field, v);
                    setGone(gone + 1);
                    setActive(-1);
                  }}
                  className="shrink-0 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
