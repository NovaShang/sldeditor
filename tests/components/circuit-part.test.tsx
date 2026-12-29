/**
 * One part of a circuit selected: the card of its circuit, then its own; what
 * the keys do to it, and what is done to all of it. And a full busbar.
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

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { usePanels } from '../../src/hooks/use-panels';
import { useLocale } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';
import { sheetRect } from '../../src/model/sheet';
import { OneLineEditor, type OneLineEditorProps } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import { resetDraft, useBoardWatch, useCircuitDraft } from '../../src/store/circuit-draft';
import { startAdding } from '../../src/components/shell/add-circuit';
import { pasteCircuits } from '../../src/components/table/actions';
import { full } from '../lib/full-sheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture', 'scrollIntoView'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}
if (!('hasPointerCapture' in Element.prototype)) Object.assign(Element.prototype, { hasPointerCapture: () => false });

/** Two sheets, a board with two circuits on each. */
function board(): DiagramFile {
  const d: Required<Pick<DiagramFile, 'elements' | 'wires' | 'buses' | 'layout'>> = { elements: [], wires: [], buses: [], layout: {} };
  [0, 2000].forEach((dx, s) => {
    const bus = `B${s + 1}`;
    d.buses.push({ id: bus, name: s ? 'DB-2' : 'L1 L2 L3 N PE', params: { Un: 0.4 }, layout: { at: [200 + dx, 200], span: 300 } });
    d.elements.push({ id: `G${s}`, kind: 'grid-source' });
    d.layout[`G${s}`] = { at: [200 + dx, 100] };
    d.wires.push({ id: `wg${s}`, ends: [`G${s}.t_bottom`, bus] });
    [0, 1].forEach((i) => {
      const [q, l, x] = [`${s ? 'K' : 'F'}${i + 1}`, `${s ? 'M' : 'L'}${i + 1}`, 120 + dx + i * 100];
      d.elements.push(
        { id: q, kind: 'breaker', name: q, params: { In: 16, tripCurve: 'C', poles: 3 } },
        { id: l, kind: 'load', name: `Load ${q}`, params: { P: 0.003 } },
      );
      d.layout[q] = { at: [x, 260] };
      d.layout[l] = { at: [x, 360] };
      d.wires.push({ id: `a${q}`, ends: [bus, `${q}.t1`] }, { id: `b${q}`, ends: [`${q}.t2`, `${l}.t_top`], params: { size: '5G2.5', length: 12 } });
    });
  });
  return {
    version: '1',
    ...d,
    sheets: [
      { id: 's1', paper: 'a3', orientation: 'landscape', at: [-100, 0], scale: 0.66 },
      { id: 's2', paper: 'a3', orientation: 'landscape', at: [1900, 0], scale: 0.66 },
    ],
  } as DiagramFile;
}

const S = () => useEditorStore.getState();
const view = () => getViewportApi()!.getViewport();
const real = Element.prototype.getBoundingClientRect;
let host: HTMLDivElement;
let root: Root;

const wait = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function mount(d: DiagramFile, props: OneLineEditorProps = {}) {
  act(() => S().setDiagram(d));
  await act(async () => root.render(<OneLineEditor {...props} />));
  await wait();
}
const press = (key: string, target: EventTarget = window) =>
  act(async () => void target.dispatchEvent(new KeyboardEvent('keydown', { key, code: key === '0' ? 'Digit0' : '', bubbles: true, cancelable: true })));
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const card = () => host.querySelector('.ole-card');
const tap = (target: Element, x = 0, y = 0) =>
  act(async () => {
    for (const type of ['pointerdown', 'pointerup']) {
      target.dispatchEvent(new PointerEvent(type, { pointerId: 3, bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
    }
  });

beforeEach(() => {
  globalThis.DOMRect ??= class {
    constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
    get left() { return this.x; }
    get top() { return this.y; }
    get right() { return this.x + this.width; }
    get bottom() { return this.y + this.height; }
  } as unknown as typeof DOMRect;
  // jsdom has no layout: only the canvas and the sheets have a size.
  Element.prototype.getBoundingClientRect = function () {
    if (this.classList.contains('ole-canvas-root')) return new DOMRect(0, 0, innerWidth, innerHeight);
    const sheet = S().diagram.sheets?.find((s) => s.id === this.getAttribute('data-sheet-id'));
    if (!sheet || !this.closest('.ole-viewport')) return new DOMRect(0, 0, 0, 0);
    const [r, v] = [sheetRect(sheet), view()];
    return new DOMRect(v.tx + r.x * v.scale, v.ty + r.y * v.scale, r.w * v.scale, r.h * v.scale);
  };
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  useLocale.setState({ locale: 'en' });
  S().setActiveTool('select');
  S().clearSelection();
  resetDraft();
  useBoardWatch.setState({ busId: null, changed: [], fresh: null });
  usePanels.setState({ mainView: 'drawing', healthOpen: false });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Element.prototype.getBoundingClientRect = real;
});

describe('a press on a part of a circuit', () => {
  const symbol = (id: string) => host.querySelector(`[data-element-id="${id}"]`)!;
  const title = () => card()!.querySelector('h2')!.textContent;
  const parts = () => [...host.querySelectorAll<HTMLElement>('.ole-parts button')].map((b) => `${b.textContent}${b.getAttribute('aria-current') ? '*' : ''}`);
  const button = (text: string) => [...host.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === text);
  const notice = () => host.querySelector('.ole-params[role="status"]');
  const press1 = async (id: string) => {
    await tap(symbol(id), 300, 300);
    await wait(5);
  };
  const ids = () => S().diagram.elements.map((e) => e.id);

  it('shows its circuit, with the part itself selected; the second its own card, and back', async () => {
    await mount(board());
    const before = S().diagram;
    await press1('F1');
    expect(S().selection).toEqual(['F1']);
    expect(title()).toBe('F1 Load F1');
    expect(parts()).toEqual(['Circuit breaker F1*', 'Wire', 'Load F1']);
    expect(host.querySelector('.ole-circuit-tint')).not.toBeNull();
    expect(host.querySelector('.ole-circuit-band')).toBeNull();
    expect(host.querySelectorAll('.ole-selection-rect')).toHaveLength(1);
    await press1('F1');
    expect(S().selection).toEqual(['F1']);
    expect(host.querySelector('.ole-circuit-tint')).toBeNull();
    expect(title()).toMatch(/^F1/);
    expect(title()).not.toContain('Load');
    await click(button('Back to this circuit'));
    expect(title()).toBe('F1 Load F1');
    // Another part of it: the circuit again, not that part.
    await press1('F1');
    await press1('L1');
    expect([S().selection, title()]).toEqual([['L1'], 'F1 Load F1']);
    // A name in the card goes there too.
    await click(host.querySelectorAll('.ole-parts button')[1]);
    expect(S().selectedWire).toBe('bF1');
    expect(button('Back to this circuit')).toBeDefined();
    expect(S().diagram).toBe(before);
  });

  it('the busbar, what feeds it, several things and a circuit diagram have the card they had', async () => {
    await mount(board());
    for (const id of ['B1', 'G0']) {
      await act(async () => S().setSelection([id]));
      expect(parts(), id).toEqual([]);
      expect(host.querySelector('.ole-circuit-tint')).toBeNull();
    }
    await act(async () => S().setSelection(['F1', 'F2']));
    expect(title()).toMatch(/2/);
    expect(parts()).toEqual([]);
    await mount({ ...board(), meta: { diagramType: 'circuit' } });
    await act(async () => S().setSelection(['F1']));
    expect(parts()).toEqual([]);
  });

  it('Shift adds to it; a press on one of a whole circuit means that one', async () => {
    await mount(board());
    await press1('F1');
    await act(async () => {
      for (const type of ['pointerdown', 'pointerup']) symbol('F2').dispatchEvent(new PointerEvent(type, { pointerId: 4, bubbles: true, cancelable: true, button: 0, shiftKey: true, clientX: 300, clientY: 300 }));
    });
    expect(S().selection).toEqual(['F1', 'F2']);
    await act(async () => S().setSelection(['F1', 'L1']));
    expect(host.querySelector('.ole-circuit-band')).not.toBeNull();
    await press1('F1');
    expect(S().selection).toEqual(['F1']);
    expect(host.querySelector('.ole-circuit-tint')).not.toBeNull();
  });

  it.each([1, 2])('Delete after %i presses takes that part, and says so with the ways back and on', async (times) => {
    await mount(board());
    const [before, steps] = [S().diagram, S().past.length];
    for (let i = 0; i < times; i++) await press1('F1');
    await press('Delete');
    expect(ids()).not.toContain('F1');
    expect(ids()).toContain('L1');
    expect(notice()!.textContent).toContain('Deleted: Circuit breaker F1');
    await click(button('Undo'));
    expect(S().diagram).toBe(before);
    expect(notice()).toBeNull();
    expect(S().past).toHaveLength(steps);
    for (let i = 0; i < times; i++) await press1('L1');
    await press('Delete');
    await click(button('Delete the whole circuit'));
    expect(ids()).not.toContain('F1');
    expect(ids()).not.toContain('L1');
    expect(S().past).toHaveLength(steps + 1);
    await act(async () => S().undo());
    expect(S().diagram).toBe(before);
  });

  it('what was said goes with the next change', async () => {
    await mount(board());
    await press1('F1');
    await press('Delete');
    await act(async () => S().renameBus('B1', 'X'));
    expect(notice()).toBeNull();
  });

  it('dragging moves that part alone, and undo brings it back', async () => {
    await mount(board());
    const at = (id: string) => S().internal.layout.get(id)!.at;
    const [f, l, before] = [at('F1'), at('L1'), S().diagram];
    const s = view().scale;
    await act(async () => {
      const go = (type: string, x: number, target: EventTarget) => target.dispatchEvent(new PointerEvent(type, { pointerId: 5, bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 300 }));
      go('pointerdown', 300, symbol('F1'));
      go('pointermove', 300 + 15 * s, window);
      go('pointermove', 300 + 30 * s, window);
      go('pointerup', 300 + 30 * s, window);
    });
    await wait(5);
    expect(at('F1')[0]).toBe(f[0] + 30);
    expect(at('L1')).toEqual(l);
    expect(S().selection).toEqual(['F1']);
    expect(title()).toBe('F1 Load F1');
    await act(async () => S().undo());
    expect(S().diagram).toBe(before);
  });

  it('all of it from the foot of the card: copied, deleted, selected', async () => {
    await mount(board());
    const steps = S().past.length;
    await press1('F2');
    await click(button('Select the whole circuit'));
    expect(S().selection).toEqual(['F2', 'L2']);
    await press1('F2');
    await click(button('Delete the whole circuit'));
    expect(ids()).not.toContain('L2');
    expect(S().past).toHaveLength(steps + 1);
    await click(button('Undo'));
    await press1('F2');
    await click(button('Copy the whole circuit'));
    expect(S().past).toHaveLength(steps + 1);
    expect(S().diagram.elements.filter((e) => e.kind === 'breaker')).toHaveLength(5);
  });

  it('only looked at: the same two cards, with nothing that changes it', async () => {
    await act(async () => root.render(<OneLineEditor readOnly diagram={board()} />));
    await wait();
    await act(async () => S().setSelection(['F1']));
    expect(title()).toBe('F1 Load F1');
    expect(button('Delete the whole circuit')).toBeUndefined();
    await press1('F1');
    expect(button('Back to this circuit')).toBeDefined();
    S().setReadOnly(false);
  });
});

describe('no room', () => {
  const button = (text: string | RegExp) => [...host.querySelectorAll<HTMLElement>('button')].find((b) => (typeof text === 'string' ? b.textContent === text : text.test(b.textContent!)));

  it('the plus of a full busbar asks, and one press makes room and adds it, in one step', async () => {
    for (const [name, sheets] of [[/^Next paper size \(A3\)$/, 2], ['Continue on a new sheet', 3]] as const) {
      await mount(full());
      const [before, steps] = [S().diagram, S().past.length];
      await act(async () => startAdding('B1'));
      await wait();
      expect(host.querySelector('.ole-add .ft')!.textContent).toContain('No room left on this sheet.');
      await click(button(name));
      expect(S().past).toHaveLength(steps + 1);
      expect(S().diagram.sheets).toHaveLength(sheets);
      expect(S().diagram.elements.filter((e) => e.kind === 'breaker')).toHaveLength(11);
      expect(host.querySelector('.ole-add')).toBeNull();
      expect(card()!.querySelector('h2')!.textContent).toMatch(/^F10/);
      await act(async () => S().undo());
      expect(S().diagram).toBe(before);
    }
  });

  it('a pasted list: the offer stands in its window, and nothing is left out', async () => {
    await mount(full('a4', 7));
    await act(async () => usePanels.setState({ mainView: 'table' }));
    const [before, steps] = [S().diagram, S().past.length];
    const list = `Load\tPower kW\n${Array.from({ length: 6 }, (_, i) => `Fan ${i}\t1`).join('\n')}`;
    const paste = () => act(async () => pasteCircuits(list, 'B1', 'Excel'));
    await paste();
    await click(host.querySelector('.ole-paste .do .p'));
    expect(S().diagram).toBe(before);
    expect(host.querySelector('.ole-paste .said')!.textContent).toMatch(/only room for \d of|only room for \d, so none of the 6/);
    // What leads on is what stands out; the same again would only say the same.
    const lead = [...host.querySelectorAll('.ole-paste .p')];
    expect(lead.map((b) => b.closest('.ole-room') !== null)).toEqual([true]);
    expect(document.activeElement).toBe(lead[0]);
    const again = () => host.querySelector<HTMLButtonElement>('.ole-paste .do > .ole-b')!;
    expect(again().disabled).toBe(true);
    await click(host.querySelectorAll('.ole-paste tbody input[type=checkbox]')[5]);
    expect(host.querySelector('.ole-paste .said')).toBeNull();
    expect(again().disabled).toBe(false);
    expect(again().className).toContain('p');
    await click(host.querySelectorAll('.ole-paste tbody input[type=checkbox]')[5]);
    await click(again());
    await click(button('Continue on a new sheet'));
    expect(host.querySelector('.ole-paste')).toBeNull();
    expect(S().past).toHaveLength(steps + 1);
    expect(S().diagram.sheets).toHaveLength(3);
    expect(S().diagram.elements.filter((e) => e.name?.startsWith('Fan')).map((e) => e.name)).toHaveLength(6);
    expect(host.querySelector('.now')!.textContent).toContain('What did not fit is on sheet 3.');
    await act(async () => S().undo());
    expect(S().diagram).toBe(before);
    await paste();
    await click(host.querySelector('.ole-paste .do .p'));
    await click(button(/paper/i));
    expect(S().diagram.sheets![0].paper).not.toBe('a4');
    expect(S().past).toHaveLength(steps + 1);
  });

  it('says so when a gap between others was used', async () => {
    const d = full('a4', 9);
    const gone = new Set(['F4', 'L4']);
    d.elements = d.elements.filter((e) => !gone.has(e.id));
    d.wires = d.wires!.filter((w) => !['a4', 'b4'].includes(w.id));
    delete d.layout!.F4;
    delete d.layout!.L4;
    await mount(d);
    await act(async () => startAdding('B1'));
    await wait();
    expect(host.querySelector('.ole-add .ft')!.textContent!.replace(/[\u2068\u2069]/g, '')).toContain('gap left of F5');
    await click(host.querySelector('.ole-add li'));
    expect(host.querySelector('.ole-params[role="status"]')!.textContent!.replace(/[\u2068\u2069]/g, '')).toBe('No room at the end, so it goes into the gap left of F5');
  });

  it('after a paste both are said: the usual residual current and the gap', async () => {
    const d = full('a4', 9);
    d.elements = d.elements.filter((e) => e.id !== 'F4' && e.id !== 'L4');
    d.wires = d.wires!.filter((w) => !['a4', 'b4'].includes(w.id));
    delete d.layout!.F4;
    delete d.layout!.L4;
    await mount(d);
    await act(async () => usePanels.setState({ mainView: 'table' }));
    await act(async () => pasteCircuits('Load\tPower kW\nWallbox\t11', 'B1', 'Excel'));
    await click(host.querySelector('.ole-paste .do .p'));
    const said = host.querySelector('.ole-table .over')!.textContent!.replace(/[\u2068\u2069\u00a0]/g, (c) => (c === '\u00a0' ? ' ' : ''));
    expect(said).toContain('gap left of F5');
    expect(said).toMatch(/30 mA.*type B/);
  });

  it('an AC load on a DC busbar: why there is nothing to choose', async () => {
    await mount({ version: '1', elements: [], buses: [{ id: 'B1', name: 'DC bus', params: { Un: 0.75 }, layout: { at: [200, 200], span: 300 } }] });
    await act(async () => startAdding('B1'));
    await act(async () => useCircuitDraft.setState({ text: 'Oven 3 kW' }));
    expect(host.querySelectorAll('.ole-add li')).toHaveLength(0);
    expect(host.querySelector('.ole-add .ft')!.textContent).toContain('This is a DC busbar');
  });
});
