/**
 * What the content work shares: lit parts of the drawing, the window beside it,
 * the tabs of the card and a card of a block's own, and fixes with a preview.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mem.size;
      },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    } as Storage,
  });
});

import { act, createElement, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { showOnDrawing } from '../../src/canvas/reveal';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { FixBar, FixHint, FixLine } from '../../src/components/FixBar';
import { UnsureField } from '../../src/components/UnsureField';
import { PROPERTIES, registerCardTab, selectInCardTab, useCardTabs } from '../../src/components/shell/card-tabs';
import { usePanels } from '../../src/hooks/use-panels';
import { useLocale } from '../../src/i18n';
import { buildExportSvg } from '../../src/lib/export-image';
import type { Fix } from '../../src/lib/fix';
import type { DiagramFile } from '../../src/model';
import { OneLineEditor, type OneLineEditorProps } from '../../src/OneLineEditor';
import { OneLineViewer } from '../../src/OneLineViewer';
import { useEditorStore } from '../../src/store';
import { useCardOverride } from '../../src/store/card-override';
import { useFixPreview } from '../../src/store/fix-preview';
import { useHighlight } from '../../src/store/highlight';
import { showOwn } from '../../src/store/own-card';
import { useSideWindow } from '../../src/store/side-window';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture', 'scrollIntoView'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}

function board(): DiagramFile {
  const d = { version: '1', elements: [], wires: [], buses: [{ id: 'B', name: 'DB', params: { Un: 0.4 }, layout: { at: [200, 200], span: 300 } }], layout: {} } as unknown as Required<DiagramFile>;
  for (const i of [1, 2]) {
    const [q, l] = [`F${i}`, `L${i}`];
    d.elements.push({ id: q, kind: 'breaker', name: q, params: { In: 16, poles: 3 } }, { id: l, kind: 'load', name: `Load ${i}`, params: { P: 0.003 } });
    d.layout[q] = { at: [i * 100, 260] };
    d.layout[l] = { at: [i * 100, 360] };
    d.wires.push({ id: `a${i}`, ends: ['B', `${q}.t1`] }, { id: `b${i}`, ends: [`${q}.t2`, `${l}.t_top`] });
  }
  return d;
}
const fix = (more: Partial<Fix> = {}): Fix => ({
  id: 'f',
  label: 'Change to 25 A',
  change: 'F1: 16 A → 25 A',
  result: 'Carries 20 A',
  targets: ['F1'],
  apply: (d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'F1' ? { ...e, params: { ...e.params, In: 25 } } : e)) }),
  ...more,
});

const S = () => useEditorStore.getState();
const real = Element.prototype.getBoundingClientRect;
let width = 1366;
let host: HTMLDivElement;
let root: Root;
const $ = (q: string) => host.querySelector<HTMLElement>(q);
const all = (q: string) => [...host.querySelectorAll<HTMLElement>(q)];
const lit = () => Object.fromEntries(all('.ole-drawn [data-lit]').filter((e) => e.dataset.elementId || e.matches('.ole-wire')).map((e) => [e.dataset.elementId ?? e.dataset.wireId, e.dataset.lit]));
const wait = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const button = (name: string) => all('button').find((b) => b.textContent === name || b.getAttribute('aria-label') === name);
const run = (f: () => void) => act(async () => f());
const key = (k: string, target: EventTarget = window, more: KeyboardEventInit = {}) =>
  act(async () => void target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...more })));
async function mount(props: OneLineEditorProps = {}, beside?: ReactNode) {
  act(() => S().setDiagram(board()));
  await act(async () => root.render(createElement('div', null, createElement(OneLineEditor, props), beside)));
  await wait();
}
/** The rating printed beside F1. */
const printed = () => $('[data-element-label="F1"]')!.textContent;

beforeEach(() => {
  width = 1366;
  globalThis.DOMRect ??= class {
    constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
    get left() { return this.x; }
    get top() { return this.y; }
    get right() { return this.x + this.width; }
    get bottom() { return this.y + this.height; }
  } as unknown as typeof DOMRect;
  Element.prototype.getBoundingClientRect = function () {
    return this.matches('.ole-canvas-root, [data-ole-view]') ? new DOMRect(0, 0, width, 800) : new DOMRect(0, 0, 0, 0);
  };
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  localStorage.clear();
  useLocale.setState({ locale: 'en' });
  S().setReadOnly(false);
  S().setActiveTool('select');
  usePanels.setState({ mainView: 'drawing', inspectorOpen: false });
  useCardTabs.setState({ tabs: [], chosen: null });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  useHighlight.setState({ highlight: null });
  useSideWindow.setState({ view: null });
  useCardOverride.setState({ card: null });
  Element.prototype.getBoundingClientRect = real;
});

describe('highlight', () => {
  const path = { owner: 'x', lit: ['B', 'a1', 'F1', 'L1'], bad: ['F1'], dim: true, tags: [{ at: 'F1', name: 'F1', text: '20 / 16 A', tone: 'bad' as const }, { at: 'gone', text: 'no' }], links: [{ from: 'L1', to: 'F2' }, { from: 'L1', to: 'gone' }] };

  it('marks what is lit and what is wrong, and fades the rest', async () => {
    await mount();
    expect(lit()).toEqual({});
    await run(() => useHighlight.getState().show(path));
    expect(lit()).toEqual({ B: 'on', a1: 'on', F1: 'bad', L1: 'on' });
    expect($('[data-element-label="F1"]')!.dataset.lit).toBe('bad');
    expect($('.ole-drawn')!.dataset.dim).toBe('');
    expect(all('.ole-lit-tag').map((e) => [e.textContent, e.dataset.tone])).toEqual([['F120 / 16 A', 'bad']]);
    expect(all('.ole-link')).toHaveLength(1);
    await run(() => useHighlight.getState().clear('another'));
    expect(lit()).not.toEqual({});
    await run(() => useHighlight.getState().clear('x'));
    expect([lit(), all('.ole-lit-tag, .ole-link').length, $('.ole-drawn')!.dataset.dim]).toEqual([{}, 0, undefined]);
  });

  it('keeps its labels beside their things when the view moves, without drawing them again', async () => {
    await mount();
    await run(() => useHighlight.getState().show(path));
    const tag = $('.ole-lit-tag')!;
    const box = tag.parentElement!;
    const view = (v: object) => act(() => getViewportApi()!.setViewport(v));
    view({ tx: 10, ty: 20, scale: 1 });
    const at = tag.style.transform;
    view({ tx: 50, ty: 60 });
    expect(box.style.transform).toBe('translate(50px, 60px)');
    expect(tag.style.transform).toBe(at);
    view({ scale: 3 });
    expect(tag.style.transform).not.toBe(at);
    expect(tag.style.transform).not.toContain('scale');
    expect($('.ole-lit-tag')).toBe(tag);
  });

  it('a label can be a button, and a wire has its label at its text', async () => {
    const onPress = vi.fn();
    await mount();
    await run(() => S().dispatch((d) => ({ ...d, wires: d.wires!.map((w) => (w.id === 'b1' ? { ...w, params: { size: '5G2.5' } } : w)) })));
    await run(() => useHighlight.getState().show({ owner: 'x', lit: [], tags: [{ at: 'b1', name: '2', text: '', tone: 'unsure', label: 'No. 2', onPress }, { at: 'F1', text: 'no button' }] }));
    const [two, plain] = all('.ole-lit-tag');
    expect([two.tagName, two.getAttribute('aria-label'), plain.tagName]).toEqual(['BUTTON', 'No. 2', 'SPAN']);
    // The tools must not get the press: they would take the pointer, and the click with it.
    const under = vi.fn();
    $('.ole-canvas-root')!.addEventListener('pointerdown', under);
    act(() => void two.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(under).not.toHaveBeenCalled();
    await click(two);
    expect(onPress).toHaveBeenCalledOnce();
    expect(S().selection).toEqual([]);
  });

  it('is in the viewer too, and in no export', async () => {
    useHighlight.getState().show(path);
    await act(async () => root.render(createElement(OneLineViewer, { diagram: board() })));
    expect(lit().F1).toBe('bad');
    expect(all('.ole-lit-tag')).toHaveLength(1);
    act(() => S().setDiagram(board()));
    const svg = buildExportSvg(S().internal, {});
    expect(JSON.stringify(svg)).not.toMatch(/data-lit|ole-link|20 \/ 16 A/);
  });
});

describe('the window beside the drawing', () => {
  const open = (more = {}) => run(() => useSideWindow.getState().open({ id: 'list', title: 'Parts', content: 'rows', ...more }));

  it('opens, is resized with the keys, and remembers its size by name', async () => {
    await mount();
    await open();
    const size = () => [$('.ole-side')!.style.width, $('.ole-side')!.style.height];
    expect(size()).toEqual(['700px', '350px']);
    await key('ArrowUp', button('Resize'));
    await key('ArrowRight', button('Resize'));
    expect(size()).toEqual(['680px', '370px']);
    await click(button('Close'));
    expect($('.ole-side')).toBeNull();
    await open({ id: 'other' });
    expect(size()).toEqual(['700px', '350px']);
    await open();
    expect(size()).toEqual(['680px', '370px']);
  });

  it('is resized by its corner, from the other side in Arabic', async () => {
    await mount();
    await open();
    const drag = (type: string, x: number, y: number) =>
      act(async () => void $('.ole-side-grip.corner')!.dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, button: 0, clientX: x, clientY: y })));
    await drag('pointerdown', 500, 400);
    await drag('pointermove', 450, 420);
    await drag('pointerup', 450, 420);
    expect($('.ole-side')!.style.width).toBe('750px');
    expect(JSON.parse(localStorage.getItem('ole-side-window')!)).toEqual({ list: { w: 750, h: 330 } });
    $('.ole-side')!.style.direction = 'rtl';
    await drag('pointerdown', 500, 400);
    await drag('pointermove', 450, 400);
    await drag('pointerup', 450, 400);
    expect($('.ole-side')!.style.width).toBe('700px');
  });

  it('Esc in it closes it and leaves the selection', async () => {
    await mount();
    const onClose = vi.fn();
    await run(() => S().setSelection(['F1']));
    await open({ onClose });
    await key('Escape', $('.ole-side-body')!);
    expect(onClose).toHaveBeenCalledOnce();
    expect($('.ole-side')).toBeNull();
    expect(S().selection).toEqual(['F1']);
  });

  it('is there in a drawing that is only looked at, and gone with the editor', async () => {
    await mount({ readOnly: true });
    await open();
    expect($('.ole-side')!.textContent).toContain('rows');
    await act(async () => root.render(null));
    expect(useSideWindow.getState().view).toBeNull();
  });

  it('fills a phone and has a way back', async () => {
    width = 390;
    await mount();
    await open();
    expect($('.ole-side')!.classList.contains('full')).toBe(true);
    await click(button('Back'));
    expect($('.ole-side')).toBeNull();
  });
});

describe('tabs of the card', () => {
  /** Without those of the supply, which every device has (supply-tabs.test.tsx). */
  const tabs = () => all('[role="tab"]').filter((b) => !['Fed from', 'Feeds'].includes(b.textContent!)).map((b) => (b.getAttribute('aria-selected') === 'true' ? `[${b.textContent}]` : b.textContent));
  const tab = (id: string, label: 'circ.load' | 'tbl.check', when = () => true) =>
    registerCardTab({ id, label, when, Component: ({ at, row }) => createElement('p', { className: 'in' }, `${id} ${at.kind} ${at.ids.join()} ${row}`) });

  it('shows no row of tabs while there are only properties', async () => {
    await mount();
    // The first press on it is about its circuit.
    await run(() => S().setSelectedWire('a1'));
    await run(() => showOwn('a1'));
    expect($('.ole-card')).not.toBeNull();
    expect(all('[role="tab"]')).toEqual([]);
  });

  it('stands on the properties, keeps the tab from circuit to circuit, and goes back for another kind', async () => {
    tab('from', 'circ.load');
    await mount();
    await run(() => S().setSelection(['F1', 'L1']));
    expect(tabs()).toEqual(['[Properties]', 'Load']);
    await click(all('[role="tab"]')[1]);
    expect($('.in')!.textContent).toBe('from circuit F1,L1 false');
    await run(() => S().setSelection(['F2', 'L2']));
    expect($('.in')!.textContent).toBe('from circuit F2,L2 false');
    await run(() => S().setSelection(['B']));
    expect(tabs()).toEqual(['[Properties]', 'Load']);
    await run(() => S().setSelection(['F1', 'L1']));
    expect(tabs()).toEqual(['[Properties]', 'Load']);
    await click(all('[role="tab"]')[1]);
    await run(() => S().clearSelection());
    await run(() => S().setSelection(['F1', 'L1']));
    expect(tabs()[0]).toBe('[Properties]');
  });

  it('a press inside a tab can go to a thing of another kind and stay', async () => {
    tab('from', 'circ.load');
    await mount();
    await run(() => S().setSelection(['F1', 'L1']));
    await click(all('[role="tab"]')[1]);
    await run(() => selectInCardTab(() => S().setSelection(['B'])));
    expect($('.in')!.textContent).toBe('from bus B false');
    await run(() => S().setSelection(['F2']));
    expect($('.in')).toBeNull();
    // Already selected: only the tab.
    await run(() => selectInCardTab(() => S().setSelection(['F2']), 'from'));
    expect($('.in')).not.toBeNull();
    expect(useCardTabs.getState().chosen).toEqual({ tab: 'from', kind: 'device' });
  });

  it('leaves out a tab that does not apply, and one that was taken away', async () => {
    const off = tab('from', 'circ.load');
    tab('to', 'tbl.check', () => false);
    await mount();
    await run(() => S().setSelection(['F1']));
    expect(tabs()).toEqual(['[Properties]', 'Load']);
    await click(all('[role="tab"]')[1]);
    await run(off);
    expect(tabs()).toEqual(['[Properties]']);
    expect($('.ole-card')).not.toBeNull();
    expect(PROPERTIES).toBe('properties');
  });

  it('can be pressed in a drawing that is only looked at', async () => {
    tab('from', 'circ.load');
    await mount({ readOnly: true });
    await run(() => S().setSelection(['F1']));
    await click(all('[role="tab"]')[1]);
    expect($('.in')!.closest('fieldset')).toBeNull();
  });

  it('on a phone they are a row in the card under the drawing', async () => {
    width = 390;
    tab('from', 'circ.load');
    await mount();
    await run(() => S().setSelection(['F1', 'L1']));
    expect(tabs()).toEqual(['[Properties]', 'Load']);
    await click(all('[role="tab"]')[1]);
    expect($('.ole-card.phone .fs .in')!.textContent).toBe('from circuit F1,L1 true');
  });
});

describe("a card of a block's own", () => {
  const open = (more = {}) => run(() => useCardOverride.getState().open({ id: 'c', title: 'Before exporting', body: 'three things', ...more }));

  it('stands without a selection, also over the table, until it is closed', async () => {
    await mount();
    const onClose = vi.fn();
    await open({ onClose });
    expect($('.ole-card')!.textContent).toContain('three things');
    await run(() => S().setSelection(['F1']));
    expect($('.ole-card h2')!.textContent).toBe('Before exporting');
    await run(() => usePanels.getState().setMainView('table'));
    expect($('.ole-card h2')!.textContent).toBe('Before exporting');
    await click(button('Close'));
    expect(onClose).toHaveBeenCalledOnce();
    expect($('.ole-card')).toBeNull();
    expect(S().selection).toEqual(['F1']);
  });

  it('makes way for a selection when it is told to', async () => {
    await mount();
    await open({ yields: true });
    await run(() => S().setSelection(['F1']));
    expect($('.ole-card h2')!.textContent).toContain('F1');
    await run(() => S().clearSelection());
    expect($('.ole-card h2')!.textContent).toBe('Before exporting');
  });

  it('is a sheet on a phone', async () => {
    width = 390;
    await mount();
    await open();
    expect($('.ole-bottom-sheet')!.textContent).toContain('three things');
  });
});

describe('fixes', () => {
  it('shows the result on the drawing first; the document knows nothing of it', async () => {
    await mount({}, createElement(FixBar, { fix: fix(), problem: 'F1 is too small' }));
    expect($('.ole-fix')!.textContent).toContain('Carries 20 A');
    const before = S().diagram;
    const saved = JSON.stringify(localStorage.getItem('ole-draft'));
    await click(button('Change to 25 A'));
    expect(printed()).toContain('25');
    expect(lit()).toEqual({ F1: 'on' });
    expect($('.ole-canvas-root')!.hasAttribute('data-fix-preview')).toBe(true);
    expect([S().diagram, S().past.length]).toEqual([before, 0]);
    expect(JSON.stringify(localStorage.getItem('ole-draft'))).toBe(saved);
    await click($('.ole-fix .ole-b:not(.p)'));
    expect(printed()).toContain('16');
    expect([lit(), S().diagram, S().past.length]).toEqual([{}, before, 0]);
  });

  it('confirming is one undo step', async () => {
    const onDone = vi.fn();
    await mount({}, createElement(FixBar, { fix: fix(), onDone }));
    await click(button('Change to 25 A'));
    await click(button('Confirm'));
    expect(useFixPreview.getState().preview).toBeNull();
    expect([printed()!.includes('25'), S().past.length, onDone.mock.calls.length]).toEqual([true, 1, 1]);
    await run(() => S().undo());
    expect(printed()).toContain('16');
  });

  it.each([
    ['the drawing changes', () => S().dispatch((d) => ({ ...d, meta: { ...d.meta, title: 'x' } }))],
    ['something is picked', () => S().setSelection(['L2'])],
    ['another drawing opens', () => S().setDiagram(board())],
  ])('the preview goes away when %s', async (_name, change) => {
    await mount({}, createElement(FixBar, { fix: fix() }));
    await click(button('Change to 25 A'));
    await run(change);
    expect(useFixPreview.getState().preview).toBeNull();
    expect(printed()).toContain('16');
    expect(button('Change to 25 A')).toBeDefined();
  });

  it('and with Esc, with undo, and with what offered it', async () => {
    await mount({}, createElement(FixBar, { fix: fix() }));
    await run(() => S().dispatch((d) => ({ ...d, meta: { ...d.meta, title: 'x' } })));
    for (const more of [{}, { ctrlKey: true }]) {
      await click(button('Change to 25 A'));
      await key(more.ctrlKey ? 'z' : 'Escape', window, more);
      expect(useFixPreview.getState().preview).toBeNull();
      expect(S().past).toHaveLength(1);
    }
    await click(button('Change to 25 A'));
    await act(async () => root.render(createElement('div', null, createElement(OneLineEditor))));
    expect(useFixPreview.getState().preview).toBeNull();
  });

  it('a device that is only in the preview cannot stay selected', async () => {
    const add = fix({ targets: ['N'], apply: (d) => ({ ...d, elements: [...d.elements, { id: 'N', kind: 'breaker' }], layout: { ...d.layout, N: { at: [400, 260] } } }) });
    await mount({}, createElement(FixBar, { fix: add }));
    await click(button('Change to 25 A'));
    expect($('[data-element-id="N"]')).not.toBeNull();
    await run(() => S().setSelection(['N']));
    expect($('[data-element-id="N"]')).toBeNull();
    expect(S().selection).toEqual([]);
  });

  it('lights its targets on top of a path that is lit, and drops their old labels', async () => {
    await mount({}, createElement(FixBar, { fix: fix() }));
    await run(() => useHighlight.getState().show({ owner: 'x', lit: ['B'], bad: ['F1'], dim: true, tags: [{ at: 'F1', text: 'old' }, { at: 'B', text: 'bar' }] }));
    await click(button('Change to 25 A'));
    expect(lit()).toEqual({ B: 'on', F1: 'on' });
    expect(all('.ole-lit-tag').map((e) => e.textContent)).toEqual(['bar']);
    await click($('.ole-fix .ole-b:not(.p)'));
    expect(lit().F1).toBe('bad');
  });

  it('the short form changes it at once, in one undo step', async () => {
    await mount({}, createElement(FixLine, { text: 'Main switch too small', fix: fix() }));
    await click(button('Change to 25 A'));
    expect([printed()!.includes('25'), S().past.length]).toEqual([true, 1]);
  });

  it('stands beside its element, and says what is wrong even without a fix', async () => {
    await mount({}, createElement(FixHint, { at: 'F1', text: 'Too small', fix: null }));
    expect($('.ole-fix-hint')!.textContent).toBe('Too small');
    expect($('.ole-fix-hint button')).toBeNull();
    await run(() => S().dispatch((d) => ({ ...d, elements: d.elements.filter((e) => e.id !== 'F1'), wires: [] })));
    expect($('.ole-fix-hint')).toBeNull();
  });

  it('offers nothing to press in a drawing that is only looked at', async () => {
    await mount({ readOnly: true }, [createElement(FixBar, { key: 1, fix: fix() }), createElement(FixLine, { key: 2, text: 'Too small', fix: fix() })]);
    expect(button('Change to 25 A')).toBeUndefined();
  });
});

describe('a place of a picture that could not be read', () => {
  const spot = () => S().diagram.meta?.unsure?.[0];
  async function field(on: string, prop: string) {
    const card = createElement(UnsureField, { spot: { n: 1, on, prop, why: 'smudged' }, label: 'Reads' });
    await mount({}, card);
    act(() => S().setDiagram({ ...board(), meta: { unsure: [{ n: 1, on, prop, why: 'smudged' }] } }));
    await wait();
    return all('input').at(-1) as HTMLInputElement;
  }
  const type = async (input: HTMLInputElement, text: string) => {
    await act(async () => input.focus());
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it.each([['F1', 'params.In'], ['F1', 'name']])('Enter in the field of %s %s as it is confirms it', async (on, prop) => {
    const input = await field(on, prop);
    await act(async () => input.focus());
    await key('Enter', input);
    expect(spot()?.done).toBe(true);
    await run(() => S().undo());
    expect(spot()?.done).toBeUndefined();
  });

  it('an emptied field, or one nobody can read, confirms nothing', async () => {
    const input = await field('F1', 'params.In');
    await type(input, 'abc');
    await key('Enter', input);
    expect(spot()?.done).toBeUndefined();
    await type(input, '');
    await key('Enter', input);
    expect([spot()?.done, S().diagram.elements[0].params?.In]).toEqual([undefined, undefined]);
    await type(input, '20');
    await key('Enter', input);
    expect([spot()?.done, S().diagram.elements[0].params?.In]).toEqual([true, 20]);
  });

  it('is shown in the table while that is open, or on the drawing when it is in no circuit', async () => {
    await mount();
    await run(() => usePanels.getState().setMainView('table'));
    await run(() => showOnDrawing(['b2']));
    expect(all('tr[data-on]').map((r) => r.textContent)).toEqual([expect.stringContaining('F2')]);
    await run(() => showOnDrawing(['F1']));
    expect(all('tr[data-on]').map((r) => r.textContent)).toEqual([expect.stringContaining('F1')]);
    await run(() => showOnDrawing(['B']));
    await wait();
    expect(usePanels.getState().mainView).toBe('drawing');
  });
});
