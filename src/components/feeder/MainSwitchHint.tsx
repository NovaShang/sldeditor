/**
 * Beside the main switch of the board that is being added to or changed: that
 * it is not enough any more, and the rating that is. Pressed, it says what is
 * still in the way, the cable or the device before it, until that is right too.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePhoneShell } from '../../hooks/use-phone';
import { useNotice } from '../../hooks/use-notice';
import { usePanels } from '../../hooks/use-panels';
import { useT } from '../../i18n';
import { useNumberText } from '../../i18n/number';
import { shownName } from '../../lib/circuit-list';
import { sentences } from '../../lib/utils';
import { fixesFor, mainSwitchOf, overloadAbove, supplyPath } from '../../lib/supply';
import { useEditorStore } from '../../store';
import { useBoardWatch, watchBoard } from '../../store/circuit-draft';
import { BesideElement } from '../BesideElement';
import { applyFix } from '../FixBar';
import { factorText, overText } from './load-said';
import { useCircuitInHand } from '../shell/circuit-in-hand';
import { Sm } from '../shell/icons';

/** On a phone: at the foot of the drawing, over the card when that is open. */
function OverCard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const covers = usePanels((s) => s.cardCoversBar);
  useLayoutEffect(() => {
    const el = ref.current;
    const card = covers ? el?.closest('.ole-root')?.querySelector('.ole-card.phone') : null;
    if (!el || !card || typeof ResizeObserver === 'undefined') return;
    const place = () => {
      const foot = el.offsetParent?.getBoundingClientRect().bottom ?? 0;
      el.style.bottom = `${Math.round(foot - card.getBoundingClientRect().top + 8)}px`;
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(card);
    if (el.offsetParent) watch.observe(el.offsetParent);
    return () => {
      watch.disconnect();
      el.style.bottom = '';
    };
  }, [covers]);
  return (
    <div ref={ref} className="ole-beside docked foot">
      {children}
    </div>
  );
}

/** What is to be said about the supply of the board that is being changed, and
 *  what the button does. `own`: the board of the circuit in the card. */
export function useMainSwitch(own?: string) {
  const t = useT();
  const n = useNumberText();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const { busId, changed } = useBoardWatch();

  // An edit while one of its circuits is in the card is about that board. Not
  // the mere look at an old drawing: the checks speak about those.
  const before = useRef(diagram);
  useEffect(() => {
    if (before.current === diagram) return;
    before.current = diagram;
    if (own) watchBoard(own);
  }, [diagram, own]);

  const said = useMemo(() => {
    if (!busId || !internal.buses.has(busId)) return null;
    const over = overloadAbove(diagram, internal, busId);
    const nameOf = (id: string) => {
      const name = shownName(internal.elements.get(id)!.element);
      return id === mainSwitchOf(diagram, internal, busId) ? t('main.switch', { name }) : name;
    };
    const standard = diagram.meta?.symbolStandard === 'ansi' ? 'NEC' : 'IEC\u00a060364';
    if (over) {
      const { switchId, next, cable, level, because, largest } = over;
      const name = nameOf(switchId);
      const about = !next
        ? t('main.noRating')
        : cable === 'small'
          ? t('main.cableSmall', { next, cable: level.cable!.text, ampacity: level.cable!.ampacity! })
          : cable === 'unknown'
            ? t('main.cableUnknown', { next })
            : '';
      const [fix = null] = fixesFor(diagram, level, t).fixes;
      return {
        at: switchId,
        short: t('tbl.mainOver', { name, rating: over.rating }),
        text: overText(t, n, level, name),
        next,
        sub: [
          because && t(`why.${because}`),
          largest && t('main.largest'),
          level.withMargin !== undefined && level.spread === 'even' && t('main.even'),
          factorText(t, n, level),
          about,
          t('feed.estimateShort', { standard })],
        fix,
      };
    }
    // It was changed here, and its cable stayed as it was.
    const [route] = supplyPath(diagram, internal, busId).routes;
    for (const l of route?.levels ?? []) {
      // Undone, it is not what was changed any more.
      if (!changed.some((c) => c.id === l.id && c.rating === l.rating) || !l.rating || l.cable?.ampacity === undefined || l.cable.ampacity >= l.rating) continue;
      return {
        at: l.id,
        short: null,
        text: t('main.cableStill', { name: nameOf(l.id), rating: l.rating, cable: l.cable.text, ampacity: l.cable.ampacity }),
        sub: [t('feed.estimateShort', { standard })],
        next: undefined,
        fix: null,
      };
    }
    return null;
  }, [busId, changed, diagram, internal, t, n]);

  if (!said) return null;
  const { fix, at, next } = said;
  const make = () => {
    if (!fix || !next) return;
    useBoardWatch.setState({ changed: [...changed, { id: at, rating: next }] });
    applyFix(fix);
    useNotice.getState().show(t('main.done'), 6000);
  };
  return { ...said, make };
}

export function MainSwitchHint() {
  const t = useT();
  const phone = usePhoneShell();
  const own = useCircuitInHand()?.circuit.busId;
  const covers = usePanels((s) => s.cardCoversBar);
  const [out, setOut] = useState(false);
  const said = useMainSwitch(own);
  const closed = useBoardWatch((s) => s.closed);
  const open = said !== null && said.text !== closed;
  const text = said?.text;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      // In a field, and in a preview, it means that.
      if (e.key !== 'Escape' || e.isComposing || (e.target as Element | null)?.closest?.('input, textarea, select')) return;
      useBoardWatch.setState({ closed: text });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, text]);

  if (!said || !open) return null;
  const { fix, at, make } = said;
  const body = (
    <div className="ole-glass ole-f ole-fix-hint" role="status">
      <i aria-hidden />
      <span>
        {said.text}
        <small>{sentences(phone && covers ? said.sub.slice(0, -1) : said.sub)}</small>
      </span>
      {fix && (
        <button type="button" className="ole-b" title={fix.change} onClick={make}>
          {fix.label}
        </button>
      )}
      <button type="button" className="x" aria-label={t('common.close')} onClick={() => useBoardWatch.setState({ closed: said.text })}>
        <Sm name="close" />
      </button>
    </div>
  );
  if (phone) return <OverCard>{body}</OverCard>;
  return (
    <>
      <BesideElement at={at} onOut={setOut}>
        {out ? null : body}
      </BesideElement>
      {out && <div className="ole-beside docked top">{body}</div>}
    </>
  );
}
