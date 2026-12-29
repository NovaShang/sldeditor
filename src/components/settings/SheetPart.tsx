/**
 * A sheet in the settings: its paper, what its title block says of it alone,
 * how it comes out in print; and the title block, which is the same on every
 * sheet (project, client, designer, checker, company, logo).
 *
 * The values can be typed on the sheet itself as well (`TitleCellEditor`);
 * both save through `saveTitleValue`.
 */

import { useMemo, useRef, useState } from 'react';
import { useLocale, useT, type LocaleKey } from '../../i18n';
import { indexRunsOver } from '../../lib/contact-index';
import { resolveLabelFontSize } from '../../lib/element-labels';
import { advisePrint, checkPrint, frameTrouble } from '../../lib/print-check';
import { logoFromFile } from '../../lib/logo-file';
import { isRemembered, lastTime, recall, rememberLogo } from '../../lib/title-memory';
import { cn } from '../../lib/utils';
import {
  clampSheetScale,
  DEFAULT_LABEL_FONT,
  formatSheetScale,
  labelFontForPrint,
  MM_PER_UNIT,
  NICE_SCALES,
  PAPER_LABEL,
  PAPER_ORDER,
  paperSeries,
  paperSeriesOrder,
  paperSizeText,
  printedSizeText,
  PRINT_TEXT_TARGET_MM,
  SHEET_OWN_FIELDS,
  SHEET_SHARED_FIELDS,
  titleBlockLogo,
  TITLE_BLOCK_FIELDS,
  type PaperId,
  type SheetOrientation,
  type TitleBlockField,
  type TitleBlockShared,
} from '../../model';
import { sheetOfText } from '../../i18n/sheet-labels';
import { useEditorStore } from '../../store';
import { Field, TextRow } from '../property-fields';
import { saveTitleValue } from '../TitleCellEditor';
import { Choice, Link, Part } from './rows';

/** The store clamps `meta.labelFontSize` to this range (enlargeLabelsForPrint). */
const LABEL_FONT_MIN = 5;
const LABEL_FONT_MAX = 32;

const SELECT = 'h-7 w-full min-w-0 rounded-md border border-border/60 bg-transparent px-1.5 text-[11px]';

export function SheetPart({ sheetId }: { sheetId: string }) {
  const t = useT();
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const locale = useLocale((s) => s.locale);

  const index = (sheets ?? []).findIndex((sh) => sh.id === sheetId);
  const sheet = index >= 0 ? sheets![index] : undefined;
  // The same three as in the check before an export.
  const overflow = useMemo((): LocaleKey | null => {
    if (!sheet) return null;
    const { out, onTitle } = frameTrouble(diagram, internal, sheet);
    if (out.length) return 'sheet.overflow';
    if (onTitle.length) return 'sheet.onTitle';
    return indexRunsOver(internal, sheet, resolveLabelFontSize(diagram.meta?.labelFontSize)) ? 'handin.index' : null;
  }, [diagram, internal, sheet]);
  const print = useMemo(
    () => (sheet ? checkPrint(diagram, internal, MM_PER_UNIT / clampSheetScale(sheet.scale), sheet) : null),
    [diagram, internal, sheet],
  );
  const collide = (print?.overlaps.length ?? 0) > 0;
  // Worked out only when there is something to fix: a paper this drawing
  // prints on properly, else null (it needs more than one sheet).
  const troubled = !!sheet && (collide || !!print?.small);
  const plan = useMemo(
    () => (troubled && sheet ? advisePrint(diagram, internal, sheet.paper, sheet) : null),
    [troubled, diagram, internal, sheet],
  );
  if (!sheet || !print) return null;

  const st = () => useEditorStore.getState();
  const scale = clampSheetScale(sheet.scale);
  // An off-list scale (an exact ratio past the last nice step, or a hand-
  // edited file) still has to show as the current value.
  const scaleOptions: number[] = (NICE_SCALES as readonly number[]).includes(scale)
    ? [...NICE_SCALES]
    : [...NICE_SCALES, scale].sort((x, y) => x - y);

  const labelFont = diagram.meta?.labelFontSize ?? DEFAULT_LABEL_FONT;
  const mm = print.labelMm;
  const small = print.small;
  const printed = (v: number) => printedSizeText(v, sheet.paper, locale);
  // At large enlargements even the biggest label size the editor allows is
  // too small on paper; then the button would do nothing, so don't offer it.
  const canEnlarge =
    Math.min(LABEL_FONT_MAX, Math.max(LABEL_FONT_MIN, labelFontForPrint(scale))) > labelFont;

  const { shown, caption } = titleBlock(t, diagram.meta?.titleBlock);
  const count = sheets?.length ?? 0;

  return (
    <Part id="sheet" title={t('sheet.nameN', { n: index + 1 })}>
      <Field label={t('sheet.paper')}>
        <select
          aria-label={t('sheet.paper')}
          value={sheet.paper}
          onChange={(e) => st().updateSheet(sheet.id, { paper: e.target.value as PaperId })}
          className={SELECT}
        >
          {paperSeriesOrder(diagram).map((series) => (
            <optgroup key={series} label={`${series.toUpperCase()} (${series === 'iso' ? 'mm' : 'in'})`}>
              {PAPER_ORDER.filter((p) => paperSeries(p) === series).map((p) => (
                <option key={p} value={p}>
                  {/* The unit is in the heading: the panel is narrow. */}
                  {`${PAPER_LABEL[p]} ${paperSizeText(p).replace(/ (in|mm)$/, '').replace(' × ', '×')}`}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <Choice<SheetOrientation>
        label={t('sheet.orientation')}
        value={sheet.orientation}
        options={[
          { value: 'landscape', label: t('sheet.landscape') },
          { value: 'portrait', label: t('sheet.portrait') },
        ]}
        onChange={(orientation) => orientation !== sheet.orientation && st().updateSheet(sheet.id, { orientation })}
      />
      {SHEET_OWN_FIELDS.filter(shown).map((k) => (
        <TextRow
          key={k}
          label={caption(k)}
          value={sheet[k] ?? ''}
          onCommit={(v) => saveTitleValue(sheet.id, k, v)}
        />
      ))}
      {shown('sheetNo') && (
        <TextRow
          label={caption('sheetNo')}
          value={sheet.sheetNo ?? ''}
          placeholder={sheetOfText(index + 1, count)}
          onCommit={(v) => saveTitleValue(sheet.id, 'sheetNo', v)}
        />
      )}

      {overflow && <Note>{t(overflow)}</Note>}
      {overflow ? (
        <ActionButton onClick={() => st().fitDrawingToSheet(sheet.id)}>{t('sheet.fit')}</ActionButton>
      ) : (
        <Link onClick={() => st().fitDrawingToSheet(sheet.id)}>{t('sheet.fit')}</Link>
      )}
      {/* The answer to "on A4 I can't read it". */}
      {(small || collide) && (
        <Note>
          {t('sheet.textHeight', { size: printed(mm) })}
          {small && <span className="mt-0.5 block">{t('sheet.textSmall', { size: printed(PRINT_TEXT_TARGET_MM) })}</span>}
          {collide && <span className="mt-0.5 block">{t('sheet.labelsOverlap')}</span>}
          {(collide || (small && !canEnlarge)) && !plan && <span className="mt-0.5 block">{t('sheet.splitSheets')}</span>}
        </Note>
      )}
      {plan && (plan.paper !== sheet.paper || collide) && (
        <ActionButton onClick={() => st().applyPrintPlan(plan, sheet.id)}>
          {t('sheet.usePaper', { paper: PAPER_LABEL[plan.paper] })}
        </ActionButton>
      )}
      {small && canEnlarge && (
        <ActionButton onClick={() => st().enlargeLabelsForPrint(sheet.id)}>{t('sheet.enlargeLabels')}</ActionButton>
      )}

      <Field label={t('sheet.frameScale')}>
        <select
          aria-label={t('sheet.frameScale')}
          value={String(scale)}
          onChange={(e) => st().updateSheet(sheet.id, { scale: Number(e.target.value) })}
          className={cn(SELECT, 'tabular-nums')}
        >
          {scaleOptions.map((s) => (
            <option key={s} value={String(s)}>
              {formatSheetScale(s)}
            </option>
          ))}
        </select>
      </Field>
      {!small && !collide && <p className="quiet">{t('sheet.textHeight', { size: printed(mm) })}</p>}
    </Part>
  );
}

/** Which fields the title block prints, and what it calls them. */
function titleBlock(t: ReturnType<typeof useT>, shared: TitleBlockShared = {}) {
  return {
    shared,
    shown: (k: TitleBlockField) => !shared.hidden?.includes(k),
    caption: (k: TitleBlockField) => shared.labels?.[k] || t(`sheet.field.${k}`),
  };
}

/** `sheetId`: any, they all have the same. */
export function TitlePart({ sheetId }: { sheetId: string }) {
  const t = useT();
  const { shared, shown, caption } = titleBlock(t, useEditorStore((s) => s.diagram.meta?.titleBlock));
  const update = useEditorStore((s) => s.updateTitleBlock);
  const [fields, setFields] = useState(false);
  return (
    <Part id="title" title={t('settings.titleBlock')}>
      <LastTime shared={shared} />
      {SHEET_SHARED_FIELDS.filter(shown).map((k) => (
        <TextRow
          key={k}
          label={caption(k)}
          value={shared[k] ?? ''}
          suggestions={isRemembered(k) ? recall(k) : undefined}
          onCommit={(v) => saveTitleValue(sheetId, k, v)}
        />
      ))}
      <TextRow
        label={t('sheet.field.company')}
        value={shared.company ?? ''}
        suggestions={recall('company')}
        onCommit={(v) => saveTitleValue(sheetId, 'company', v)}
      />
      <LogoRow shared={shared}>
        <button type="button" className="lk" aria-expanded={fields} onClick={() => setFields(!fields)}>
          {t('settings.whichFields')}
        </button>
      </LogoRow>
      {/* Which fields it prints and what it calls them, on every sheet (users
          asked to drop "Designed" and to word the fields their own way).
          Empty = the built-in name. */}
      {fields &&
        TITLE_BLOCK_FIELDS.map((k) => (
          <div key={k} className={cn('flex items-center gap-1.5', !shown(k) && 'opacity-60')}>
            <input
              type="checkbox"
              checked={shown(k)}
              aria-label={t('sheet.fieldShow', { field: caption(k) })}
              title={t('sheet.fieldShow', { field: caption(k) })}
              onChange={(e) => {
                const next = new Set(shared.hidden ?? []);
                if (e.target.checked) next.delete(k);
                else next.add(k);
                update({ hidden: [...next] });
              }}
              className="size-3.5 shrink-0 accent-primary"
            />
            <div className="min-w-0 flex-1">
              <TextRow
                label={t(`sheet.field.${k}`)}
                value={shared.labels?.[k] ?? ''}
                placeholder={t(`sheet.field.${k}`)}
                onCommit={(v) => update({ labels: { ...shared.labels, [k]: v } })}
              />
            </div>
          </div>
        ))}
    </Part>
  );
}

/** Company, people and logo of the drawing before, in one press, while this one
 *  has none of its own. */
function LastTime({ shared }: { shared: TitleBlockShared }) {
  const t = useT();
  const last = lastTime(shared);
  if (!last || shared.company || shared.designer || shared.checker) return null;
  const names = [last.company, last.designer, last.checker].filter(Boolean).join(', ') || t('sheet.logo');
  return (
    <Link onClick={() => useEditorStore.getState().updateTitleBlock(last)}>
      <span dir="auto">{t('sheet.fillLast', { text: names })}</span>
    </Link>
  );
}

/** `children`: what stands at the other end of its line. */
function LogoRow({ shared, children }: { shared: TitleBlockShared; children: React.ReactNode }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState<'large' | 'bad' | null>(null);
  const logo = titleBlockLogo(shared);
  const set = (next: TitleBlockShared['logo']) => {
    useEditorStore.getState().updateTitleBlock({ logo: next });
    rememberLogo(next);
  };
  const choose = () => input.current?.click();
  return (
    <>
      {logo && (
        <Field label={t('sheet.logo')}>
          <img src={logo.src} alt="" className="h-10 w-full rounded-md border border-border/60 bg-white object-contain p-1" />
        </Field>
      )}
      <div className="lks">
        {logo ? (
          <>
            <Link onClick={choose}>{t('sheet.logoReplace')}</Link>
            <Link onClick={() => set(undefined)}>{t('sheet.logoRemove')}</Link>
          </>
        ) : (
          <Link onClick={choose}>{t('settings.addLogo')}</Link>
        )}
        {children}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,image/webp"
        aria-label={t('sheet.logo')}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          void logoFromFile(file).then((next) => {
            // Gone with the panel: another drawing may be open by now.
            if (!input.current) return;
            setRefused(typeof next === 'string' ? next : null);
            if (typeof next !== 'string') set(next);
          });
        }}
      />
      {refused && <Note>{t(refused === 'large' ? 'sheet.logoLarge' : 'sheet.logoBad')}</Note>}
    </>
  );
}

/**
 * Amber, not red: small print or a drawing past the frame is something to
 * fix before printing, not an error, and the fix is one button away.
 */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="rounded-md bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-700 dark:text-amber-400">
      {children}
    </div>
  );
}

/** What puts it right. Wraps instead of truncating: "Enlarge frame to fit the
 *  drawing" in French or Arabic is longer than the card. */
function ActionButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-7 w-full min-w-0 rounded-md border border-amber-500/50 px-2 py-1 text-[11px] leading-tight transition-colors hover:bg-amber-500/10"
    >
      {children}
    </button>
  );
}
