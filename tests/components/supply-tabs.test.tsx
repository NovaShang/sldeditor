/**
 * "Fed from" and "Feeds" in the card: the path over three sheets, two
 * supplies, a board nobody has linked, and a drawing that is only looked at.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k), clear: () => mem.clear(), key: () => null, length: 0 },
  });
});

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { useCardTabs } from '../../src/components/shell/card-tabs';
import { useHostActions } from '../../src/hooks/use-host-actions';
import { useNotice } from '../../src/hooks/use-notice';
import { t, useLocale, type Locale } from '../../src/i18n';
import { EXTRA_LOCALES } from '../../src/i18n/locales';
import { buildExportSvg } from '../../src/lib/export-image';
import * as saver from '../../src/lib/file-saver';
import * as graph from '../../src/lib/supply-graph';
import type { DiagramFile } from '../../src/model';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import { showOwn } from '../../src/store/own-card';
import { useHighlight } from '../../src/store/highlight';
import { usePickUpstream } from '../../src/store/pick-upstream';
import { ats, doubleFeed, ups } from '../lib/switching-drawings';
import { Drawing, large, ring, threeLevels, twoTransformers } from '../lib/supply-drawings';
import { undrawn } from '../lib/undrawn-supplies';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture', 'scrollIntoView'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}

const S = () => useEditorStore.getState();
const lit = () => useHighlight.getState().highlight;
const real = Element.prototype.getBoundingClientRect;
let width = 1366;
let host: HTMLDivElement;
let root: Root;
/** Without the marks that keep a figure together in Arabic. */
const plain = (s: string | null | undefined) => (s ?? '').replace(/[\u2066\u2069]/g, '');
const $ = (q: string) => host.querySelector<HTMLElement>(q);
const all = (q: string) => [...host.querySelectorAll<HTMLElement>(q)];
const wait = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const button = (name: string) => all('button').find((b) => b.textContent === name);
async function mount(d: DiagramFile, readOnly = false) {
  if (!readOnly) act(() => S().setDiagram(d));
  await act(async () => root.render(createElement(OneLineEditor, readOnly ? { readOnly, diagram: d } : {})));
  await wait();
}
const select = (...ids: string[]) => act(async () => S().setSelection(ids));
const open = (name: 'Fed from' | 'Feeds') => click(all('[role="tab"]').find((b) => b.textContent === name));
const levels = () => all('.ole-levels li button').map((b) => [b.querySelector('span')!.textContent, plain(b.querySelector('strong, em')?.textContent)]);
const stops = () => all('.ole-stops button').map((b) => [...b.children].map((c) => plain(c.textContent)).join(' | '));
const tags = () => Object.fromEntries((lit()?.tags ?? []).filter((t) => !t.near).map((t) => [t.at, [t.name, t.text].filter(Boolean).join(' ')]));

beforeEach(() => {
  width = 1366;
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = { left: 0, top: 0, right: width, bottom: 854, width, height: 854, x: 0, y: 0 };
    return (this.matches('.ole-canvas-root, [data-ole-view]') ? { ...r, toJSON: () => r } : real.call(this)) as DOMRect;
  };
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  S().setReadOnly(false);
  S().setActiveTool('select');
  localStorage.clear();
  localStorage.setItem('ole-onboarding-dismissed', '1');
  act(() => useLocale.setState({ locale: 'en' }));
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  Element.prototype.getBoundingClientRect = real;
  useCardTabs.setState({ chosen: null });
  usePickUpstream.setState({ incomer: null, picking: false });
  act(() => {
    S().setReadOnly(false);
    S().clearSelection();
  });
});

describe('where it comes from', () => {
  it.each(['fedFrom', 'arrows'] as const)('three levels on three sheets, joined by %s', async (how) => {
    await mount(threeLevels(how));
    await select('L-K1');
    expect(lit()).toBeNull();
    await open('Fed from');
    expect(levels()).toEqual([
      ['Utility', expect.stringMatching(/^\d\.\d A$/)],
      ['QH', expect.stringMatching(/ \/ 630 A$/)],
      ['T1 transformer', '122.7 / 577 A'],
      ['QF1', '122.7 / 630 A'],
      [how === 'arrows' ? 'P7 B2' : 'P7 Floor 5', '65.0 / 63 A'],
      ['Q0', '65.0 / 100 A'],
      [how === 'arrows' ? 'W3 B3' : 'W3 Kitchen', '14.4 / 25 A'],
      ['K0', '14.4 / 25 A'],
      ['K1 load K1', '8.7 / 16 A'],
    ]);
    expect(all('.ole-levels li[data-over]')).toHaveLength(1);
    expect(lit()).toMatchObject({ dim: true, links: [{}, {}] });
    expect(tags()).toEqual({ 'L-K1': 'K1 load K1 8.7 A', P7: 'P7 65.0 / 63 A', T1: 'T1 21%' });
    expect($('.ole-feed-foot')!.textContent).toContain('Estimate, by IEC 60364.');
    // Back at the properties nothing fades.
    await click(all('[role="tab"]')[0]);
    expect(lit()).toBeNull();
  });

  it('goes to a level, and keeps asking the same question', async () => {
    await mount(threeLevels('fedFrom'));
    await select('L-K1');
    await open('Fed from');
    const before = getViewportApi()!.getViewport();
    await click(all('.ole-levels li button')[4]);
    await wait(320);
    expect(S().selection).toEqual(['L-K1']);
    expect(levels()).toHaveLength(9);
    expect(getViewportApi()!.getViewport()).not.toEqual(before);
  });

  it('a level that is not enough offers the change, as one undo step', async () => {
    await mount(threeLevels('fedFrom'));
    await select('Q0');
    await open('Fed from');
    expect(plain($('.ole-fix')!.textContent)).toContain('P7 is too small, by 2 A.');
    await click(button('Change to 80 A'));
    await click(button('Confirm'));
    expect(S().diagram.elements.find((e) => e.id === 'P7')!.params!.In).toBe(80);
    expect($('.ole-fix')).toBeNull();
    act(() => S().undo());
    expect(S().diagram.elements.find((e) => e.id === 'P7')!.params!.In).toBe(63);
  });

  it('two supplies: says which one feeds now, and what the other one takes', async () => {
    await mount(twoTransformers('open'));
    await select('L-F1');
    await open('Fed from');
    const routes = () => all('.ole-feed-routes button').map((b) => [...b.children].map((c) => c.textContent).join(': '));
    expect(routes()).toEqual(['Grid 1: supplying now', 'Grid 2: standby, through QC']);
    expect(lit()!.lit).not.toContain('T2');
    await click(all('.ole-feed-routes button')[1]);
    expect(lit()!.lit).toContain('T2');
    expect(tags().QC).toBe('QC open');
    await act(async () => S().setDiagram(twoTransformers('closed')));
    await select('L-F1');
    await open('Fed from');
    expect(routes()).toEqual(['Grid 1: supplying together', 'Grid 2: supplying together']);
  });

  it('a ring ends like anything else', async () => {
    await mount(ring());
    await select('L-F3');
    await open('Fed from');
    expect(levels().length).toBeGreaterThan(3);
    await act(async () => showOwn('L-F3'));
    await open('Feeds');
    expect(plain($('.ole-feed-head')!.textContent)).toBe('This is a load. Nothing hangs below it.');
  });

  it('names what is missing and invents nothing', async () => {
    const d = threeLevels('fedFrom');
    delete d.elements.find((e) => e.id === 'L-K2')!.params;
    await mount(d);
    await select('L-K1');
    await open('Fed from');
    expect(levels().at(-2)).toEqual(['K0', 'at least 8.7 / 25 A']);
    expect($('.ole-feed-foot')!.textContent).toContain('No power given, so not counted: load K2.');
    await click(button('Fill in'));
    expect(S().selection).toEqual(['L-K2']);
    expect($('.ole-feed')).toBeNull();
  });
});

describe('a board nobody has linked', () => {
  const at = async () => {
    await mount(threeLevels('nothing'));
    await select('L-K1');
    await open('Fed from');
  };
  it('says so, takes one of the circuits it offers, and gives it back', async () => {
    await at();
    expect(plain($('.ole-feed-ask')!.textContent)).toContain('Supply not known');
    const first = $('.ole-feed-ask .cand')!;
    expect(plain(first.textContent)).toBe('W3 KitchenSheet 2, 25 A, name fits, same rating');
    const steps = S().past.length;
    await click(first);
    expect(S().past.length).toBe(steps + 1);
    expect(S().diagram.elements.find((e) => e.id === 'K0')!.fedFrom).toBe('W3');
    // One further up now.
    expect(levels()[0][0]).toBe('Q0');
    act(() => S().undo());
    expect(S().diagram.elements.find((e) => e.id === 'K0')).not.toHaveProperty('fedFrom');
  });

  const press = (el: Element, x = 5, y = 5) =>
    act(async () => {
      const init = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y };
      el.dispatchEvent(new PointerEvent('pointerdown', init));
      window.dispatchEvent(new PointerEvent('pointerup', init));
    });
  it('is pointed at on the drawing', async () => {
    await at();
    await click(button('Point at it'));
    expect(usePickUpstream.getState().picking).toBe(true);
    expect(lit()!.lit).toContain('W3');
    expect(lit()!.lit).not.toContain('K1');
    // One that would go round in a loop.
    await press($('[data-element-id="K1"]')!, 1300, 850);
    expect(useNotice.getState().text).toMatch(/^Not this one/);
    expect(S().selection).toEqual(['L-K1']);
    await press($('[data-element-id="W3"]')!);
    expect(S().diagram.elements.find((e) => e.id === 'K0')!.fedFrom).toBe('W3');
    expect(usePickUpstream.getState().picking).toBe(false);
  });
  it('Esc ends the pointing and keeps the selection', async () => {
    await at();
    await click(button('Point at it'));
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    expect(usePickUpstream.getState().picking).toBe(false);
    expect(S().selection).toEqual(['L-K1']);
    expect($('.ole-feed-ask')).not.toBeNull();
  });
  it('the link is among the properties of the incomer, to change and to take off', async () => {
    await mount(threeLevels('fedFrom'));
    await select('K0');
    expect($('.ole-fed-row')!.textContent).toContain('W3 Sheet 2');
    await click(button('Change'));
    expect(plain($('.ole-feed-ask')!.textContent)).toContain('Another supply for K0');
    await click(button('Cancel'));
    expect($('.ole-feed-ask')).toBeNull();
    await click(all('[role="tab"]')[0]);
    await click(button('Remove'));
    expect(S().diagram.elements.find((e) => e.id === 'K0')).not.toHaveProperty('fedFrom');
    expect($('.ole-fed-row')).toBeNull();
  });
});

const NOTICE = 'For reading the drawing only. Not a switching order and no proof that anything is dead. Check on site and test for voltage.';
const heads = () => all('.ole-feed h3').map((h) => plain(h.textContent));
const see = async (d: DiagramFile, id: string, readOnly = false) => {
  await mount(d, readOnly);
  await select(id);
  await open('Feeds');
};

describe('a board drawn with a source of its own', () => {
  /** Board on sheet 2 with a source called `name`; F6 on sheet 1 goes there. */
  function sheets(name: string): DiagramFile {
    const g = new Drawing();
    const [one, two] = [g.sheet('Main'), g.sheet('Kitchen')];
    const sw = (id: string) => ({ id, kind: 'breaker', name: id, params: { In: 63, poles: 3 } });
    const grid = (id: string, n: string) => ({ id, kind: 'grid-source', name: n, params: { Un: 0.4 } });
    g.bus('B1', one, 300, 300, 600).put(grid('G0', 'Grid'), one, 100, 20).put(sw('Q1'), one, 100, 160).wire('G0.t_bottom', 'Q1.t1').wire('Q1.t2', 'B1');
    g.feeders('B1', one, 150, 300, [{ id: 'F5', In: 63, kw: 3 }]).put(sw('F6'), one, 400, 400).wire('B1', 'F6.t1');
    g.bus('B2', two, 300, 300, 400).put(grid('G1', name), two, 100, 20).put(sw('Q2'), two, 100, 160).wire('G1.t_bottom', 'Q2.t1').wire('Q2.t2', 'B2');
    return g.feeders('B2', two, 150, 300, [{ id: 'K1', In: 16, kw: 2 }]).d;
  }
  it('named after a circuit: that one is offered, and linked it is on the way up', async () => {
    await see(sheets('From F6'), 'F6');
    expect(plain($('.ole-feed-foot')!.textContent)).toContain('Boards whose supply the drawing does not give, not counted here: 1.');
    await select('G1');
    await open('Fed from');
    expect(plain($('.ole-feed-ask')!.textContent)).toContain('By its name it comes from F6 on this drawing');
    expect($('.ole-feed')!.textContent).not.toContain('This is the supply itself.');
    expect(all('.ole-feed-ask .cand').map((x) => x.textContent)).toHaveLength(1);
    await click($('.ole-feed-ask .cand'));
    expect(S().diagram.elements.find((e) => e.id === 'G1')).toMatchObject({ kind: 'grid-source', fedFrom: 'F6' });
    expect($('.ole-feed-ask')).toBeNull();
    await select('F6');
    await open('Feeds');
    expect(stops()).toHaveLength(1);
    expect($('.ole-feed-foot')!.textContent).not.toContain('does not give');
  });
  it('with a name that says nothing: only said, on both sides', async () => {
    await see(sheets('Grid'), 'F6');
    expect(plain($('.ole-feed-foot')!.textContent)).toContain('Boards drawn with a supply of their own, not counted here: 1.');
    await select('Q1');
    await open('Fed from');
    expect(plain($('.ole-feed-foot')!.textContent)).toContain('Boards drawn with a supply of their own, not counted here: 1.');
    expect($('.ole-feed-ask')).toBeNull();
  });
});

describe('what it feeds', () => {
  it('circuit by circuit, a board as one line, under the warning', async () => {
    await see(threeLevels('fedFrom'), 'QF1');
    expect($('.ole-feed')!.firstElementChild!.textContent).toBe(NOTICE);
    expect($('.ole-feed')!.firstElementChild!.className).toBe('ole-feed-stick');
    expect(plain($('.ole-feed-head')!.textContent)).toBe('On the drawing, with it disconnected: goes off: 2, 85 kW in all');
    expect(heads()).toEqual(['Goes off']);
    expect(stops()).toEqual(['P1 load P1 | 40 kW', 'P7 Floor 5 | 45 kW | Sheet 2, Sheet 3, loads: 4']);
    expect(lit()!.lit).toContain('K1');
    expect(lit()!.lit).not.toContain('T1');
    // The panel drawn for the board means the board.
    await select('L-P7');
    expect(stops()).toHaveLength(3);
  });
  it('another supply stands in the heading, once for all it is there for', async () => {
    await see(twoTransformers('open'), 'T1');
    expect(heads()).toEqual(['Goes off, another supply is drawn: Grid 2']);
    expect(stops()).toEqual(['F1 load F1 | 200 kW']);
  });
  it('with the tie closed nothing is said to go off, nor to stay on', async () => {
    await see(twoTransformers('closed'), 'T1');
    expect(plain($('.ole-feed-head')!.textContent)).toBe('On the drawing, with it disconnected: may stay on: 1');
    expect(heads()).toEqual(['May stay on, may still be live']);
    expect(stops()[0]).toBe('F1 load F1 | Still connected to Grid 2 on the drawing | 200 kW');
    expect($('.ole-feed-mind')!.textContent).toBe('The outgoing side may still be live: Grid 2.');
    expect(lit()!.maybe).toContain('L-F1');
    expect(lit()!.lit).not.toContain('L-F1');
  });
  it('what may stay on comes first; what changes over by itself is said in red', async () => {
    await see(ats(), 'Q1');
    expect(heads()).toEqual(['May stay on, may still be live', 'Goes off']);
    expect($('.ole-feed h3')!.dataset.maybe).toBe('');
    expect($('.ole-feed-red')!.textContent).toBe('May come back on its own');
    expect(stops()[0]).toContain('may change over by itself');
  });
});

describe('what is not certain', () => {
  const said = () => plain($('.ole-feed')!.textContent);
  it('a switch that stands open, and one without a supply', async () => {
    await see(twoTransformers('open'), 'QC');
    expect(said()).toContain('On the drawing it stands open.May be live from Grid 1, Grid 2.');
    const dead = twoTransformers('open');
    dead.elements = dead.elements.map((e) => (e.id === 'Q1' ? { ...e, state: { open: true } } : e));
    await see(dead, 'F1');
    expect(said()).toContain('The drawing shows no supply here. Test for voltage before any work.');
  });
  it('a part of the drawing without a source', async () => {
    await see(undrawn.upperBars, 'H1');
    expect(all('.ole-feed-mind').map((x) => plain(x.textContent))).toEqual(['The drawing shows no supply for this part.', 'The outgoing side may still be live: UP2.']);
  });
  it('lines whose end is not drawn: some by name, the number in full', async () => {
    await see(undrawn.below('Q9'), 'Q1');
    expect(all('.ole-feed-mind').map((x) => plain(x.textContent))).toEqual(['Lines whose end is not drawn: 1 (Q9). If one is an incomer, it may still be live.']);
    await see(undrawn.looseAbove(6), 'Q1');
    expect(plain($('.ole-feed-mind')!.textContent)).toBe('Lines whose end is not drawn: 6 (U0, U1, U2 and 3 more). If one is an incomer, it may still be live.');
    await see(undrawn.transformerBelow, 'Q1');
    act(() => useLocale.setState({ locale: 'zh' }));
    expect(plain($('.ole-feed-mind')!.textContent)).toBe('有 1 路末端没画：Q2。如果是进线，可能仍带电。');
  });
  it('and on a phone', async () => {
    width = 390;
    await see(undrawn.looseAbove(4), 'Q1');
    expect(plain($('.ole-feed-peek > .ole-feed-maybe')!.textContent)).toBe('Lines whose end is not drawn: 4 (U0, U1, U2, U3). If one is an incomer, it may still be live.');
  });
  it('a tie between sections that each have a supply: says why its list is empty', async () => {
    await see(twoTransformers('closed'), 'QC');
    expect(stops()).toEqual([]);
    expect(plain($('.ole-feed-head')!.textContent)).toBe('Loads also connected through it that have a supply of their own on the drawing, not listed: 2.');
    expect($('.ole-feed-mind')!.textContent).toContain('The outgoing side may still be live');
  });
  it('and the same on a phone', async () => {
    width = 390;
    await see(undrawn.upperBars, 'H1');
    expect(plain($('.ole-feed-peek')!.textContent)).toContain('The drawing shows no supply for this part.');
  });
  it('a UPS below: its loads may stay on, and both sides may be live', async () => {
    await see(ups(), 'Q1');
    expect(stops()[0]).toContain('Still connected to UPS1 on the drawing');
    expect(said()).toContain('The outgoing side may still be live: UPS1.');
    expect(said()).toContain('The incoming side stays live: Grid.');
  });
  it('how many switches have no position', async () => {
    await see(twoTransformers('open'), 'Q1');
    expect(said()).toContain('Switches not marked open or closed on the drawing are all taken as closed (4).');
  });
  it('the warning is there when it is only looked at, and nothing is there to export', async () => {
    await see(twoTransformers('open'), 'Q1', true);
    expect(said()).toContain(NOTICE);
    expect(button('Export the affected loads')).toBeUndefined();
  });
  it('the file: warning, title, project, time and total first', async () => {
    let text = '';
    const save = vi.spyOn(saver, 'saveFile').mockImplementation(async (blob, name) => {
      const reader = new FileReader();
      reader.onload = () => void (text = `${name}\n${reader.result as string}`);
      reader.readAsText(blob as Blob);
    });
    const d = twoTransformers('open');
    d.elements = [...d.elements, { id: 'QX', kind: 'breaker', name: 'QX' }];
    d.wires = [...d.wires!, { id: 'x', ends: ['B1', 'QX.t1'] }];
    await see(d, 'Q1');
    act(() => useHostActions.setState({ projectName: 'Plant 4' }));
    await click(button('Export the affected loads'));
    await wait();
    expect(save).toHaveBeenCalledOnce();
    const lines = plain(text).split(/\r?\n/);
    expect(lines[0]).toBe('Affected loads Q1.csv');
    expect(lines[1]).toContain(NOTICE);
    expect(lines.slice(2, 5)).toEqual(['"Affected loads"', '"From the drawing: what disconnecting Q1 affects"', '"Plant 4"']);
    expect(lines[5]).toMatch(/20\d\d/);
    expect(lines[6]).toContain('goes off: 2, at least 200 kW in all');
    expect(lines[7]).toContain('Lines whose end is not drawn: 1 (QX).');
    expect(lines.join('\n')).toContain('"Goes off, another supply is drawn: Grid 2"');
    act(() => useHostActions.setState({ projectName: undefined }));
  });
  it('on a phone: warning, total and a way to the rest, then the row in the same order', async () => {
    width = 390;
    await see(ats(), 'Q1');
    const peek = plain($('.ole-feed-peek')!.textContent);
    expect(peek.startsWith(NOTICE)).toBe(true);
    expect(peek).toContain('May come back on its own');
    expect(button('Details')).toBeDefined();
    const row = [...$('.ole-feed-cells')!.children].map((c) => plain(c.textContent));
    expect(row[0]).toBe('May stay on, may still be live');
    expect(row).toContain('Goes off');
  });
  it('in no language does it say what to operate', () => {
    // "open", "close", "switch on/off", "first" as orders, and "will not go off".
    const orders = /先断开|先合|再合|合上|拉开|不会停|继续供电|\b(open|close|switch) (Q|\{|it|the)|\bfirst\b|\bthen\b|\bkeeps? running|öffnen Sie|schließen Sie|zuerst|einschalten|ausschalten|\babra\b|\bcierre\b|\bprimero\b|ouvrez|fermez|d'abord|\bfeche\b|primeiro|отключите|включите|сначала|замкните|разомкните|入れて|開いてくだ|切って|投入して|まず|أغلق|افتح|أولاً|ابتدا|ببندید|باز کنید|תחילה|סגור את|פתח את/iu;
    const keys = ['notice', 'ifOpened', 'countKw', 'countKwMin', 'count', 'countMaybe', 'nothingDrawn', 'standsOpen', 'dead', 'noSource', 'mayStay', 'off', 'offWithOther', 'still', 'sourceThrough', 'line', 'autoRow', 'positionUnset', 'auto', 'outgoing', 'incomingLive', 'maybeLive', 'unsetCount', 'unlinkedBoards', 'openEnds', 'elsewhere', 'ownSupply', 'handOver', 'noLoad', 'listTitle', 'listFor', 'standbyThrough', 'export', 'after'] as const;
    for (const code of ['en', 'zh', ...Object.keys(EXTRA_LOCALES)] as Locale[]) {
      act(() => useLocale.setState({ locale: code }));
      for (const k of keys) {
        const text = t(`trace.${k}`);
        expect(text, `${code} ${k}`).not.toMatch(/^trace\./);
        expect(text, `${code} ${k}`).not.toMatch(orders);
      }
    }
  });
  it('two feeders from one supply are told apart', async () => {
    await mount(doubleFeed('open'));
    await select('L-S1');
    await open('Fed from');
    expect(all('.ole-feed-routes button b').map((b) => b.textContent)).toEqual(['Grid via I1', 'Grid via I2']);
  });
});

describe('where the tabs are', () => {
  it('not for a wire, a note or a circuit diagram', async () => {
    await mount(threeLevels('fedFrom'));
    await act(async () => S().setSelectedWire('B1>P1.t1'));
    // First its circuit, which has them.
    expect(all('[role="tab"]')).toHaveLength(3);
    await act(async () => showOwn('B1>P1.t1'));
    expect(all('[role="tab"]')).toEqual([]);
    await select('B1');
    expect(all('[role="tab"]')).toHaveLength(3);
    await act(async () => S().setDiagram({ version: '1', meta: { diagramType: 'circuit' }, elements: [{ id: 'F1', kind: 'breaker' }], layout: { F1: { at: [0, 0] } } }));
    await select('F1');
    expect($('.ole-card')).not.toBeNull();
    expect(all('[role="tab"]')).toEqual([]);
  });
  it('a drawing that is only looked at: to read, with nothing that changes it', async () => {
    await mount(threeLevels('fedFrom'), true);
    await select('L-K1');
    await open('Fed from');
    expect(levels()).toHaveLength(9);
    expect($('.ole-fix .ole-b')).toBeNull();
    await open('Feeds');
    expect(all('.ole-feed .ole-b')).toEqual([]);
    await act(async () => root.render(createElement(OneLineEditor, { readOnly: true, diagram: threeLevels('nothing') })));
    await select('L-K1');
    await open('Fed from');
    expect(plain($('.ole-feed-ask')!.textContent)).toBe('Supply not known');
  });
  it('small cells in one row on a phone', async () => {
    width = 390;
    await mount(threeLevels('fedFrom'));
    await select('L-W1');
    await open('Fed from');
    expect(all('.ole-card.phone .ole-feed-cells button').map((b) => b.textContent)).toContain('P7103%');
    expect($('.ole-feed-cells [data-tone="bad"]')!.textContent).toBe('P7103%');
    expect($('.ole-feed-cells [data-tone="here"]')!.textContent).toMatch(/^W1\d+%$/);
  });
});

describe('sheets seen from far', () => {
  it('have their number over them, in no export', async () => {
    await mount(threeLevels('fedFrom'));
    await select('L-W1');
    await act(async () => getViewportApi()!.setViewport({ scale: 0.2, tx: 0, ty: 0 }));
    expect(all('.ole-sheet-captions span').map((x) => x.textContent)).toEqual(['Sheet 1', 'Sheet 2', 'Sheet 3']);
    expect(all('.ole-sheet-captions [data-on]')).toHaveLength(0);
    await open('Fed from');
    await act(async () => getViewportApi()!.setViewport({ scale: 0.2, tx: 0, ty: 0 }));
    expect(all('.ole-sheet-captions [data-on]').map((x) => x.textContent)).toEqual(['Sheet 1', 'Sheet 2']);
    expect(JSON.stringify(buildExportSvg(S().internal, {}))).not.toContain('ole-sheet-captions');
    await act(async () => getViewportApi()!.setViewport({ scale: 1 }));
    expect($('.ole-sheet-captions')).toBeNull();
  });
});

describe('factors', () => {
  const eased = (demand: number | string) => {
    const d = threeLevels('fedFrom');
    return { ...d, buses: d.buses!.map((b) => (b.id === 'B2' ? { ...b, params: { ...b.params, demand } } : b)) } as DiagramFile;
  };
  it('where a level is enough only by them, it says so and which', async () => {
    // 45 kW are 65 A on 63 A; × 0.9 they are 58.5.
    await mount(eased(0.9));
    await select('L-W1');
    await open('Fed from');
    const text = plain($('.ole-feed')?.textContent);
    expect(text).toContain('Simultaneity factor 0.9 included. Without the factors 63 A would not be enough.');
    expect(text).not.toContain('is too small');
  });
  it('one that cannot be read is said, and so is what chargers need', async () => {
    await mount(eased(80));
    await select('B2');
    expect(host.textContent).toContain('The factor cannot be read, so 1 is used.');
    const d = eased(1);
    d.elements = d.elements.map((e) => (e.id === 'L-W1' ? { ...e, kind: 'ev-charger', params: { P: 11, demand: 0.5 } } : e));
    await mount(d);
    await select('L-W1');
    expect(host.textContent).toContain('Without load management take 1 (IEC\u00a060364-7-722).');
  });
});

describe('600 elements', () => {
  it('the index is built once for a drawing, whatever is selected', async () => {
    const built = vi.spyOn(graph, 'supplyIndex');
    const plain = large(600);
    for (const e of plain.elements) delete e.fedFrom;
    await mount(plain);
    // The checks go through all circuits once the drawing is there, and the card
    // of a circuit sizes it: all on the one there is.
    for (const id of ['B1', 'M3', 'F1-1', 'F2-2']) await select(id);
    expect(new Set(built.mock.results.map((r) => r.value)).size).toBe(1);
    built.mockClear();
    // The boards are fed over links: the checks add up over them too.
    await mount(large(600));
    await select('F1-1');
    await open('Fed from');
    expect(built).toHaveBeenCalled();
    const first = built.mock.results[0].value;
    await select('F4-4');
    expect(built.mock.results.every((r) => r.value === first)).toBe(true);
    built.mockRestore();
  }, 60_000);
});

it('a feeder without a length on the way: no drop, or at least so much', async () => {
  const d = threeLevels('arrows');
  const cable = d.wires!.find((w) => w.id.startsWith('W1.t2'))!;
  const without = (length: number): DiagramFile => ({
    ...d,
    wires: d.wires!.map((w) => (w === cable ? { ...w, params: { ...w.params, length } } : w.params?.length && w.id !== cable.id ? { ...w, params: { size: w.params.size } } : w)),
  });
  for (const [length, text] of [[20, t('feed.lengthOpen')], [900, 'at least']] as const) {
    await mount(without(length));
    await select('L-W1');
    await open('Fed from');
    expect($('.ole-feed-foot')!.textContent).toContain(text);
    expect(/Voltage drop to/.test($('.ole-feed-foot')!.textContent!)).toBe(length === 900);
  }
});
