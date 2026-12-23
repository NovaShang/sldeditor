/**
 * Right-panel inspector for a drawing sheet (图纸页): paper, frame scale,
 * how big the labels come out on paper, the title block, and page actions.
 *
 * The values of the title block can be typed on the sheet itself as well
 * (`TitleCellEditor`); both save through `saveTitleValue`. Half of them
 * (project, client, designer, checker, company) are the same on every sheet.
 */

import { useMemo, useRef, useState } from 'react';
import type { InternalModel } from '../compiler/internal-model';
import { targetBox } from '../health/present';
import { useHostActions } from '../hooks/use-host-actions';
import { useLocale, useT } from '../i18n';
import { annotationBBox } from '../lib/annotation-geom';
import { advisePrint, checkPrint } from '../lib/print-check';
import { logoFromFile } from '../lib/logo-file';
import { isRemembered, lastTime, recall, rememberLogo } from '../lib/title-memory';
import { cn } from '../lib/utils';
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
  sheetContentArea,
  sheetRect,
  titleBlockLogo,
  TITLE_BLOCK_FIELDS,
  type DiagramFile,
  type PaperId,
  type Sheet,
  type SheetOrientation,
  type TitleBlockField,
  type TitleBlockShared,
} from '../model';
import { sheetOfText } from '../i18n/sheet-labels';
import { useEditorStore } from '../store';
import { Field, SegRow, TextRow } from './property-fields';
import { requestSheetDelete } from './sheet-delete';
import { saveTitleValue } from './TitleCellEditor';

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/**
 * Slack (world units) before something counts as outside the content area.
 * `fitSheet` rounds the frame's position to whole units, so a drawing it has
 * just fitted can sit half a unit past the edge — the warning must not
 * survive the button that is meant to clear it.
 */
const OVERFLOW_TOLERANCE = 1;

/**
 * Ids of the devices, buses, junctions and annotations that touch this sheet
 * but are not wholly inside its content area (inside the inner border, above
 * the title-block band) — what would print cut off or under the title block.
 *
 * "Touch" = the box overlaps the sheet's outer border, the same test
 * `fitSheet` uses to decide what to fit, so pressing it clears this list.
 * Things entirely outside the sheet belong to another sheet, or to none.
 */
export function sheetOverflowIds(d: DiagramFile, internal: InternalModel, sheet: Sheet): string[] {
  const r = sheetRect(sheet);
  const a = sheetContentArea(sheet);
  const overlaps = (b: Box) =>
    b.maxX >= r.x && b.minX <= r.x + r.w && b.maxY >= r.y && b.minY <= r.y + r.h;
  const within = (b: Box) =>
    b.minX >= a.x - OVERFLOW_TOLERANCE &&
    b.minY >= a.y - OVERFLOW_TOLERANCE &&
    b.maxX <= a.x + a.w + OVERFLOW_TOLERANCE &&
    b.maxY <= a.y + a.h + OVERFLOW_TOLERANCE;
  const out: string[] = [];
  for (const id of [...internal.elements.keys(), ...internal.buses.keys(), ...internal.junctions.keys()]) {
    const b = targetBox(internal, id);
    if (b && overlaps(b) && !within(b)) out.push(id);
  }
  for (const ann of d.annotations ?? []) {
    const b = annotationBBox(ann);
    if (overlaps(b) && !within(b)) out.push(ann.id);
  }
  return out;
}

/** The store clamps `meta.labelFontSize` to this range (enlargeLabelsForPrint). */
const LABEL_FONT_MIN = 5;
const LABEL_FONT_MAX = 32;

export function SheetInspector({ sheetId }: { sheetId: string }) {
  const t = useT();
  const sheets = useEditorStore((s) => s.diagram.sheets);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const onExportSheet = useHostActions((s) => s.onExportSheet);
  const locale = useLocale((s) => s.locale);

  const index = (sheets ?? []).findIndex((sh) => sh.id === sheetId);
  const sheet = index >= 0 ? sheets![index] : undefined;
  const overflow = useMemo(
    () => (sheet ? sheetOverflowIds(diagram, internal, sheet).length > 0 : false),
    [diagram, internal, sheet],
  );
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

  const shared = diagram.meta?.titleBlock ?? {};
  const count = sheets?.length ?? 0;
  const shown = (k: TitleBlockField) => !shared.hidden?.includes(k);
  const caption = (k: TitleBlockField) => shared.labels?.[k] || t(`sheet.field.${k}`);

  return (
    <div className="flex flex-col gap-2.5 overflow-y-auto px-3 py-3 text-xs">
      <Field label={t('sheet.paper')}>
        <select
          aria-label={t('sheet.paper')}
          value={sheet.paper}
          onChange={(e) => st().updateSheet(sheet.id, { paper: e.target.value as PaperId })}
          className="h-7 w-full min-w-0 rounded-md border border-border/60 bg-transparent px-1.5 text-[11px]"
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
      <SegRow<SheetOrientation>
        label={t('sheet.orientation')}
        value={sheet.orientation}
        options={[
          { value: 'landscape', label: t('sheet.landscape'), glyph: <PaperGlyph landscape /> },
          { value: 'portrait', label: t('sheet.portrait'), glyph: <PaperGlyph /> },
        ]}
        onChange={(orientation) => st().updateSheet(sheet.id, { orientation })}
      />
      <Field label={t('sheet.frameScale')}>
        <select
          aria-label={t('sheet.frameScale')}
          value={String(scale)}
          onChange={(e) => st().updateSheet(sheet.id, { scale: Number(e.target.value) })}
          className="h-7 w-full min-w-0 rounded-md border border-border/60 bg-transparent px-1.5 text-[11px] tabular-nums"
        >
          {scaleOptions.map((s) => (
            <option key={s} value={String(s)}>
              {formatSheetScale(s)}
            </option>
          ))}
        </select>
      </Field>
      {overflow && <Note tone="warn">{t('sheet.overflow')}</Note>}
      <ActionButton emphasis={overflow} onClick={() => st().fitDrawingToSheet(sheet.id)}>
        {t('sheet.fit')}
      </ActionButton>

      {/* Legibility: the answer to "on A4 I can't read it". Always shown, so
          the number is familiar before it ever turns amber. */}
      <div className="flex flex-col gap-1.5">
        <Note tone={small || collide ? 'warn' : 'quiet'}>
          {t('sheet.textHeight', { size: printed(mm) })}
          {small && (
            <span className="mt-0.5 block">
              {t('sheet.textSmall', { size: printed(PRINT_TEXT_TARGET_MM) })}
            </span>
          )}
          {collide && <span className="mt-0.5 block">{t('sheet.labelsOverlap')}</span>}
          {(collide || (small && !canEnlarge)) && !plan && (
            <span className="mt-0.5 block">{t('sheet.splitSheets')}</span>
          )}
        </Note>
        {plan && (plan.paper !== sheet.paper || collide) && (
          <ActionButton emphasis onClick={() => st().applyPrintPlan(plan, sheet.id)}>
            {t('sheet.usePaper', { paper: PAPER_LABEL[plan.paper] })}
          </ActionButton>
        )}
        {small && canEnlarge && (
          <ActionButton emphasis onClick={() => st().enlargeLabelsForPrint(sheet.id)}>
            {t('sheet.enlargeLabels')}
          </ActionButton>
        )}
      </div>

      <Section title={t('sheet.own')}>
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
      </Section>
      <Section title={t('sheet.shared')}>
        <LastTime shared={shared} />
        <TextRow
          label={t('sheet.field.company')}
          value={shared.company ?? ''}
          suggestions={recall('company')}
          onCommit={(v) => saveTitleValue(sheet.id, 'company', v)}
        />
        <LogoRow shared={shared} />
        {SHEET_SHARED_FIELDS.filter(shown).map((k) => (
          <TextRow
            key={k}
            label={caption(k)}
            value={shared[k] ?? ''}
            suggestions={isRemembered(k) ? recall(k) : undefined}
            onCommit={(v) => saveTitleValue(sheet.id, k, v)}
          />
        ))}
        <Note tone="quiet">{t('sheet.rememberHint')}</Note>
      </Section>
      {/* What the title block calls each field, and which ones it prints —
          for every sheet at once (users asked to drop "Designed" and to word
          the fields their own way). A row: whether it prints, the built-in
          name, the document's own caption (empty = built-in). */}
      <Section title={t('sheet.fields')}>
        <Note tone="quiet">{t('sheet.fieldsHint')}</Note>
        {TITLE_BLOCK_FIELDS.map((k) => (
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
                st().updateTitleBlock({ hidden: [...next] });
              }}
              className="size-3.5 shrink-0 accent-primary"
            />
            <div className="min-w-0 flex-1">
              <TextRow
                label={t(`sheet.field.${k}`)}
                value={shared.labels?.[k] ?? ''}
                placeholder={t(`sheet.field.${k}`)}
                onCommit={(v) => st().updateTitleBlock({ labels: { ...shared.labels, [k]: v } })}
              />
            </div>
          </div>
        ))}
      </Section>

      <div className="mt-1 flex flex-col gap-1.5 border-t border-border/40 pt-2.5">
        {count > 1 && (
          <div className="flex gap-1.5">
            <ActionButton disabled={index === 0} onClick={() => st().reorderSheet(sheet.id, -1)}>
              {t('sheet.moveEarlier')}
            </ActionButton>
            <ActionButton
              disabled={index === count - 1}
              onClick={() => st().reorderSheet(sheet.id, 1)}
            >
              {t('sheet.moveLater')}
            </ActionButton>
          </div>
        )}
        {onExportSheet && (
          <ActionButton onClick={() => onExportSheet(sheet.id)}>{t('sheet.export')}</ActionButton>
        )}
        <ActionButton
          destructive
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            requestSheetDelete(sheet.id, { x: r.left, y: r.bottom + 4 });
          }}
        >
          {t('sheet.delete')}
        </ActionButton>
      </div>
    </div>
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
    <ActionButton onClick={() => useEditorStore.getState().updateTitleBlock(last)}>
      <span dir="auto">{t('sheet.fillLast', { text: names })}</span>
    </ActionButton>
  );
}

function LogoRow({ shared }: { shared: TitleBlockShared }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState<'large' | 'bad' | null>(null);
  const logo = titleBlockLogo(shared);
  const set = (next: TitleBlockShared['logo']) => {
    useEditorStore.getState().updateTitleBlock({ logo: next });
    rememberLogo(next);
  };
  return (
    <>
      <Field label={t('sheet.logo')}>
        <div className="flex flex-col gap-1.5">
          {logo && (
            <img src={logo.src} alt="" className="h-10 w-full rounded border border-border/60 bg-white object-contain p-1" />
          )}
          <ActionButton onClick={() => input.current?.click()}>
            {t(logo ? 'sheet.logoReplace' : 'sheet.logoAdd')}
          </ActionButton>
          {logo && <ActionButton onClick={() => set(undefined)}>{t('sheet.logoRemove')}</ActionButton>}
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
      </Field>
      {refused && <Note tone="warn">{t(refused === 'large' ? 'sheet.logoLarge' : 'sheet.logoBad')}</Note>}
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-1 flex flex-col gap-1.5 border-t border-border/40 pt-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      {children}
    </div>
  );
}

/**
 * Amber, not red: small print or a drawing past the frame is something to
 * fix before printing, not an error — and the fix is one button away.
 */
function Note({ tone, children }: { tone: 'warn' | 'quiet'; children: React.ReactNode }) {
  return (
    <div
      role={tone === 'warn' ? 'status' : undefined}
      className={cn(
        'rounded-md px-2 py-1.5 text-[11px] leading-snug',
        tone === 'warn'
          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
          : 'text-muted-foreground',
      )}
    >
      {children}
    </div>
  );
}

/**
 * Full-width text button. Wraps instead of truncating: "Enlarge frame to fit
 * the drawing" in French or Arabic is longer than the panel, and a truncated
 * action reads as nothing.
 */
function ActionButton({
  onClick,
  disabled,
  emphasis,
  destructive,
  children,
}: {
  onClick: (e: React.MouseEvent<HTMLElement>) => void;
  disabled?: boolean;
  emphasis?: boolean;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'min-h-7 w-full min-w-0 flex-1 rounded-md border px-2 py-1 text-[11px] leading-tight transition-colors disabled:pointer-events-none disabled:opacity-40',
        emphasis
          ? 'border-amber-500/50 text-foreground hover:bg-amber-500/10'
          : destructive
            ? 'border-border/60 text-destructive hover:bg-destructive/10'
            : 'border-border/60 text-foreground hover:bg-accent',
      )}
    >
      {children}
    </button>
  );
}

/** Orientation drawn rather than named, like the stroke glyphs: two words
 *  side by side do not fit the panel in every language. */
function PaperGlyph({ landscape }: { landscape?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden>
      {landscape ? (
        <rect x="1.5" y="4" width="13" height="8" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      ) : (
        <rect x="4" y="1.5" width="8" height="13" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      )}
    </svg>
  );
}
