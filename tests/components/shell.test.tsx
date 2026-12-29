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
import { resetDraft, useBoardWatch, useCircuitDraft } from '../../src/store/circuit-draft';
import { useHighlight } from '../../src/store/highlight';
import { useFixPreview } from '../../src/store/fix-preview';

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
const rows = () => [...host.querySelectorAll<HTMLElement>('.ole-table tr[data-row]:not(.add)')];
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

  it('a circuit diagram has contacts and coils instead of adding circuits', async () => {
    await mount({ ...board(), meta: { diagramType: 'circuit' } });
    expect(cells().map((c) => c.querySelector('.nm')!.textContent)).toEqual(['Select', 'Wire', 'Contact', 'Coil', 'Symbols', 'Notes', 'Tidy']);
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
  const list = () => [...host.querySelectorAll<HTMLElement>('.ole-add li')];
  const field = (label: string) =>
    [...host.querySelectorAll<HTMLElement>('.ole-card label.row')].find((r) => r.firstChild!.textContent!.startsWith(label))!
      .querySelector<HTMLInputElement & HTMLSelectElement>('input, select')!;
  const type = (el: HTMLInputElement, v: string) =>
    act(async () => {
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const choose = (el: HTMLSelectElement, label: string) =>
    act(async () => {
      el.value = [...el.options].find((o) => o.textContent === label)!.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const size = () => String(S().diagram.wires!.at(-1)!.params?.size ?? S().diagram.wires!.at(-2)!.params?.size);
  const device = () => S().diagram.elements.at(-2)!;

  it('reads a typed line, shows what it does not understand, and is one undo', async () => {
    await mount(board());
    const before = S().diagram;
    await click(cell('Circuit').querySelector('button'));
    expect(list().length).toBeGreaterThan(5);
    expect(host.querySelector('[data-fix-preview=ghost]')).not.toBeNull();
    expect(S().diagram).toBe(before);
    const input = host.querySelector<HTMLInputElement>('.ole-add input')!;
    await type(input, 'EV charger 11 kW 25 m xyzzy');
    expect(host.querySelector('.ole-add .ft')!.textContent).toContain('IEC 60364');
    const past = S().past.length;
    await press('Enter', input);
    expect(S().past).toHaveLength(past + 1);
    expect(S().diagram.elements).toHaveLength(before.elements.length + 2);
    expect(device()).toMatchObject({ kind: 'gfci-breaker', name: 'F3', params: { In: 20 } });
    expect(S().diagram.elements.at(-1)).toMatchObject({ kind: 'ev-charger' });
    expect(size()).toContain('5G');
    expect(S().activeTool).toBe('select');
    expect(host.querySelector('.ole-add')).toBeNull();
    // Its power is there to be typed over; undo still means the drawing.
    expect(document.activeElement).toBe(field('Power'));
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })));
    expect(S().diagram).toEqual(before);
  });

  it('the card changes a rating by hand and goes back to Auto', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    await click(list().find((l) => l.textContent!.includes('Oven')));
    expect(field('Breaker').selectedOptions[0].textContent).toBe('Auto 16');
    const auto = size();
    await choose(field('Breaker'), '32');
    expect(device().params!.In).toBe(32);
    expect(size()).not.toBe(auto);
    await type(field('Power'), '10');
    await act(async () => field('Power').blur());
    expect(device().params!.In).toBe(32);
    await choose(field('Breaker'), 'Auto 16');
    expect(device().params!.In).toBe(16);
    expect(size()).toBe(auto);
    await type(field('Length'), '150');
    await act(async () => field('Length').blur());
    expect(size()).not.toBe(auto);
    expect(host.querySelector('.ole-card')!.textContent).toMatch(/limit 5%/);
  });

  it('says that the main switch is not enough, changes it, and is quiet after', async () => {
    const d = board();
    d.elements.push({ id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: 20 } });
    d.layout!.Q1 = { at: [200, 150] };
    d.wires = d.wires!.filter((w) => w.id !== 'wg0').concat({ id: 'x1', ends: ['G0.t_bottom', 'Q1.t1'] }, { id: 'x2', ends: ['Q1.t2', 'B1'] });
    await mount(d);
    const hint = () => host.querySelector('.ole-fix-hint');
    expect(hint()).toBeNull();
    await click(cell('Circuit').querySelector('button'));
    await click(list().find((l) => l.textContent!.includes('EV charger')));
    expect(hint()!.textContent).toMatch(/above 20\sA.*IEC\s60364.*Change to 32 A/);
    const past = S().past.length;
    await click(hint()!.querySelector('button'));
    expect(S().diagram.elements.find((e) => e.id === 'Q1')!.params!.In).toBe(32);
    expect(S().past).toHaveLength(past + 1);
    expect(hint()).toBeNull();
    await type(field('Power'), '22');
    await act(async () => field('Power').blur());
    expect(hint()!.textContent).toMatch(/above 32\sA/);
    await type(field('Power'), '3');
    await act(async () => field('Power').blur());
    expect(hint()).toBeNull();
  });

  /** The board with a main switch of 20 A before it. */
  const fed = (size?: string) => {
    const d = board();
    d.elements.push({ id: 'Q1', kind: 'breaker', name: 'Q1', params: { In: 20 } });
    d.layout!.Q1 = { at: [200, 150] };
    d.wires = d.wires!.filter((w) => w.id !== 'wg0').concat({ id: 'x1', ends: ['G0.t_bottom', 'Q1.t1'], ...(size ? { params: { size } } : {}) }, { id: 'x2', ends: ['Q1.t2', 'B1'] });
    return d;
  };
  const hint = () => host.querySelector('.ole-fix-hint');
  const addOne = async (name: string) => {
    await click(cell('Circuit').querySelector('button'));
    await click(list().find((l) => l.textContent!.includes(name)));
  };

  it('what is said about the cable goes with the change it is about', async () => {
    await mount(fed());
    await addOne('EV charger');
    await click(hint()!.querySelector('button'));
    expect(hint()).toBeNull();
    // Its cable is entered after that.
    await act(async () => S().updateWire('x1', { params: { size: '5G2.5' } }));
    expect(hint()!.textContent).toMatch(/is now 32\sA/);
    await act(async () => S().undo());
    await act(async () => S().undo());
    expect(hint()!.textContent).toMatch(/above 20\sA/);
    await act(async () => S().undo());
    expect(hint()).toBeNull();
    await act(async () => S().redo());
    expect(hint()!.textContent).toMatch(/above 20\sA/);
  });

  it('a cable that is too small: no larger switch on it, here as in the other places', async () => {
    await mount(fed('5G2.5'));
    await addOne('EV charger');
    expect(hint()!.textContent).toMatch(/needs 32\sA, and a thicker cable/);
    expect(hint()!.textContent).not.toContain('Change to');
  });

  it('can be closed, by its button and by Esc, until there is something else to say', async () => {
    await mount(fed());
    await addOne('EV charger');
    await click(hint()!.querySelector('[aria-label="Close"]'));
    expect(hint()).toBeNull();
    await addOne('Oven');
    expect(hint()).not.toBeNull();
    await act(async () => (document.activeElement as HTMLElement).blur());
    await press('Escape');
    expect(hint()).toBeNull();
  });

  it('another document starts without what was said about the last one', async () => {
    await mount(fed());
    await addOne('EV charger');
    expect(hint()).not.toBeNull();
    await act(async () => S().setDiagram({ ...fed(), elements: S().diagram.elements, wires: S().diagram.wires, layout: S().diagram.layout }));
    expect(useBoardWatch.getState()).toMatchObject({ busId: null, changed: [], closed: null });
    expect(hint()).toBeNull();
    await click(cell('Circuit').querySelector('button'));
    await act(async () => S().setDiagram({ version: '1', elements: [] }));
    expect(S().activeTool).toBe('select');
    expect(useCircuitDraft.getState().spot).toBeNull();
  });

  it('never offers a usual power while there is a number it did not understand', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    const input = host.querySelector<HTMLInputElement>('.ole-add input')!;
    await type(input, 'EV charger');
    expect(list()[0].textContent).toMatch(/11\skW/);
    for (const text of ['EV charger 22', 'EV charger,22', '充电桩22', 'EV charger -22 kW']) {
      await type(input, text);
      expect(list()).toHaveLength(1);
      expect(list()[0].textContent).toContain('No power given');
      expect(host.querySelector('.ole-add .ft')!.textContent).toMatch(/Not understood: .*22/);
    }
    await type(input, 'EV charger,22kW,25m');
    expect(list()[0].textContent).toMatch(/22\skW/);
  });

  it('another busbar keeps what was typed', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    const input = host.querySelector<HTMLInputElement>('.ole-add input')!;
    await type(input, 'Oven 9 kW');
    const select = host.querySelector<HTMLSelectElement>('.ole-add .on select')!;
    const other = [...select.options].find((o) => o.value !== select.value)!;
    await choose(select, other.textContent!);
    expect(useCircuitDraft.getState()).toMatchObject({ spot: other.value, text: 'Oven 9 kW' });
  });

  it('the preview is what is made: nothing is worked out twice', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    const shown = useFixPreview.getState().preview!.store.getState();
    await press('Enter', host.querySelector<HTMLInputElement>('.ole-add input')!);
    expect(S().diagram).toBe(shown.diagram);
    expect(S().internal).toBe(shown.internal);
  });

  it('the card has all ten, and refuses what cannot be', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    const input = host.querySelector<HTMLInputElement>('.ole-add input')!;
    await type(input, 'Oven 9 kW 20 m');
    await press('Enter', input);
    const text = () => host.querySelector('.ole-card')!.textContent!;
    for (const word of ['Power kW', 'Phase', 'Demand factor', 'Breaker A', 'RCD', 'Cable mm²', 'Length m', 'Current', 'Cable carries', 'Voltage drop', 'limit 5%']) {
      expect(text().replace(/\s/g, ' ')).toContain(word);
    }
    const past = S().past.length;
    for (const [label, bad] of [['Power', '-3'], ['Length', '-5'], ['Demand', '1.5'], ['Demand', '0'], ['Demand', '-0.5']]) {
      await type(field(label), bad);
      await act(async () => field(label).blur());
    }
    expect(S().past).toHaveLength(past);
    const sizedAs = size();
    await type(field('Demand'), '0,5');
    await act(async () => field('Demand').blur());
    expect(S().diagram.elements.at(-1)!.params!.demand).toBe(0.5);
    expect(size()).toBe(sizedAs);
    expect(device().params!.In).toBe(16);
  });

  it('a circuit too large for one phase gets three with one press', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    const input = host.querySelector<HTMLInputElement>('.ole-add input')!;
    await type(input, 'Heater 3 kW 1ph');
    await press('Enter', input);
    expect(host.querySelector('.ole-ask')).toBeNull();
    await type(field('Power'), '13.3');
    await act(async () => field('Power').blur());
    expect(host.querySelector('.ole-ask')!.textContent).toMatch(/Single-phase, 57\.\d\sA\. Change to three-phase\?/);
    const past = S().past.length;
    await click(host.querySelector('.ole-ask'));
    expect(S().past).toHaveLength(past + 1);
    expect(Number(device().params!.poles)).toBeGreaterThanOrEqual(3);
    expect(device().params!.phase).toBeUndefined();
    expect(host.querySelector('.ole-ask')).toBeNull();
  });

  it('the plus steps back with the rest while something is lit', async () => {
    await mount(board());
    const spot = () => host.querySelector('.ole-spot')!;
    expect(spot().hasAttribute('data-dim')).toBe(false);
    await act(async () => useHighlight.setState({ highlight: { owner: 'x', lit: ['F1'], dim: true } }));
    expect(spot().hasAttribute('data-dim')).toBe(true);
    await act(async () => useHighlight.setState({ highlight: null }));
    expect(spot().hasAttribute('data-dim')).toBe(false);
  });

  it('without a power chooses nothing and says so', async () => {
    await mount(board());
    await click(cell('Circuit').querySelector('button'));
    await click(list().find((l) => l.textContent!.startsWith('Other')));
    expect(device().params?.In).toBeUndefined();
    expect(host.querySelector('.ole-card')!.textContent).toMatch(/No power given/);
  });

  it('without a busbar says so and adds nothing', async () => {
    await mount({ version: '1', elements: [] });
    await click(cell('Circuit').querySelector('button'));
    expect(host.querySelector('.ole-add')!.textContent).toMatch(/busbar/i);
    expect(S().diagram.elements).toHaveLength(0);
  });

  it('a control circuit has none of it', async () => {
    await mount({ ...board(), meta: { diagramType: 'circuit' } } as DiagramFile);
    await wait();
    expect(host.querySelector('.ole-spot, .ole-add')).toBeNull();
    expect(cells().some((c) => c.textContent!.includes('Circuit'))).toBe(false);
  });

  it('every busbar has its plus, a read-only drawing none', async () => {
    await mount(board());
    expect(host.querySelectorAll('.ole-spot')).toHaveLength(2);
    await act(async () => S().setReadOnly(true));
    expect(host.querySelector('.ole-spot')).toBeNull();
    await act(async () => S().setReadOnly(false));
  });
});

describe('sheets and keys of the view', () => {
  const page = () => host.querySelector('.ole-sheets [aria-current]')!.getAttribute('aria-label');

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

  it('one sheet is there as well, and is the one', async () => {
    await mount({ ...board(), sheets: board().sheets!.slice(0, 1) });
    expect(host.querySelectorAll('.ole-sheets .go')).toHaveLength(1);
    expect(page()).toContain('1');
  });
});

describe('the table of circuits', () => {
  const open = () => click([...host.querySelectorAll('.ole-nav > button')].find((b) => b.textContent === 'Circuits'));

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
    // One press on its arrow, as one on the row in a drawing that is only looked at.
    await click(rows()[1].querySelector('.go'));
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
