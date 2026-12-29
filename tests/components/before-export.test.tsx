/**
 * The card before an export and the material list, in the editor: only with
 * something new to say, never in the way, and every change one undo step.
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
import { closeBeforeExport, closeChecks, openChecks, hasNewBeforeExport, openBeforeExport, openMaterialList, prepareBeforeExport } from '../../src';
import { lookSteps, lookThrough } from '../../src/components/handin/items';
import { compile } from '../../src/compiler';
import { problemsFor } from '../../src/health/problems';
import { usePanels } from '../../src/hooks/use-panels';
import { t, useLocale } from '../../src/i18n';
import { libText } from '../../src/i18n/library';
import type { DiagramFile, TitleBlock } from '../../src/model';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import { useHighlight } from '../../src/store/highlight';
import { useCardOverride } from '../../src/store/card-override';
import { useSideWindow } from '../../src/store/side-window';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { placeContactIndex } from '../../src/lib/contact-index';
import { sheetFrame } from '../../src/model/sheet';
import { Drawing, large } from '../lib/supply-drawings';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture', 'scrollIntoView'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}

const TB = { project: 'P', client: 'C', designer: 'D', checker: 'E' } as TitleBlock;
/** One board that is all right: three circuits with size and length. */
function good(): DiagramFile {
  const g = new Drawing();
  const s = g.sheet('Board');
  g.put({ id: 'G', kind: 'grid-source', name: 'Grid', params: { Un: 0.4 } }, s, 200, 60)
    .put({ id: 'Q0', kind: 'breaker', name: 'Q0', params: { In: 63, poles: 3 } }, s, 200, 160)
    .wire('G.t_bottom', 'Q0.t1').wire('Q0.t2', 'B')
    .bus('B', s, 300, 250, 500)
    .feeders('B', s, 200, 250, [
      { id: 'F1', In: 16, kw: 6, cable: { size: '5G2.5 mm²', length: 20 } },
      { id: 'F2', In: 16, kw: 7, cable: { size: '5G2.5 mm²', length: 12 } },
      { id: 'F3', In: 16, kw: 5, cable: { size: '5G2.5 mm²', length: 15 } },
    ]);
  Object.assign(g.d.sheets![0], { number: 'E-01', date: '2026-01-01', scale: 0.8 });
  g.d.meta = { titleBlock: TB };
  return g.d;
}
type Edit = (d: DiagramFile) => void;
const P = (id: string, params: Record<string, number | undefined>): Edit => (d) => {
  const e = d.elements.find((x) => x.id === id)!;
  e.params = Object.fromEntries(Object.entries({ ...e.params, ...params }).filter(([, v]) => v !== undefined)) as Record<string, number>;
};
const noLength = (...ids: string[]): Edit => (d) => {
  for (const w of d.wires!) if (ids.some((id) => w.id === `${id}.t2>L-${id}.t_top`)) delete w.params!.length;
};
const make = (...edits: Edit[]) => {
  const d = good();
  edits.forEach((f) => f(d));
  return d;
};
const look = (d: DiagramFile, more: { sheetId?: string } = {}) => lookThrough(d, compile(d), { t, libT: libText, locale: 'en', ...more });
const lines = (d: DiagramFile) => look(d).items.map((i) => `${i.part}${i.quiet ? '?' : ''} ${i.title}`);

const S = () => useEditorStore.getState();
let host: HTMLDivElement;
let root: Root;
const card = () => host.querySelector<HTMLElement>('.ole-handin');
const all = (q: string) => [...host.querySelectorAll<HTMLElement>(q)];
const button = (name: string | RegExp) => all('button').find((b) => (typeof name === 'string' ? b.textContent === name : name.test(b.textContent ?? '')));
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const wait = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const pdf = vi.fn();
const dxf = vi.fn();
const open = (document?: string) => act(async () => openBeforeExport({ document, exports: [{ format: 'PDF', run: pdf }, { format: 'DXF', run: dxf }] }));
async function mount(d: DiagramFile, readOnly = false) {
  if (!readOnly) act(() => S().setDiagram(d));
  await act(async () => root.render(createElement(OneLineEditor, readOnly ? { readOnly, diagram: d } : {})));
  await wait();
}
async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
  await act(async () => input.blur());
}

beforeEach(() => {
  useLocale.setState({ locale: 'en' });
  localStorage.clear();
  pdf.mockClear();
  dxf.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => {
    closeBeforeExport();
    useSideWindow.getState().close();
    root.unmount();
  });
  host.remove();
});

describe('what it finds', () => {
  it('nothing on a drawing that is all right', () => expect(lines(make())).toEqual([]));
  it('a circuit whose load is too much, with the change that puts it right', () => {
    const [item, ...others] = look(make(P('L-F2', { P: 0.014 }))).items;
    expect(others).toEqual([]);
    expect(item).toMatchObject({ part: 'fix', ones: [{ ids: ['F2'] }] });
    expect(item.title).toMatch(/^F2 load F2: /);
    const after = item.find!().fix!.apply(make(P('L-F2', { P: 0.014 })));
    expect(lines(after)).toEqual([]);
  });
  it('the main switch, once', () => {
    const items = look(make(P('Q0', { In: 16 }))).items;
    expect(items.filter((i) => i.id === 'main:Q0')).toHaveLength(1);
  });
  it('missing values by kind, in one line each', () => {
    expect(lines(make(noLength('F1', 'F2'), P('L-F3', { P: undefined })))).toEqual([expect.stringMatching(/^fill .*1/), expect.stringMatching(/^fill .*2/)]);
  });
  it('what the drawing gives nowhere is listed, and is no reason to open the card', () => {
    const items = look(make(noLength('F1', 'F2', 'F3'))).items;
    expect(items.map((i) => [i.id, i.quiet])).toEqual([['missing:length', true]]);
  });
  it('title block fields that are shown and empty; hidden ones are not asked for', () => {
    // They never open the card by themselves.
    expect(look(make((d) => { d.meta!.titleBlock = { ...TB, designer: '', client: '' }; })).items.map((i) => [i.id, i.quiet, i.ones.length])).toEqual([['title', true, 2]]);
    expect(lines(make((d) => { d.meta!.titleBlock = { ...TB, designer: '', hidden: ['designer'] }; }))).toEqual([]);
  });
  it('what is beside the paper, over its border, and labels on top of each other', () => {
    const away = look(make((d) => { d.layout!['L-F3'] = { at: [200, 3000] }; })).items;
    expect(away.find((i) => i.id === 'offsheet')?.ones.map((o) => o.ids[0])).toContain('L-F3');
    // Half over the left border of the frame.
    const over = look(make((d) => { d.layout!.Q0 = { at: [4, 160] }; })).items;
    expect(over.find((i) => i.id === 'outside:s1')?.ones.map((o) => o.ids[0])).toContain('Q0');
    const labels = look(make((d) => { d.layout!['L-F3'] = { ...d.layout!['L-F2'], at: [d.layout!['L-F2']!.at![0] + 4, d.layout!['L-F2']!.at![1] + 3] }; })).items;
    expect(labels.find((i) => i.id === 'labels')?.ones[0].ids.sort()).toEqual(['L-F2', 'L-F3']);
  });
  it('text too small to read', () => {
    const items = look(make((d) => { d.sheets![0].scale = 3; })).items;
    expect(items.some((i) => i.id === 'print:small')).toBe(true);
  });
  it('never says that anything is right or passes', () => {
    for (const locale of ['en', 'de', 'zh'] as const) {
      useLocale.setState({ locale });
      expect([t('handin.only'), t('handin.none')].join()).not.toMatch(/compliant|pass|合格|通过|konform/i);
    }
  });
  it('is quick on 600 symbols', () => {
    const d = large(600);
    const m = compile(d);
    const from = performance.now();
    lookThrough(d, m, { t, libT: libText, locale: 'en' });
    const ms = performance.now() - from;
    console.log(`lookThrough, ${d.elements.length} symbols: ${Math.round(ms)} ms`);
    expect(ms).toBeLessThan(2000);
  });
  it('many of a sort are one line, and each keeps its change', () => {
    const d = make(P('L-F1', { P: 0.014 }), P('L-F2', { P: 0.014 }), P('L-F3', { P: 0.014 }), P('Q0', { In: 125 }));
    const [item, ...others] = look(d).items;
    expect(others).toEqual([]);
    expect(item.title).toMatch(/: 3$/);
    expect(item.find).toBeUndefined();
    expect(item.ones.map((o) => o.ids[0])).toEqual(['F1', 'F2', 'F3']);
    expect(item.ones[1].detail).toMatch(/A/);
    const { fix } = item.ones[1].find!();
    expect(look(fix!.apply(d)).items.flatMap((i) => i.ones.map((o) => o.ids[0]))).toEqual(['F1', 'F3']);
  });
  it('says why there is no change to offer', () => {
    const [item] = look(make(P('L-F2', { P: 3 }), P('Q0', { In: 6000 }))).items.filter((i) => i.id === 'circuit:F2');
    if (item) expect(item.find!()).toEqual({ why: t('handin.whyCircuit') });
    const small = look(make((d) => { d.sheets![0].scale = 20; d.sheets![0].paper = 'a0'; })).items.find((i) => i.id === 'print:small')!;
    const found = small.find!();
    expect(found.fix ?? found.why).toBeTruthy();
  });
  it('a piece at a time finds the same, and stops when the drawing changes', async () => {
    const d = large(200);
    act(() => S().setDiagram(d));
    const steps = lookSteps(S().diagram, S().internal, { t, libT: libText, locale: 'en' });
    let pieces = 1;
    let last = steps.next();
    for (; !last.done; last = steps.next()) pieces++;
    expect(pieces).toBeGreaterThan(20);
    expect((last.value as ReturnType<typeof look>).items.map((i) => i.id)).toEqual(look(d).items.map((i) => i.id));
    expect(await prepareBeforeExport()).toBe(true);
    act(() => S().dispatch((x) => ({ ...x, meta: { ...x.meta, title: 'other' } })));
    const running = prepareBeforeExport();
    act(() => S().dispatch((x) => ({ ...x, meta: { ...x.meta, title: 'again' } })));
    expect(await running).toBe(false);
  });
  it('text that is too small is said once for all sheets', () => {
    const d = large(200);
    d.sheets!.forEach((s) => (s.scale = 3));
    const items = look(d).items.filter((i) => i.id.startsWith('print'));
    expect(items).toHaveLength(1);
    expect(items[0].ones.length).toBe(d.sheets!.length);
  });
  it('the keys of one sheet are those of the whole drawing', () => {
    const d = large(200);
    d.meta = { titleBlock: {} };
    const keys = (x: ReturnType<typeof look>) => x.items.flatMap((i) => i.ones.map((o) => o.key));
    const all = new Set(keys(look(d)));
    for (const s of d.sheets!) expect(keys(look(d, { sheetId: s.id })).filter((k) => !all.has(k))).toEqual([]);
  });
  it('numbers are written in the language of the editor', () => {
    useLocale.setState({ locale: 'de' });
    const d = make(P('L-F2', { P: 0.014 }));
    expect(lookThrough(d, compile(d), { t, libT: libText, locale: 'de' }).items[0].detail).toMatch(/\d,\d A/);
  });
  it('on a circuit diagram: two devices of one name, and an index that runs over the frame', () => {
    const d: DiagramFile = {
      version: '1',
      meta: { diagramType: 'circuit' },
      elements: [{ id: 'a', kind: 'motor-3ph', name: '-M1', params: { P: 1 } }, { id: 'b', kind: 'motor-3ph', name: '-M1', params: { P: 22 } }],
      layout: { a: { at: [0, 0] }, b: { at: [200, 0] } },
    };
    expect(lines(d)).toContainEqual('fix Two devices are called -M1, with different ratings');
    const r = reversingStarter();
    r.meta = { ...r.meta, contactIndex: true };
    // A frame as high as the drawing.
    const sheet = r.sheets![1];
    sheet.scale = 0.6;
    const { frame } = sheetFrame(sheet);
    sheet.at = [sheet.at[0], placeContactIndex(compile(r), 7).boxes[0].minY - (frame.y - sheet.at[1]) - frame.h];
    const [item] = look(r).items.filter((i) => i.id === 'index:s2');
    const after = item.find!().fix!.apply(r);
    expect(look(after).items.filter((i) => i.id.startsWith('index:'))).toEqual([]);
  });
});

it('a drop over a part of the length: nothing of it, or at least so much', () => {
  /** F1 through a contactor, with no length behind it. */
  const open = (length: number) => make((d) => {
    const w = d.wires!.find((x) => x.id === 'F1.t2>L-F1.t_top')!;
    const [f, l] = [d.layout!.F1.at, w.ends[1]];
    d.elements.push({ id: 'KM', kind: 'contactor', name: 'KM1' });
    d.layout!.KM = { at: [f[0], f[1] + 50] };
    d.wires!.push({ id: 'behind', ends: ['KM.t2', l], params: { size: '5G2.5 mm²' } });
    Object.assign(w, { ends: [w.ends[0], 'KM.t1'], params: { ...w.params, length } });
  });
  expect(lines(open(20)).filter((x) => x.startsWith('fix'))).toEqual([]);
  const item = look(open(300)).items.find((i) => i.id === 'circuit:F1')!;
  expect(item.detail).toMatch(/voltage drop at least [\d.]+%, limit 5%/);
  const found = item.find!();
  expect('fix' in found && found.fix!.result).toMatch(/; One piece has no length, so the voltage drop is not calculated$/);
});

describe('when it opens', () => {
  it('not for a clean drawing, not for quiet lines, not in the read-only view', async () => {
    await mount(make());
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
    act(() => S().setDiagram(make(noLength('F1', 'F2', 'F3'))));
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
    act(() => useEditorStore.setState({ readOnly: true }));
    act(() => S().setDiagram(make(noLength('F1'))));
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
    act(() => useEditorStore.setState({ readOnly: false }));
    expect(hasNewBeforeExport({ document: 'p' })).toBe(true);
  });
  it('once for the same list, again for something new', async () => {
    await mount(make(noLength('F1')));
    await open('p');
    await act(async () => closeBeforeExport());
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
    // Another day, the same project; another project.
    act(() => S().setDiagram(make(noLength('F1'))));
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
    expect(hasNewBeforeExport({ document: 'q' })).toBe(true);
    act(() => S().dispatch((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'L-F2' ? { ...e, params: { P: 0.014, cosphi: 1 } } : e)) })));
    expect(hasNewBeforeExport({ document: 'p' })).toBe(true);
  });
  it('without a name for the document: once while it is open', async () => {
    await mount(make(noLength('F1')));
    await open();
    await act(async () => closeBeforeExport());
    expect(hasNewBeforeExport()).toBe(false);
    act(() => S().dispatch((d) => ({ ...d, meta: { ...d.meta, title: 'x' } })));
    expect(hasNewBeforeExport()).toBe(false);
    act(() => S().setDiagram(make(noLength('F1'))));
    expect(hasNewBeforeExport()).toBe(true);
  });
});

describe('with another drawing', () => {
  it('the card and the window beside it close; not for an edit, not for undo', async () => {
    await mount(make(noLength('F1')));
    await open('p');
    await act(async () => openMaterialList());
    act(() => S().dispatch((d) => ({ ...d, meta: { ...d.meta, title: 'x' } })));
    act(() => S().undo());
    expect([card() !== null, useSideWindow.getState().view !== null]).toEqual([true, true]);
    act(() => S().setDiagram(make()));
    expect([useCardOverride.getState().card, useSideWindow.getState().view]).toEqual([null, null]);
  });
  it('any card of a host closes, also when the editor goes', async () => {
    await mount(make());
    const onClose = vi.fn();
    act(() => useCardOverride.getState().open({ id: 'x', title: 'x', body: null, onClose }));
    act(() => S().loadDiagramFromFile(make(), { name: 'other.json' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => useCardOverride.getState().open({ id: 'x', title: 'x', body: null, onClose }));
    await act(async () => root.render(null));
    expect(useCardOverride.getState().card).toBeNull();
  });
  it('the card of a sheet closes when the sheet is taken away', async () => {
    await mount(make(noLength('F1')));
    await act(async () => openBeforeExport({ sheetId: 's1', exports: [{ format: 'PDF', run: pdf }] }));
    act(() => S().dispatch((d) => ({ ...d, sheets: [] })));
    expect(useCardOverride.getState().card).toBeNull();
  });
});

describe('the card', () => {
  it('asks nothing while it is open, and adds to what was shown', async () => {
    await mount(make(noLength('F1')));
    await open('p');
    act(() => S().dispatch((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'L-F2' ? { ...e, params: { P: 0.014, cosphi: 1 } } : e)) })));
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
    await act(async () => closeBeforeExport());
    act(() => S().undo());
    act(() => S().redo());
    expect(hasNewBeforeExport({ document: 'p' })).toBe(false);
  });
  it('exports in one press whatever it says, and goes', async () => {
    await mount(make(noLength('F1'), P('L-F2', { P: 0.014 })));
    await open('p');
    expect(card()!.textContent).toContain('It does not replace a review');
    await click(button('Export PDF anyway'));
    expect(pdf).toHaveBeenCalledTimes(1);
    expect(card()).toBeNull();
    expect(useHighlight.getState().highlight).toBeNull();
  });
  it('makes a fix in one undo step, after showing it', async () => {
    await mount(make(P('L-F2', { P: 0.014 })));
    await open('p');
    const before = S().diagram;
    await wait();
    await click(card()!.querySelector('.ole-fix button'));
    expect(S().diagram).toBe(before);
    await click(card()!.querySelector('.ole-fix button'));
    expect(S().diagram).not.toBe(before);
    expect(S().past).toHaveLength(1);
    expect(card()!.querySelector('.it')).toBeNull();
    act(() => S().undo());
    expect(S().diagram).toEqual(before);
  });
  it('takes a length where it is missing, in one undo step', async () => {
    await mount(make(noLength('F1')));
    await open('p');
    await click(card()!.querySelector('.hd'));
    expect(useHighlight.getState().highlight?.lit).toEqual(['F1.t2>L-F1.t_top']);
    const input = card()!.querySelector('input')!;
    await type(input, '0');
    expect(S().past).toHaveLength(0);
    await type(card()!.querySelector('input')!, '18,5');
    expect(S().diagram.wires!.find((w) => w.id === 'F1.t2>L-F1.t_top')!.params!.length).toBe(18.5);
    expect(S().past).toHaveLength(1);
    expect(card()!.querySelector('.it')).toBeNull();
  });
  it('fills a cell of the title block', async () => {
    await mount(make((d) => { d.meta!.titleBlock = { ...TB, designer: '' }; }));
    await open('p');
    await click(card()!.querySelector('.hd'));
    await type(card()!.querySelector('input')!, 'New');
    expect(S().diagram.meta!.titleBlock!.designer).toBe('New');
    expect(S().past).toHaveLength(1);
  });
  it('what is dismissed stays dismissed, also in the file, and can be taken back', async () => {
    await mount(make(noLength('F1')));
    await open('p');
    await click(card()!.querySelector('.hd'));
    await click(button(t('health.dismiss')));
    expect(S().past).toHaveLength(1);
    expect(card()!.querySelector('.it')).toBeNull();
    localStorage.clear();
    const kept = JSON.parse(JSON.stringify(S().diagram)) as DiagramFile;
    act(() => S().setDiagram(kept));
    expect(hasNewBeforeExport({ document: 'other' })).toBe(false);
    await open('p');
    await click(button(t('health.restore')));
    expect(card()!.querySelector('.it')).not.toBeNull();
  });
});

describe('beside the checks', () => {
  it('a breaker that was left too small is written out, the rest is folded', async () => {
    await mount(make(P('F1', { In: 6 }), noLength('F2')));
    await open('q');
    for (const part of ['fix', 'fill']) {
      const item = card()!.querySelector(`[data-part="${part}"] .it`)!;
      await click(item.querySelector('.hd'));
      await click([...card()!.querySelectorAll('.it .mute')].find((b) => b.textContent === t('health.dismiss')));
    }
    expect(card()!.querySelector('[data-part="left"]')!.textContent).toBe('Ignored: F1 Breaker too smallRestore');
    expect(card()!.querySelector('details summary')!.textContent).toBe('Ignored: 1');
    await click(card()!.querySelector('[data-part="left"] button'));
    expect(card()!.querySelector('[data-part="left"]')).toBeNull();
    expect(card()!.querySelector('[data-part="fix"] .it')).not.toBeNull();
  });

  it('it takes their place, and so does the export menu', async () => {
    await mount(make(P('F1', { In: 6 })));
    act(() => openChecks());
    expect(usePanels.getState().healthOpen).toBe(true);
    await open('r');
    expect(usePanels.getState().healthOpen).toBe(false);
    act(() => openChecks());
    act(() => closeChecks());
    expect(usePanels.getState().healthOpen).toBe(false);
  });

  it('a wire through a symbol is to be put right there as well', () => {
    // A loose end left on the middle of a fuse: no way round it.
    const d = {
      version: '1',
      elements: [{ id: 'QF1', kind: 'breaker' }, { id: 'X', kind: 'fuse' }],
      junctions: [{ id: 'J', layout: { at: [100, 100] } }],
      layout: { QF1: { at: [0, 0] }, X: { at: [100, 100] } },
      wires: [{ id: 'x', ends: ['QF1.t2', 'J'] }],
      meta: { wireRouting: 'around' },
    } as unknown as DiagramFile;
    const crosses = problemsFor(d, compile(d)).filter((p) => p.sort === 'issue' && p.issue.code === 'wire-crosses');
    expect(crosses).toHaveLength(1);
    expect(look(d).items.filter((i) => i.id.includes('wire-crosses')).map((i) => i.part)).toEqual(['fix']);
  });
});

describe('the material list in its window', () => {
  it('follows the drawing, lights a line, and gives way', async () => {
    await mount(make());
    await act(async () => openMaterialList({ fileName: 'x' }));
    const row = () => all('.ole-mat tr').find((r) => /5G2.5/.test(r.textContent!))!;
    expect(row().textContent).toMatch(/47 m/);
    await click(row().querySelector('button'));
    expect(useHighlight.getState().highlight?.lit).toHaveLength(3);
    act(() => S().dispatch((d) => ({ ...d, wires: d.wires!.map((w) => (w.id.startsWith('F1.t2') ? { ...w, params: { size: '5G2.5 mm²' } } : w)) })));
    await wait();
    expect(row().textContent).toMatch(/27 m.*1/);
    await act(async () => useSideWindow.getState().close());
    await wait();
    expect(useHighlight.getState().highlight).toBeNull();
  });
  it('is there in the read-only view', async () => {
    await mount(make(), true);
    await act(async () => openMaterialList());
    expect(all('.ole-mat tr').length).toBeGreaterThan(3);
  });
});
