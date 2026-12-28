/**
 * The shell around the drawing: toolbar cells and their menus, the strip that
 * says what is in hand, the keys of the view, the table of circuits, and the
 * card of a whole circuit.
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
import { useCircuitDraft } from '../../src/store/circuit-draft';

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
const cells = () => [...host.querySelectorAll<HTMLElement>('.ole-tc')];
const cell = (name: string) => cells().find((c) => c.querySelector('.nm')!.textContent === name)!;
const strip = () => host.querySelector('.ole-params');
const menu = () => host.querySelector('.ole-menu');
const items = () => [...host.querySelectorAll<HTMLElement>('.ole-menu .it')].map((i) => i.querySelector('.tx')!.textContent);
const rows = () => [...host.querySelectorAll<HTMLElement>('.ole-table tbody tr')];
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
  useCircuitDraft.setState({ load: 'socket-outlet', powerKw: 2.5, lengthM: 15, busId: null });
  usePanels.setState({ mainView: 'drawing', settingsOpen: false });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  Element.prototype.getBoundingClientRect = real;
});

describe('main toolbar', () => {
  it('has one cell per kind of tool, its key in the corner', async () => {
    await mount(board());
    expect(cells().map((c) => [c.querySelector('.nm')!.textContent, c.querySelector('kbd')?.textContent ?? ''])).toEqual([
      ['Select', 'V'],
      ['Circuit', ''],
      ['Wire', 'W'],
      ['Busbar', 'B'],
      ['Symbols', '/'],
      ['Notes', 'T'],
      ['Tidy', ''],
    ]);
    expect(cell('Select').classList.contains('on')).toBe(true);
  });

  it('a circuit diagram numbers wires instead of adding circuits and tidying', async () => {
    await mount({ ...board(), meta: { diagramType: 'circuit' } });
    expect(cells().map((c) => c.querySelector('.nm')!.textContent)).toEqual(['Select', 'Wire', 'Rail', 'Symbols', 'Notes', 'Number']);
  });

  it('a caret opens the others of its kind, and the cell keeps the one used last', async () => {
    await mount(board());
    await click(cell('Notes').querySelector('.ar'));
    expect(items()).toEqual(['Text', 'Rectangle', 'Ellipse', 'Line', 'Table', expect.any(String)]);
    await click(host.querySelectorAll('.ole-menu .it')[1]);
    expect(menu()).toBeNull();
    expect(S().activeTool).toBe('rect');
    expect(cell('Rectangle').classList.contains('on')).toBe(true);
    expect(strip()!.textContent).toContain('Esc to finish');
    await press('Escape');
    expect(S().activeTool).toBe('select');
    expect(strip()).toBeNull();
    await click(cell('Notes').querySelector('button'));
    expect(S().activeTool).toBe('rect');
  });

  it('Esc closes a menu and nothing else', async () => {
    await mount(board());
    await press('w');
    await click(cell('Tidy').querySelector('button'));
    expect(items().length).toBeGreaterThan(1);
    await press('Escape');
    expect(menu()).toBeNull();
    expect(S().activeTool).toBe('wire');
  });

  it('shows the symbol in hand, without the key', async () => {
    await mount(board());
    await press('/');
    expect(host.querySelector('.ole-lib')).not.toBeNull();
    await click(host.querySelector('.ole-lib [data-kind="fuse"]'));
    expect(host.querySelector('.ole-lib')).toBeNull();
    const held = cells()[4];
    expect(held.classList.contains('on')).toBe(true);
    expect(held.querySelector('.held svg')).not.toBeNull();
    expect(held.querySelector('kbd')).toBeNull();
    expect(strip()!.querySelector('b')!.textContent).toMatch(/fuse/i);
    // The next press of the key is for another symbol.
    await press('/');
    expect(S().placeKind).toBeNull();
    expect(host.querySelector('.ole-lib')).not.toBeNull();
  });
});

describe('adding a circuit', () => {
  it('shows it first, and puts one after another where the values say', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    expect(host.querySelector('.ole-circuit-preview')).not.toBeNull();
    const past = S().past.length;
    const n = S().diagram.elements.length;
    const [power, length] = strip()!.querySelectorAll('input');
    await act(async () => {
      for (const [el, v] of [[power, '4,5'], [length, '30']] as const) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
    });
    await click(strip()!.querySelector('.ole-b.p'));
    expect(S().diagram.elements).toHaveLength(n + 2);
    expect(S().past).toHaveLength(past + 1);
    expect(S().diagram.elements.at(-1)!.params).toMatchObject({ P: 4.5 });
    expect(S().diagram.wires!.some((w) => w.params?.length === 30)).toBe(true);
    // Still in hand; a press on the drawing adds to the busbar next to it.
    const [x, y] = [view().tx + 2200 * view().scale, view().ty + 210 * view().scale];
    document.elementFromPoint = () => host.querySelector('.ole-canvas-root');
    await tap(host.querySelector('.ole-canvas-root')!, x, y);
    expect(S().diagram.elements).toHaveLength(n + 4);
    expect(S().diagram.wires!.filter((w) => w.ends.includes('B2'))).toHaveLength(4);
    await press('Escape');
    expect(host.querySelector('.ole-circuit-preview')).toBeNull();
  });

  it('without a busbar says so and adds nothing', async () => {
    await mount({ version: '1', elements: [] });
    await click(cell('Circuit').querySelector('button'));
    await click(strip()!.querySelector('.ole-b.p'));
    expect(S().diagram.elements).toHaveLength(0);
    expect(host.querySelector('.ole-params[role=status]')!.textContent).toMatch(/busbar/i);
  });
});

describe('sheets and keys of the view', () => {
  const page = () => host.querySelector('.ole-viewbar .sw button')!.textContent;

  it('PgDn and PgUp turn the sheets, 0 shows everything', async () => {
    await mount(board());
    await press('PageUp');
    await wait();
    const first = view();
    expect(page()).toContain('1');
    await press('PageDown');
    await wait();
    expect(page()).toContain('2');
    expect(view().tx).toBeLessThan(first.tx);
    await press('PageDown');
    await wait();
    expect(page()).toContain('2');
    await press('0');
    // From the first sheet to the end of the second.
    const [a, b] = S().diagram.sheets!.map(sheetRect);
    expect(view().tx + a.x * view().scale).toBeGreaterThanOrEqual(0);
    expect(view().tx + (b.x + b.w) * view().scale).toBeLessThanOrEqual(innerWidth);
  });

  it('one sheet needs no picker', async () => {
    await mount({ ...board(), sheets: board().sheets!.slice(0, 1) });
    expect(host.querySelector('.ole-viewbar .sw')).toBeNull();
  });
});

describe('the table of circuits', () => {
  const open = () => click([...host.querySelectorAll('.ole-viewbar > button')].find((b) => b.textContent === 'Table'));

  it('lists those of the sheet in view, also on a bar named after its conductors', async () => {
    await mount(board());
    await press('PageUp');
    await wait();
    await open();
    expect(host.querySelector('.ole-tbar')).toBeNull();
    expect(rows().map((r) => r.firstElementChild!.textContent)).toEqual(['F1', 'F2']);
    expect([...rows()[0].children].map((c) => c.textContent).slice(0, 7)).toEqual(['F1', 'Load F1', '3', '3 phases', expect.stringContaining('C16'), '5G2.5', '12']);
    await press('PageDown');
    await wait();
    expect(rows().map((r) => r.firstElementChild!.textContent)).toEqual(['K1', 'K2']);
    // Tools have no place to draw on.
    await press('w');
    expect(S().activeTool).toBe('select');
    await press('Escape');
    expect(rows()).toHaveLength(0);
  });

  it('a row goes to its circuit: one band, one card, moved as one', async () => {
    await mount(board());
    await press('PageUp');
    await wait();
    await open();
    await click(rows()[1]);
    expect(rows()).toHaveLength(0);
    expect([...S().selection].sort()).toEqual(['F2', 'L2']);
    expect(host.querySelectorAll('.ole-circuit-band')).toHaveLength(1);
    expect(card()!.querySelector('h2')!.textContent).toBe('F2 Load F2');
    const power = [...card()!.querySelectorAll('label.row')].find((l) => l.textContent!.startsWith('Power'))!;
    expect(power.textContent).toBe('Power kW');
    const input = power.querySelector('input')!;
    expect(input.value).toBe('3');
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '4.5');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => input.blur());
    // Kept in the unit the document has.
    expect(S().diagram.elements.find((e) => e.id === 'L2')!.params!.P).toBeCloseTo(0.0045);
    await click(host.querySelector('.ole-selection-toolbar [aria-label="One place to the left"], .ole-selection-toolbar button:nth-of-type(2)'));
    expect(S().diagram.layout!.F2.at[0]).toBeLessThan(S().diagram.layout!.F1.at[0]);
    // One device of it is just that device.
    await act(async () => S().setSelection(['F2']));
    expect(host.querySelector('.ole-circuit-band')).toBeNull();
  });
});

describe('a drawing that is only looked at', () => {
  it('a press shows what a thing is, and changes nothing', async () => {
    const d = board();
    await mount(d, { readOnly: true, diagram: d });
    expect(host.querySelector('.ole-tbar')).toBeNull();
    const before = S().diagram;
    await tap(host.querySelector('.ole-element-layer [data-element-id="F1"]')!);
    expect(S().selection).toEqual(['F1']);
    expect(card()!.querySelector('h2')!.textContent).toContain('F1');
    expect(card()!.querySelector('fieldset')!.disabled).toBe(true);
    expect(host.querySelector('.ole-selection-toolbar')).toBeNull();
    for (const key of ['Delete', 'r', 'w']) await press(key);
    expect(S().diagram).toBe(before);
    expect(S().past).toHaveLength(0);
    await tap(host.querySelector('.ole-canvas-root')!);
    expect(card()).toBeNull();
  });
});
