/**
 * The checks, the table of circuits and the check before an export say the same
 * of one drawing: before a change that puts it right, after it, and after undo.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { problemItems, lookThrough } from '../../src/components/handin/items';
import { checkOf, rowsNow } from '../../src/components/table/actions';
import { problemsFor } from '../../src/health/problems';
import { usePanels } from '../../src/hooks/use-panels';
import { t, useLocale } from '../../src/i18n';
import { libText } from '../../src/i18n/library';
import { troubleOf } from '../../src/lib/circuit-trouble';
import { sizingOf } from '../../src/lib/auto-size';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import { useCardOverride } from '../../src/store/card-override';
import { sixSheets } from '../lib/six-sheets';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
if (!('scrollIntoView' in Element.prototype)) Object.assign(Element.prototype, { scrollIntoView: () => {} });

const S = () => useEditorStore.getState();
const SMALL = 'The breaker is smaller than the load current.';
let host: HTMLDivElement;
let root: Root;
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const settled = async (what: () => void) => {
  for (let i = 0; ; i++) {
    try {
      return what();
    } catch (e) {
      if (i > 60) throw e;
      await wait(50);
    }
  }
};
const number = () => host.querySelector('.ole-checks b')?.textContent ?? '0';
const dots = () => [...host.querySelectorAll('.ole-sheets li')].flatMap((li, i) => (li.querySelector('.dot') ? [i + 1] : []));
const panel = () => host.querySelector<HTMLElement>('.ole-health-panel')!;
const inPanel = () => [...panel().querySelectorAll<HTMLElement>('[data-item]')].filter((x) => !x.closest('section')).map((x) => x.querySelector('.hd')!.textContent);
const inTable = () => rowsNow(S().diagram, S().internal).rows.flatMap((r) => (checkOf(t, r, null).bad ? [`${r.cells.name} ${r.cells.load}: ${checkOf(t, r, null).text}`] : []));
const inExport = () => lookThrough(S().diagram, S().internal, { t, libT: libText, locale: 'en' }).items.filter((i) => i.part === 'fix').map((i) => i.title);

beforeEach(async () => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  useLocale.setState({ locale: 'en' });
  useCardOverride.getState().close();
  usePanels.setState({ mainView: 'drawing', healthOpen: false, checksPage: 'problems' });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => S().setDiagram(sixSheets()));
  await act(async () => root.render(<OneLineEditor />));
  await settled(() => expect(number()).toBe('1'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('six sheets with one breaker too small', () => {
  const agree = async (lines: string[], on: number[]) => {
    await settled(() => {
      expect(number()).toBe(String(lines.length));
      expect(inPanel()).toEqual(lines);
    });
    expect(inTable()).toEqual(lines);
    expect(inExport()).toEqual(lines);
    expect(dots()).toEqual(on);
  };

  it('all three say so, and all three say no more once it is put right', async () => {
    await click(host.querySelector('.ole-checks'));
    const line = `P7 Offices 5: ${SMALL}`;
    await agree([line], [1]);
    expect(panel().textContent).not.toContain(t('health.none'));
    expect(host.querySelectorAll('.ole-health-marker')).toHaveLength(1);
    const fix = () => panel().querySelector<HTMLElement>('.ole-fix button');
    await settled(() => expect(fix()?.textContent).toBe('Change to 250 A'));
    await click(fix());
    await click(fix());
    await agree([], []);
    await act(async () => S().undo());
    await agree([line], [1]);
  }, 30_000);

  it('what is not filled in and what is wrong on paper stands below, not counted', async () => {
    await click(host.querySelector('.ole-checks'));
    await settled(() => expect(panel().querySelector('[data-part="fill"]')?.textContent).toContain('Cables without a size'));
    expect(panel().querySelector('[data-part="page"]')).not.toBeNull();
    expect(number()).toBe('1');
  }, 30_000);

  it('left as it is, it is counted nowhere and can be taken back', async () => {
    await click(host.querySelector('.ole-checks'));
    await settled(() => expect(inPanel()).toHaveLength(1));
    await click([...panel().querySelectorAll('.mute')].find((b) => b.textContent === t('health.dismiss')));
    await agree([], []);
    expect(rowsNow(S().diagram, S().internal).rows.find((r) => r.cells.name === 'P7')!.accepted).toBe(true);
    await click([...panel().querySelectorAll('button')].find((b) => b.textContent === t('health.restore')));
    await agree([`P7 Offices 5: ${SMALL}`], [1]);
  }, 30_000);
});

describe('one fault by two rules', () => {
  it('is in the list once, and stays dismissed under its other name', () => {
    const d = sixSheets();
    d.elements.find((e) => e.id === 'P11')!.params!.In = 100;
    act(() => S().setDiagram(d));
    const about = () => problemsFor(S().diagram, S().internal).filter((p) => p.ids[0] === 'P11');
    expect(about().map((p) => p.sort)).toEqual(['circuit']);
    expect(troubleOf(sizingOf(S().diagram, S().internal, 'P11'))).toEqual(['device-below-load']);
    expect(about()[0].dismissed).toBe(false);
    act(() => S().setHealthDismissed('rating-below-load:P11', true));
    expect(about().map((p) => p.dismissed)).toEqual([true]);
    expect(problemItems(S().diagram, S().internal, about(), t, 'en').dismissed).toHaveLength(1);
  });
});
