/**
 * The card "before you export": what is wrong, what is not filled in and how it
 * comes out on paper, numbered here and on the drawing. The host opens it with
 * the ways to export it has; they stay at its foot whatever the list says.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { flash, showAll } from '../../canvas/reveal';
import { goToSheet } from '../../canvas/sheet-nav';
import { closeChecks } from '../../health/open';
import { useHostActions } from '../../hooks/use-host-actions';
import { t as translate, useLocale, useT } from '../../i18n';
import { libText } from '../../i18n/library';
import type { PaperId } from '../../model';
import { useEditorStore } from '../../store';
import { useCardOverride } from '../../store/card-override';
import { useHighlight, type HighlightTag } from '../../store/highlight';
import { Item, setItemDismissed } from './Item';
import { lookSteps, lookThrough, type Handin, type HandinItem, type HandinOne, type HandinPart } from './items';
import { openMaterialList } from './MaterialList';
import { isNew, markSeen } from './seen';

const ID = 'handin';
/** Numbers of one item on the drawing. */
const MAX_TAGS = 12;
const PARTS: readonly HandinPart[] = ['fix', 'fill', 'page'];

export interface ExportWay {
  /** "PDF". */
  format: string;
  run: () => void;
}

export interface BeforeExportOptions {
  /** What the document is called here, for not showing the same list twice
   *  (a project id). Without one it is remembered while it is open. */
  document?: string;
  /** Only this sheet is exported. */
  sheetId?: string;
}

/** What the answer depends on. */
function question(sheetId?: string, paper?: PaperId) {
  const { diagram, internal } = useEditorStore.getState();
  const { locale } = useLocale.getState();
  return { diagram, internal, of: [diagram, internal, locale, sheetId, paper], ctx: { t: translate, libT: libText, locale, sheetId, paper } };
}
let kept: { of: readonly unknown[]; found: Handin } | null = null;
const known = (of: readonly unknown[]): Handin | undefined => (kept?.of.every((x, i) => x === of[i]) ? kept.found : undefined);
/** Asked for the same drawing again (whether to open the card, then for the
 *  card), it is not worked out again. */
function look(sheetId?: string, paper?: PaperId): Handin {
  const { diagram, internal, of, ctx } = question(sheetId, paper);
  const before = known(of);
  if (before) return before;
  const found = lookThrough(diagram, internal, ctx);
  kept = { of, found };
  return found;
}

/** Work at a time, in ms: the page answers in between. */
const SLICE = 12;

/**
 * Looks the drawing through a little at a time, so that what comes next
 * (`hasNewBeforeExport`, `openBeforeExport` with the same card) has its answer
 * ready. True when it is; false when the drawing changed meanwhile.
 */
export async function prepareBeforeExport({ sheetId, paper }: Pick<BeforeExportCard, 'sheetId' | 'paper'> = {}): Promise<boolean> {
  if (useEditorStore.getState().readOnly) return true;
  const { diagram, internal, of, ctx } = question(sheetId, paper);
  if (known(of)) return true;
  const steps = lookSteps(diagram, internal, ctx);
  for (;;) {
    await new Promise((go) => setTimeout(go, 0));
    if (question(sheetId, paper).of.some((x, i) => x !== of[i])) return false;
    const until = performance.now() + SLICE;
    try {
      do {
        const { done, value } = steps.next();
        if (!done) continue;
        kept = { of, found: value };
        return true;
      } while (performance.now() < until);
    } catch (e) {
      // `hasNewBeforeExport` says what becomes of that.
      console.error(e);
      return true;
    }
  }
}

/** What there is to look at in the live drawing, for the checks panel: worked
 *  out after an edit without holding it up; until then what it was. */
export function useLook(): Handin | null {
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const locale = useLocale((s) => s.locale);
  const [found, setFound] = useState<Handin | null>(() => known(question().of) ?? null);
  useEffect(() => {
    let live = true;
    void prepareBeforeExport().then((done) => {
      const now = live && done && known(question().of);
      if (now) setFound(now);
    });
    return () => {
      live = false;
    };
  }, [diagram, internal, locale]);
  return found;
}

/** Whether there is something about the drawing to say that was not shown yet.
 *  Never in a drawing that is only looked at. */
export function hasNewBeforeExport({ document, sheetId, paper }: BeforeExportOptions & Pick<BeforeExportCard, 'paper'> = {}): boolean {
  // While the card is open it says so itself: a format picked beside it starts.
  if (useEditorStore.getState().readOnly || useCardOverride.getState().card?.id === ID) return false;
  try {
    return isNew(document, look(sheetId, paper).items);
  } catch (e) {
    // Nobody is kept from exporting by a check that fails.
    console.error(e);
    return false;
  }
}

export interface BeforeExportCard extends BeforeExportOptions {
  /** The one that was asked for first. */
  exports: readonly ExportWay[];
  /** The paper a drawing without sheets is going to be put on. */
  paper?: PaperId;
  /** File name of the material list, without its ending. */
  fileName?: string;
}

/** Opens the card. The list on it counts as shown from then on. */
export function openBeforeExport(card: BeforeExportCard): void {
  // It says the same, and more.
  closeChecks();
  markSeen(card.document, look(card.sheetId, card.paper).items);
  useCardOverride.getState().open({ id: ID, title: translate('handin.title'), body: <HandinCard {...card} /> });
}

export const closeBeforeExport = (): void => useCardOverride.getState().close(ID);

/** To what a line is about, once the card has its height. */
export function goTo(ids: readonly string[], sheet?: number): void {
  if (!ids.length) {
    if (sheet !== undefined) goToSheet(sheet);
    return;
  }
  requestAnimationFrame(() => showAll(ids));
  flash(ids);
}

function HandinCard({ document, sheetId, paper, exports, fileName }: BeforeExportCard) {
  const t = useT();
  const locale = useLocale((s) => s.locale);
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const { items, dismissed, smallest, standard } = useMemo(
    () => look(sheetId, paper),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read from the stores
    [diagram, internal, locale, sheetId, paper],
  );
  const said = dismissed.flatMap((item) => item.ones.flatMap((one) => (one.short ? [{ item, one }] : [])));
  const folded = dismissed.filter((item) => !item.ones.some((one) => one.short));
  const [at, setAt] = useState<{ item: string; key?: string } | null>(null);

  // Shown is shown, also what an edit made here brings up.
  useEffect(() => markSeen(document, items), [document, items]);
  // The sheet it is about was taken away.
  const gone = sheetId !== undefined && !diagram.sheets?.some((x) => x.id === sheetId);
  useEffect(() => {
    if (gone) closeBeforeExport();
  }, [gone]);

  const press = (item: HandinItem, one?: HandinOne) => {
    setAt((was) => (!one && was?.item === item.id && !was.key ? null : { item: item.id, ...(one ? { key: one.key } : {}) }));
    goTo(one ? one.ids : item.ones.length === 1 ? item.ones[0].ids : item.ones.flatMap((o) => o.ids.slice(0, 1)), one?.sheet ?? item.sheet);
    if (item.issue) useHostActions.getState().onHealthEvent?.({ type: 'open', issueId: item.issue.id, code: item.issue.code });
  };

  // The numbers on the drawing, and what was pressed lit.
  const pressRef = useRef(press);
  pressRef.current = press;
  useEffect(() => {
    const tags = items.flatMap((item, i): HighlightTag[] => {
      if (item.unmarked) return [];
      const there = item.ones.flatMap((o) => o.ids.slice(0, 1)).filter((id) => internal.elements.has(id) || internal.buses.has(id) || internal.wireRenders.has(id));
      return [...new Set(there)].slice(0, MAX_TAGS).map((id) => ({
        at: id,
        name: String(i + 1),
        text: '',
        tone: item.part === 'fix' ? ('wrong' as const) : ('unsure' as const),
        label: `${i + 1} ${item.title}`,
        onPress: () => pressRef.current(item),
      }));
    });
    const item = items.find((x) => x.id === at?.item);
    const ones = item?.ones.filter((o) => !at?.key || o.key === at.key) ?? [];
    const mine = { owner: ID, lit: ones.flatMap((o) => o.ids), clearOfNames: true, tags };
    // Another block may light up something meanwhile; back when it is done.
    const put = () => { if (!useHighlight.getState().highlight) useHighlight.getState().show(mine); };
    useHighlight.getState().show(mine);
    return useHighlight.subscribe(put);
  }, [items, at, internal]);
  useEffect(() => () => useHighlight.getState().clear(ID), []);

  const setDismissed = (item: HandinItem, off: boolean, one?: string) => {
    setItemDismissed(item, off, one);
    if (item.issue) useHostActions.getState().onHealthEvent?.({ type: off ? 'dismiss' : 'restore', issueId: item.issue.id, code: item.issue.code });
  };
  const run = (way: ExportWay) => {
    // Inside the press: a phone hands a file on only from there.
    way.run();
    closeBeforeExport();
  };

  return (
    <div className="ole-handin">
      {!items.length && <p className="none">{t('handin.none')}</p>}
      {PARTS.map((part) => {
        const list = items.filter((i) => i.part === part);
        const facts = part === 'page' && !!smallest;
        if (!list.length && !facts) return null;
        return (
          <section key={part} data-part={part}>
            <h3>{t(`handin.${part}`)}</h3>
            {list.map((item) => (
              <Item
                key={item.id}
                n={items.indexOf(item) + 1}
                item={item}
                open={at?.item === item.id}
                current={at?.item === item.id ? at.key : undefined}
                readOnly={readOnly}
                onPress={(one) => press(item, one)}
                onDismiss={() => setDismissed(item, true, at?.item === item.id ? at.key : undefined)}
              />
            ))}
            {facts && (
              <p className="fact">
                <span>{t('handin.smallest')}</span>
                <bdi>{smallest}</bdi>
              </p>
            )}
          </section>
        );
      })}
      {/* A breaker or a cable that is too small is said, also when it is left so. */}
      {said.length > 0 && (
        <section data-part="left">
          {said.map(({ item, one }) => (
            <p key={one.key} className="off">
              <span>{`${t('health.sectionDismissed')}${t('handin.colon')}${one.short}`}</span>
              {!readOnly && (
                <button type="button" className="mute" onClick={() => setDismissed(item, false, one.key)}>
                  {t('health.restore')}
                </button>
              )}
            </p>
          ))}
        </section>
      )}
      {folded.length > 0 && (
        <details>
          <summary>{t('handin.dismissed', { n: folded.length })}</summary>
          {folded.map((item) => (
            <p key={item.id} className="off">
              <span>{item.title}</span>
              {!readOnly && (
                <button type="button" className="mute" onClick={() => setDismissed(item, false)}>
                  {t('health.restore')}
                </button>
              )}
            </p>
          ))}
        </details>
      )}
      <div className="ways">
        {exports.map((way, i) => (
          <button key={way.format} type="button" className={i === 0 ? 'ole-b p' : 'ole-b'} onClick={() => run(way)}>
            {i > 0 ? way.format : t(items.length ? 'handin.anyway' : 'handin.export', { format: way.format })}
          </button>
        ))}
        <button
          type="button"
          className="ole-b"
          onClick={() => openMaterialList({ fileName })}
        >
          {t('handin.list')}
        </button>
      </div>
      <p className="only">
        {t('handin.only')}
        {standard && `${/^(zh|ja)/.test(locale) ? '' : ' '}${t('handin.estimate', { std: standard })}`}
      </p>
    </div>
  );
}
