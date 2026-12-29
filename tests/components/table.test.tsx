/**
 * The table of circuits as something to work in: cells written over from the
 * keyboard, several circuits at once, lists pasted from a spreadsheet. Each is
 * one undo step of the drawing.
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
import { usePanels } from '../../src/hooks/use-panels';
import { useLocale, type Locale } from '../../src/i18n';
import type { DiagramFile, Element as Device, Wire } from '../../src/model';
import { OneLineEditor, type OneLineEditorProps } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import { useCardOverride } from '../../src/store/card-override';
import { useBoardWatch } from '../../src/store/circuit-draft';
import { resetTableView } from '../../src/store/table-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
for (const m of ['setPointerCapture', 'releasePointerCapture', 'scrollIntoView'] as const) {
  if (!(m in Element.prototype)) Object.assign(Element.prototype, { [m]: () => {} });
}

interface Options {
  buses?: number;
  rcd?: boolean;
  paper?: 'a4';
  auto?: boolean;
  main?: number;
  ansi?: boolean;
}
/** Grid, main switch, busbar, three circuits: 1 kW on L1, 3 kW on L2, 2 kW on L3. */
function board({ buses = 1, rcd = false, paper, auto = true, main = 40, ansi }: Options = {}): DiagramFile {
  const d = { version: '1', meta: ansi ? { symbolStandard: 'ansi' } : {}, elements: [] as Device[], wires: [] as Wire[], buses: [] as object[], layout: {} as Record<string, object> };
  for (let b = 0; b < buses; b++) {
    const [bus, y, tag] = [`B${b + 1}`, b * 700, b ? 'K' : 'F'];
    d.elements.push({ id: `G${b}`, kind: 'grid-source' }, { id: `Q${b}`, kind: 'breaker', name: `Q${b}`, params: { In: main, poles: 4 } });
    d.layout[`G${b}`] = { at: [150, 40 + y] };
    d.layout[`Q${b}`] = { at: [150, 120 + y] };
    d.wires.push({ id: `g${b}`, ends: [`G${b}.t_bottom`, `Q${b}.t1`] }, { id: `q${b}`, ends: [`Q${b}.t2`, bus] });
    d.buses.push({ id: bus, name: `DB-${b + 1}`, params: { Un: ansi ? 0.208 : 0.4 }, layout: { at: [400, 200 + y], span: 560 } });
    ([[1, 'L1'], [3, 'L2'], [2, 'L3']] as const).forEach(([kw, phase], i) => {
      const [q, l, x] = [`${tag}${i + 1}`, `${tag}L${i + 1}`, 220 + i * 80];
      d.elements.push(
        { id: q, kind: rcd ? 'gfci-breaker' : 'breaker', name: q, params: { In: 16, tripCurve: 'C', poles: 1, phase, ...(rcd ? { IDn: 30, rcdType: 'A' } : {}) }, ...(auto ? { autoParams: ['In', 'tripCurve'] } : {}) } as Device,
        { id: l, kind: 'load', name: `Load ${i + 1}`, params: { P: kw / 1000 } },
      );
      d.layout[q] = { at: [x, 260 + y] };
      d.layout[l] = { at: [x, 380 + y] };
      d.wires.push({ id: `a${q}`, ends: [bus, `${q}.t1`] }, { id: `b${q}`, ends: [`${q}.t2`, `${l}.t_top`], params: { size: '3G2.5', length: 20 }, ...(auto ? { autoParams: ['size'] } : {}) });
    });
  }
  return { ...d, ...(paper ? { sheets: [{ id: 's', paper, orientation: 'landscape', at: [0, 0], scale: 0.66 }] } : {}) } as unknown as DiagramFile;
}

const S = () => useEditorStore.getState();
let host: HTMLDivElement;
let root: Root;
const run = (fn: () => unknown) => act(async () => void (await fn()));
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const one = (sel: string) => host.querySelector<HTMLElement>(sel);
const cell = (row: string, col: string) => one(`tr[data-row="${row}"] td[data-col="${col}"]`)!;
const shown = (row: string, col: string) => cell(row, col).querySelector('bdi')!.textContent;
const field = () => document.activeElement as HTMLInputElement;
const at = () => {
  const td = one('td[data-at]');
  return td ? `${td.closest('tr')!.dataset.row} ${td.dataset.col}` : null;
};
const said = () => one('.said')?.textContent ?? null;
const param = (id: string, name: string) => S().diagram.elements.find((e) => e.id === id)?.params?.[name];
const wire = (id: string) => S().diagram.wires!.find((w) => w.id === id)!;
const names = () => all('tr[data-row]:not(.add)').map((r) => r.dataset.row);

const press = (key: string, more: KeyboardEventInit = {}) => run(() => field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })));
const type = (text: string, el: HTMLInputElement = field()) =>
  run(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const mouse = (el: HTMLElement, kind: string, more: MouseEventInit = {}) => run(() => el.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, buttons: 1, ...more })));
const click = async (row: string, col: string, more: MouseEventInit = {}) => {
  await mouse(cell(row, col), 'mousedown', more);
  await run(() => window.dispatchEvent(new MouseEvent('mouseup')));
};
/** jsdom has no clipboard of its own. */
function clipboard(kind: 'paste' | 'copy' | 'cut', data: Record<string, string> = {}) {
  const e = new Event(kind, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: (k: string) => data[k] ?? '', setData: (k: string, v: string) => void (data[k] = v) } });
  return { e, data };
}
const paste = (text: string, target: EventTarget = document.activeElement ?? document.body, html = '') =>
  run(() => target.dispatchEvent(clipboard('paste', { 'text/plain': text, 'text/html': html }).e));
/** A list from elsewhere, taken as the dialog has it: Enter on its button. */
const take = async (text: string, target?: EventTarget, html?: string) => {
  await paste(text, target, html);
  const go = one<HTMLButtonElement>('.ole-paste .do .p')!;
  expect(document.activeElement).toBe(go);
  await run(() => go.click());
};
const copy = async () => {
  const { e, data } = clipboard('copy');
  await run(() => field().dispatchEvent(e));
  return data['text/plain'];
};
async function mount(d: DiagramFile, props: OneLineEditorProps = {}, locale: Locale = 'en') {
  act(() => S().setDiagram(d));
  useLocale.setState({ locale });
  await run(() => root.render(<OneLineEditor {...props} />));
  await run(() => usePanels.getState().setMainView('table'));
}
/** Runs it and says how many undo steps it was; then takes it back and puts it
 *  there again. */
async function steps(fn: () => unknown): Promise<number> {
  const before = S().past.length;
  const was = JSON.stringify(S().diagram);
  await fn();
  const n = S().past.length - before;
  if (n === 1) {
    const is = JSON.stringify(S().diagram);
    await run(() => S().undo());
    expect(JSON.stringify(S().diagram)).toBe(was);
    await run(() => S().redo());
    expect(JSON.stringify(S().diagram)).toBe(is);
  }
  return n;
}

beforeEach(() => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  S().setReadOnly(false);
  useCardOverride.setState({ card: null });
  useBoardWatch.setState({ busId: null, changed: [], fresh: null });
  resetTableView();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await run(() => root.unmount());
  host.remove();
  usePanels.setState({ mainView: 'drawing' });
});

describe('cells', () => {
  it('a figure typed over: the drawing, the breaker and the cable follow, one undo step', async () => {
    await mount(board());
    await click('F1', 'power');
    expect(at()).toBe('F1 power');
    expect(
      await steps(async () => {
        await type('7');
        await press('Enter');
      }),
    ).toBe(1);
    expect(at()).toBe('F2 power');
    expect(param('FL1', 'P')).toBeCloseTo(0.007);
    expect(shown('F1', 'breaker')).toBe('C40');
    expect(shown('F1', 'cable')).not.toBe('3G2.5');
    expect(shown('F1', 'current')).toBe('33.8');
  });

  it.each([['2,2', 'de', 2.2], ['２.２', 'zh', 2.2], ['٢٫٢', 'ar', 2.2], ['2.2kW', 'en', 2.2], ['2200 W', 'en', 2.2], ['3 hp', 'en', 2.237]] as const)('reads %s', async (text, locale, kw) => {
    await mount(board(), {}, locale);
    await click('F1', 'power');
    await type(text);
    await press('Enter');
    expect(param('FL1', 'P')).toBeCloseTo(kw / 1000, 7);
  });

  it('what cannot be read stays in its cell with the reason, and changes nothing', async () => {
    await mount(board());
    const before = S().diagram;
    await click('F1', 'power');
    await type('lots');
    await press('Enter');
    expect([at(), field().value, field().getAttribute('aria-invalid')]).toEqual(['F1 power', 'lots', 'true']);
    expect(one('.ole-cell-says')!.textContent).toContain('lots');
    await type('1,250');
    await press('Enter');
    expect(one('.ole-cell-says')!.textContent).toContain('1250 or 1.25');
    await press('Escape');
    expect(shown('F1', 'power')).toBe('1');
    expect(S().diagram).toBe(before);
    // Left with the mouse elsewhere: said over the table.
    await type('lots');
    await run(() => field().blur());
    expect(said()).toContain('lots');
    expect(S().diagram).toBe(before);
  });

  it('breaker and cable: typed is by hand, "Auto" or nothing brings it back', async () => {
    await mount(board());
    await click('F2', 'breaker');
    await type('B25');
    await press('Tab');
    expect(S().diagram.elements.find((e) => e.id === 'F2')).toMatchObject({ params: { In: 25, tripCurve: 'B' } });
    expect(S().diagram.elements.find((e) => e.id === 'F2')!.autoParams).toBeUndefined();
    expect(at()).toBe('F2 cable');
    await type('6');
    await press('Enter');
    expect(wire('bF2').params!.size).toBe('3G6 mm²');
    // Its load changes: neither does.
    await click('F2', 'power');
    await type('1');
    await press('Enter');
    expect([shown('F2', 'breaker'), shown('F2', 'cable')]).toEqual(['B25', '3G6']);
    await click('F2', 'breaker');
    await type('auto');
    await press('Enter');
    expect(S().diagram.elements.find((e) => e.id === 'F2')!.autoParams).toEqual(expect.arrayContaining(['In', 'tripCurve']));
    expect(shown('F2', 'breaker')).not.toBe('B25');
    await click('F2', 'cable');
    await press('Delete');
    expect(wire('bF2').autoParams).toEqual(['size']);
    expect(shown('F2', 'cable')).toBe('3G2.5');
  });

  it('name, load, phase, residual current, length', async () => {
    await mount(board({ rcd: true }));
    const put = async (row: string, col: string, text: string) => {
      await click(row, col);
      await type(text);
      await press('Enter');
    };
    await put('F1', 'name', 'WL1');
    await put('F1', 'load', 'Lighting');
    await put('F1', 'phase', '3P');
    await put('F1', 'rcd', '100 mA F');
    await put('F1', 'length', '60 m');
    expect(S().diagram.elements.find((e) => e.id === 'F1')).toMatchObject({ name: 'WL1', params: { poles: 3, IDn: 100, rcdType: 'F' } });
    expect(param('F1', 'phase')).toBeUndefined();
    expect(S().diagram.elements.find((e) => e.id === 'FL1')!.name).toBe('Lighting');
    expect(wire('bF1').params!.length).toBe(60);
    expect([shown('F1', 'phase'), shown('F1', 'rcd')]).toEqual(['3 phases', '100 mA F']);
    await put('F1', 'phase', 'L2');
    expect([param('F1', 'phase'), shown('F1', 'phase')]).toEqual(['L2', 'L2']);
    expect(param('F1', 'poles')).toBe(1);
  });

  it('figures that are worked out are not written over, and say what they lack', async () => {
    const d = board();
    delete d.wires!.find((w) => w.id === 'bF1')!.params!.length;
    delete d.elements.find((e) => e.id === 'FL2')!.params;
    await mount(d);
    await run(() => one('.cols')!.click());
    expect([shown('F3', 'ampacity'), shown('F3', 'limit')]).toEqual(['23', '5']);
    expect(Number(shown('F3', 'drop'))).toBeGreaterThan(0);
    expect([shown('F1', 'drop'), cell('F1', 'drop').title]).toEqual(['', 'No length given']);
    expect([shown('F2', 'power'), shown('F2', 'current'), cell('F2', 'current').title]).toEqual(['', '', 'No power given']);
    expect(cell('F3', 'current').title).toContain('IEC 60364');
    const before = S().diagram;
    await click('F3', 'current');
    await type('5');
    expect(said()).toContain('Current');
    await press('Enter');
    expect(S().diagram).toBe(before);
  });

  it('an American motor keeps its horsepower', async () => {
    const d = board({ ansi: true });
    Object.assign(d.elements.find((e) => e.id === 'FL1')!, { kind: 'async-motor' });
    d.wires!.find((w) => w.id === 'bF1')!.ends[1] = 'FL1.t2';
    await mount(d);
    await click('F1', 'power');
    await type('5 hp');
    await press('Enter');
    expect([param('FL1', 'hp'), param('FL1', 'P')]).toEqual([5, undefined]);
    expect(shown('F1', 'power')).toBe('3.73');
  });
});

describe('keys', () => {
  it('arrows, Tab, Enter and back, F2, Esc', async () => {
    await mount(board());
    await click('F1', 'load');
    await press('ArrowRight');
    expect(at()).toBe('F1 power');
    await press('ArrowDown');
    await press('ArrowLeft');
    expect(at()).toBe('F2 load');
    // Tab along, Enter back under where it began.
    await press('Tab');
    await press('Tab');
    expect(at()).toBe('F2 phase');
    await press('Enter');
    expect(at()).toBe('F3 load');
    await press('Enter', { shiftKey: true });
    expect(at()).toBe('F2 load');
    await press('Tab', { shiftKey: true });
    await press('Tab', { shiftKey: true });
    expect(at()).toBe('F1 check');
    await press('Home');
    expect(at()).toBe('F1 name');
    await press('ArrowRight');
    await press('F2');
    expect(field().value).toBe('Load 1');
    await type('Pump');
    await press('Escape');
    expect([shown('F1', 'load'), at()]).toEqual(['Load 1', 'F1 load']);
    // Opened and left as it was: nothing happened.
    const before = S().diagram;
    await press('F2');
    await press('Enter');
    expect(S().diagram).toBe(before);
    // Below the last one is the line that adds one.
    await press('ArrowDown');
    await press('ArrowDown');
    expect(field().closest('tr')!.classList.contains('add')).toBe(true);
    await press('ArrowUp');
    expect(at()).toBe('F3 load');
  });

  it('an arrow ends what was typed, and moves the caret in a cell that was opened', async () => {
    await mount(board());
    await click('F1', 'length');
    await type('33');
    await press('ArrowDown');
    expect([wire('bF1').params!.length, at()]).toEqual([33, 'F2 length']);
    await press('F2');
    await press('ArrowLeft');
    expect(at()).toBe('F2 length');
    expect(field().classList.contains('on')).toBe(true);
  });

  it('left and right the other way round in a right-to-left table', async () => {
    host.dir = 'rtl';
    host.style.direction = 'rtl';
    await mount(board(), {}, 'ar');
    const box = one('.grid-box')!;
    box.style.direction = 'rtl';
    await click('F1', 'load');
    await press('ArrowLeft');
    expect(at()).toBe('F1 power');
  });

  it('Ctrl+Z undoes, and the shortcuts of the drawing stay out of it', async () => {
    await mount(board());
    await run(() => S().setSelection(['F1', 'FL1']));
    await click('F1', 'power');
    await type('2');
    await press('Enter');
    await press('z', { ctrlKey: true });
    expect(shown('F1', 'power')).toBe('1');
    const n = S().diagram.elements.length;
    await run(() => S().copySelection());
    for (const key of ['v', 'd', 'x']) await run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true })));
    await run(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })));
    expect(S().diagram.elements).toHaveLength(n);
  });
});

describe('several at once', () => {
  const card = () => one('.ole-card');
  const row = (label: string) => [...card()!.querySelectorAll('label.row')].find((l) => l.textContent!.startsWith(label))!;

  it('marks with Ctrl and Shift, by dragging and with Shift and the arrows', async () => {
    await mount(board());
    const marked = () => all('tr[aria-selected]').map((r) => r.dataset.row);
    await click('F1', 'name');
    expect([marked(), card()!.querySelector('h2')!.textContent]).toEqual([['F1'], 'F1 Load 1']);
    await click('F3', 'name', { ctrlKey: true });
    expect([marked(), card()!.querySelector('h2')!.textContent]).toEqual([['F1', 'F3'], '2 circuits']);
    await click('F1', 'name');
    await click('F3', 'name', { shiftKey: true });
    expect(marked()).toEqual(['F1', 'F2', 'F3']);
    await mouse(cell('F1', 'name'), 'mousedown');
    await mouse(cell('F2', 'name'), 'mouseover');
    await run(() => window.dispatchEvent(new MouseEvent('mouseup')));
    expect(marked()).toEqual(['F1', 'F2']);
    await click('F2', 'power');
    expect(at()).toBe('F2 power');
    await press('Escape');
    expect([marked(), card()]).toEqual([[], null]);
    // Cells of several circuits: the card is about these.
    await press('ArrowDown', { shiftKey: true });
    expect(all('td[data-in]')).toHaveLength(2);
    expect(card()!.querySelector('h2')!.textContent).toBe('2 circuits');
  });

  it('one entry in the card is for all of them, in one undo step', async () => {
    await mount(board({ rcd: true }));
    await click('F1', 'name');
    await click('F3', 'name', { shiftKey: true });
    const power = row('Power').querySelector('input')!;
    expect([power.value, power.placeholder]).toEqual(['', 'Mixed']);
    expect(row('RCD').querySelector('select')!.selectedOptions[0].textContent).toContain('30 mA A');
    expect(row('Phase').querySelector('select')!.selectedOptions[0].textContent).toBe('Mixed');
    expect(row('Breaker').querySelector('select')!.selectedOptions[0].textContent).toBe('Auto');
    expect(row('Length').querySelector('input')!.value).toBe('20');
    expect(card()!.textContent).toContain('6 kW');
    expect(
      await steps(async () => {
        await run(() => power.focus());
        await type('1,5', power);
        await run(() => power.blur());
      }),
    ).toBe(1);
    expect(['FL1', 'FL2', 'FL3'].map((id) => param(id, 'P'))).toEqual([0.0015, 0.0015, 0.0015]);
    expect(card()!.textContent).toContain('4.5 kW');
    const pick = (label: string, text: string) =>
      run(() => {
        const s = row(label).querySelector('select')!;
        s.value = [...s.options].find((o) => o.textContent!.replace(/[\u2066\u2069]/g, '') === text)!.value;
        s.dispatchEvent(new Event('change', { bubbles: true }));
      });
    expect(await steps(() => pick('Breaker', '25'))).toBe(1);
    expect(['F1', 'F2', 'F3'].map((id) => param(id, 'In'))).toEqual([25, 25, 25]);
    expect(await steps(() => pick('Breaker', 'Auto'))).toBe(1);
    expect(param('F1', 'In')).not.toBe(25);
    await pick('RCD', '30 mA F');
    expect(['F1', 'F2', 'F3'].map((id) => param(id, 'rcdType'))).toEqual(['F', 'F', 'F']);
    await pick('Phase', '3 phases');
    expect(['F1', 'F2', 'F3'].map((id) => param(id, 'poles'))).toEqual([3, 3, 3]);
  });

  it('Tab stays within marked circuits; Delete takes them off the drawing, one undo step', async () => {
    await mount(board());
    await click('F1', 'name');
    await click('F3', 'name', { ctrlKey: true });
    await press('Tab', { shiftKey: true });
    expect(at()).toBe('F1 check');
    await press('Tab');
    expect(at()).toBe('F3 name');
    expect(await steps(() => press('Delete'))).toBe(1);
    expect(names()).toEqual(['F2']);
    expect(S().diagram.elements.map((e) => e.id)).toEqual(['G0', 'Q0', 'F2', 'FL2']);
    await run(() => S().undo());
    await click('F1', 'name');
    await press('Backspace');
    expect(one('.now')!.textContent).toContain('1 circuit removed.');
    await run(() => [...one('.now')!.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!.click());
    expect(names()).toEqual(['F1', 'F2', 'F3']);
  });

  it('copies marked circuits as text this table reads again', async () => {
    await mount(board({ rcd: true }));
    await click('F1', 'name');
    await click('F2', 'name', { shiftKey: true });
    const text = await copy();
    expect(text.split('\n')).toHaveLength(3);
    expect(text.split('\n')[1].split('\t').slice(0, 6)).toEqual(['F1', 'Load 1', '1', 'L1', 'C16', '30 mA A']);
    await paste(text, one('tr.add input')!);
    expect(names()).toHaveLength(5);
    const [a] = names().slice(3) as string[];
    expect(['load', 'power', 'phase', 'breaker', 'rcd', 'cable', 'length'].map((c) => shown(a, c))).toEqual(['Load 1', '1', 'L1', 'C16', '30 mA A', '3G2.5', '20']);
    expect(all('.now')[0].textContent).toContain('F1');
  });

  it.each(['zh', 'es', 'pt', 'fr', 'de', 'ja', 'ru', 'fa', 'ar', 'he'] as const)('and does so in %s', async (locale) => {
    await mount(board({ rcd: true }), {}, locale);
    await click('F1', 'name');
    const text = await copy();
    await paste(text, one('tr.add input')!);
    expect(one('.ole-paste')).toBeNull();
    const a = names()[3]!;
    for (const c of ['load', 'power', 'phase', 'breaker', 'rcd', 'cable', 'length']) expect(shown(a, c), c).toBe(shown('F1', c));
  });
});

describe('pasting', () => {
  const LIST = '负荷\t功率 kW\t长度 m\n和面机\t2.2\t14\n醒发箱\t1.8\t16\n洗碗机\t6.0\t\n排油烟机\t1.1\t19\n';
  const EXCEL = '<html xmlns:x="urn:schemas-microsoft-com:office:excel">';

  it('a list from Excel: circuits with breaker and cable, green, one undo step', async () => {
    await mount(board({ main: 20 }), {}, 'zh');
    expect(await steps(() => take(LIST, document.body, EXCEL))).toBe(1);
    // Undone and made again it is no longer what was just pasted.
    await run(() => S().undo());
    await take(LIST, document.body, EXCEL);
    expect(all('tr[data-new]')).toHaveLength(4);
    expect(names()).toHaveLength(7);
    expect(one('.now')!.textContent).toContain('从 Excel 贴进来 4 行，断路器和电缆已经选好。');
    const fresh = names().slice(3) as string[];
    expect(fresh.map((r) => shown(r, 'name'))).toEqual(['F4', 'F5', 'F6', 'F7']);
    expect(fresh.map((r) => shown(r, 'power'))).toEqual(['2.2', '1.8', '6', '1.1']);
    for (const r of fresh) expect(shown(r, 'breaker') && shown(r, 'cable')).toBeTruthy();
    // The main switch at the other end, changed with one press.
    expect(one('.ole-fix-line')!.textContent).toContain('总开关 20 A 不够了');
    await run(() => one('.ole-fix-line button')!.click());
    expect(Number(param('Q0', 'In'))).toBeGreaterThan(20);
    expect(all('tr[data-new]')).toHaveLength(0);
    await run(() => S().undo());
    await run(() => S().undo());
    expect(names()).toHaveLength(3);
  });

  it('the button in the line takes it back', async () => {
    await mount(board());
    await take('Load\tPower kW\nFan\t2\nOven\t3');
    expect(names()).toHaveLength(5);
    await run(() => [...one('.now')!.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!.click());
    expect(names()).toHaveLength(3);
  });

  it('asks about columns it does not know; what is left out is said', async () => {
    await mount(board());
    const before = S().diagram;
    await paste('Load\tPower kW\tCode\tRemark\nFan\t2\t30\troof\nOven\tmuch\t20\t\nTotal\t4\t\t');
    expect(S().diagram).toBe(before);
    const ask = one('.ole-paste')!;
    expect(ask.querySelectorAll('th[data-lost]')).toHaveLength(1);
    expect(ask.querySelectorAll('td[data-lost]')).toHaveLength(1);
    expect([...ask.querySelectorAll('tbody tr')].map((r) => r.hasAttribute('data-off'))).toEqual([false, false, true]);
    const select = ask.querySelectorAll('th select')[2] as HTMLSelectElement;
    await run(() => {
      select.value = 'length';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(await steps(() => run(() => one('.ole-paste .do .p')!.click()))).toBe(1);
    expect(one('.ole-paste')).toBeNull();
    const fresh = names().slice(3) as string[];
    expect(fresh.map((r) => [shown(r, 'load'), shown(r, 'power'), shown(r, 'length')])).toEqual([['Fan', '2', '30'], ['Oven', '', '20']]);
  });

  it('several of one thing: asked, then so many circuits or one', async () => {
    await mount(board());
    await paste('Load\tQty\tPower kW\nFan\t2\t1.5');
    const each = [...one('.ole-paste')!.querySelectorAll<HTMLSelectElement>('.do select')][0];
    expect(one('.ole-paste .do .p')!.textContent).toBe('Paste 2 rows');
    await run(() => {
      each.value = 'one';
      each.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await run(() => one('.ole-paste .do .p')!.click());
    expect(shown(names()[3]!, 'power')).toBe('3');
  });

  it('over marked cells: these change, in one undo step', async () => {
    await mount(board());
    await click('F1', 'power');
    await press('ArrowDown', { shiftKey: true });
    await press('ArrowDown', { shiftKey: true });
    expect(await steps(() => paste('4\n5,5\n0.5 kW'))).toBe(1);
    expect(['F1', 'F2', 'F3'].map((r) => shown(r, 'power'))).toEqual(['4', '5.5', '0.5']);
    expect(names()).toHaveLength(3);
    // A column of figures into the cell one is in goes down from there.
    await click('F2', 'length');
    await paste('7\n8');
    expect(['F1', 'F2', 'F3'].map((r) => shown(r, 'length'))).toEqual(['20', '7', '8']);
    const before = S().diagram;
    await paste('1\n2\n3');
    expect(S().diagram).toBe(before);
    expect(said()).toContain('more than');
  });

  it('no room on the sheet: none of them, and it says how many there is room for', async () => {
    await mount(board({ paper: 'a4' }));
    const before = S().diagram;
    await take(`Load\tPower kW\n${Array.from({ length: 30 }, (_, i) => `Fan ${i}\t1`).join('\n')}`);
    expect(S().diagram).toBe(before);
    expect(said()).toMatch(/only room for \d+, so none of the 30 rows/);
  });

  it('no busbar: says so', async () => {
    await mount({ version: '1', elements: [{ id: 'L', kind: 'load' }], layout: { L: { at: [0, 0] } } } as DiagramFile);
    await paste('Load\tPower kW\nFan\t2');
    expect(one('.ole-table')!.textContent).toContain('busbar');
    expect(S().past).toHaveLength(0);
  });

  it('several busbars: each has its own line, and with none meant it is asked', async () => {
    await mount(board({ buses: 2 }));
    expect(all('tr.bus').map((r) => r.textContent)).toEqual(['Busbar DB-1', 'Busbar DB-2']);
    const lines = all('tr.add input') as HTMLInputElement[];
    expect(lines.map((l) => l.placeholder)).toEqual(['Add a row to DB-1, or just paste', 'Add a row to DB-2, or just paste']);
    await take('Load\tPower kW\nFan\t2\nOven\t3', lines[1]);
    expect(names()).toHaveLength(8);
    expect(names().slice(6).every((r) => S().diagram.wires!.some((w) => w.ends.includes('B2') && w.ends.some((e) => e.startsWith(`${r}.`))))).toBe(true);
    await run(() => (document.activeElement as HTMLElement).blur());
    await run(() => resetTableView());
    await paste('Load\tPower kW\nFan\t2\nOven\t3', document.body);
    expect(document.activeElement).toBe(one('.ole-paste .do select'));
    expect((one('.ole-paste .do .p') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a tag from the list is kept, one that is taken goes on counting', async () => {
    await mount(board());
    await take('Circuit\tLoad\tPower kW\nF2\tFan\t2\nWL9\tOven\t3');
    expect(names().slice(3).map((r) => shown(r!, 'name'))).toEqual(['F4', 'WL9']);
    expect(one('.now')!.textContent).toContain('F2');
  });
});

describe('pasting over marked circuits', () => {
  const mark = async (from: string, to: string) => {
    await click(from, 'name');
    await click(to, 'name', { shiftKey: true });
  };
  const HEAD = 'Circuit\tLoad\tPower kW\tLength m';

  it("the table's own header: by its columns, the header itself nowhere", async () => {
    await mount(board());
    await mark('F1', 'F2');
    // Columns in another order and not all of them.
    expect(await steps(() => paste('Circuit\tLength m\tPower kW\tLoad\nF1\t31\t4\tPump\nF2\t32\t5\tFan'))).toBe(1);
    expect(['F1', 'F2', 'F3'].map((r) => ['name', 'load', 'power', 'length'].map((c) => shown(r, c)))).toEqual([['F1', 'Pump', '4', '31'], ['F2', 'Fan', '5', '32'], ['F3', 'Load 3', '2', '20']]);
    // Not as many as are marked: new circuits.
    await mark('F1', 'F2');
    await take(`${HEAD}\nX1\tOven\t2\t9\nX2\tHob\t3\t9\nX3\tKiln\t3\t9`);
    expect([names().length, shown('F1', 'load')]).toEqual([6, 'Pump']);
  });

  it('another list of the same number of rows comes in as circuits', async () => {
    await mount(board());
    await mark('F1', 'F2');
    await take('Load\tPower kW\tBreaker\nPump\t4\t16\nFan\t2\t10');
    expect(names()).toHaveLength(5);
    expect([shown('F1', 'load'), shown('F1', 'power')]).toEqual(['Load 1', '1']);
    await run(() => S().undo());
    // Words alone could be anything.
    await mark('F1', 'F2');
    await paste('Kitchen\tSouth\nHall\tNorth');
    expect([shown('F1', 'name'), shown('F2', 'load')]).toEqual(['F1', 'Load 2']);
    expect(one('.ole-paste')).not.toBeNull();
  });

  it('lines without a header, where every cell is what its column has', async () => {
    await mount(board());
    await mark('F1', 'F2');
    expect(await steps(() => paste('F1\tPump\t4\nF2\tFan\t5'))).toBe(1);
    expect([names().length, shown('F1', 'load'), shown('F2', 'power')]).toEqual([3, 'Pump', '5']);
  });

  it('a copied range goes in from the cell one is in; a header over a column stays out', async () => {
    await mount(board());
    await click('F1', 'load');
    await press('ArrowRight', { shiftKey: true });
    await press('ArrowDown', { shiftKey: true });
    const { e, data } = clipboard('copy');
    await run(() => field().dispatchEvent(e));
    expect(data['text/plain']).toBe('Load 1\t1\nLoad 2\t3');
    await click('F2', 'load');
    expect(await steps(() => paste(data['text/plain'], field(), data['text/html']))).toBe(1);
    expect(names().map((r) => [shown(r!, 'load'), shown(r!, 'power')])).toEqual([['Load 1', '1'], ['Load 1', '1'], ['Load 2', '3']]);
    await click('F1', 'power');
    await paste('Power (W)\n1500\n2500');
    expect(names().map((r) => shown(r!, 'power'))).toEqual(['1.5', '2.5', '3']);
    // Of another column: not written here.
    await click('F1', 'power');
    await paste('Length (m)\n15\n25');
    expect(names().slice(0, 3).map((r) => shown(r!, 'power'))).toEqual(['1.5', '2.5', '3']);
  });

  it('what was automatic comes back as automatic', async () => {
    await mount(board());
    await click('F2', 'breaker');
    await type('B25');
    await press('Enter');
    await mark('F1', 'F2');
    const { e, data } = clipboard('copy');
    await run(() => field().dispatchEvent(e));
    await paste(data['text/plain'], one('tr.add input')!, data['text/html']);
    expect(one('.ole-paste')).toBeNull();
    const [a, b] = names().slice(3) as [string, string];
    const auto = (id: string) => S().diagram.elements.find((x) => x.id === id)!.autoParams;
    expect(auto(a)).toContain('In');
    expect([auto(b), shown(b, 'breaker')]).toEqual([undefined, 'B25']);
  });
});

describe('nothing without a word', () => {
  const go = () => run(() => one('.ole-paste .do .p')!.click());
  const lines = () => all('.now [data-said]').map((p) => p.textContent!.replace(/[\u2068\u2069]/g, ''));

  it('a cell nobody read stays open and is listed; the rest is worked out', async () => {
    await mount(board());
    await paste('Load\tPower kW\tBreaker\nFan\t2\t9-14A\nOven\t3\t');
    await go();
    const [fan, oven] = names().slice(3) as [string, string];
    expect([shown(fan, 'breaker'), shown(oven, 'breaker')]).toEqual(['', 'C16']);
    expect(shown(fan, 'check')).toBe('No breaker given, so not checked');
    expect(lines()).toEqual(['Not understood, left open: Fan Breaker 9-14A.']);
  });

  it('it is put right in the question itself', async () => {
    await mount(board());
    await paste('Load\tPower kW\tBreaker\nFan\t2\t9-14A');
    const input = one('.ole-paste td input.ole-fi') as HTMLInputElement;
    await run(() => input.focus());
    await type('C16', input);
    expect(one('.ole-paste td[data-lost]')).toBeNull();
    expect(one('.ole-paste td input.ole-fi')).toBe(input);
    await go();
    expect([shown(names()[3]!, 'breaker'), lines()]).toEqual(['C16', []]);
  });

  it('bare watts are asked, and shown as what they come to', async () => {
    await mount(board(), {}, 'zh');
    await paste('名称\t功率\n照明\t600\n插座\t2000\n水泵\t7.5');
    expect(names()).toHaveLength(3);
    const ask = one('.ole-paste')!;
    expect(ask.textContent).toContain('kW 还是 W');
    const select = ask.querySelectorAll<HTMLSelectElement>('th select')[1];
    await run(() => {
      select.value = 'powerMixed';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect([...ask.querySelectorAll('td:last-child small')].map((x) => x.textContent)).toEqual(['0.6 kW', '2 kW', '7.5 kW']);
    await go();
    expect(names().slice(3).map((r) => shown(r!, 'power'))).toEqual(['0.6', '2', '7.5']);
  });

  it('three silent errors: the residual current of the breaker cell, its poles, two cables', async () => {
    await mount(board());
    await paste('Load\tkW\tBreaker\tCable\nFan\t2\tC16/2P/0.03A\t3x2.5\nOven\t9\tB16/3\t\nChiller\t90\t200A\t2x(4x1x70)');
    await go();
    const [fan, oven, chiller] = names().slice(3).map((x) => x!);
    expect(lines().join()).toContain(`RCBO, for the residual current in the list: ${shown(fan, 'name')} 30 mA`);
    expect(shown(oven, 'phase')).toBe('3 phases');
    expect(shown(chiller, 'cable')).toContain('2×(4×(1×70))');
  });

  it('a residual current typed with the breaker goes to the device, or is refused where there is no place', async () => {
    await mount(board({ rcd: true }));
    await click('F1', 'breaker');
    await press('F2');
    await type('C16 100mA F');
    await press('Enter');
    expect([param('F1', 'In'), param('F1', 'IDn'), param('F1', 'rcdType')]).toEqual([16, 100, 'F']);
    // A plain breaker becomes one that has it, a fuse does not.
    await mount(board());
    const type40 = async () => {
      await click('F1', 'breaker');
      await press('F2');
      await type('C40 30mA');
      await press('Enter');
    };
    expect(await steps(type40)).toBe(1);
    expect(S().diagram.elements.find((e) => e.id === 'F1')).toMatchObject({ kind: 'gfci-breaker', params: { In: 40, IDn: 30 } });
    const fused = board();
    fused.elements.find((e) => e.id === 'F1')!.kind = 'fuse';
    await mount(fused);
    const before = param('F1', 'In');
    await type40();
    expect(param('F1', 'In')).toBe(before);
  });

  it('the whole list of what was not used, what has no place on the drawing first', async () => {
    await mount(board());
    await paste('Load\tPower kW\tRCD\tRoom\tRemark\tNo.\tPrice\nFan\t2\t30 mA\t1\ta\t1\t9\nOven\t3\t30 mA\t2\tb\t2\t9\nNorth\t\t\t\t\t\t\nTotal\t5\t\t\t\t\t');
    await go();
    // The breakers beside them have no residual current: these get one.
    expect(lines()).toEqual(['RCBO, for the residual current in the list: F4 30 mA, F5 30 mA.', 'Not used: Room, Remark, No., Price.2 more']);
    await run(() => one('.now [data-said="tbl.notUsed"] button')!.click());
    expect(lines()[1]).toContain('Price, North, Total 5.');
  });

  it('a number that is taken, in the way the list counts', async () => {
    await mount(board());
    await take('Circuit\tLoad\tPower kW\nW1\tA\t1\nW1\tB\t1\nW2\tC\t1\n\tD\t1');
    expect(names().slice(3).map((r) => shown(r!, 'name'))).toEqual(['W1', 'W3', 'W2', 'W4']);
    expect(lines()[0]).toContain('W1 → W3');
  });

  it('a name that is there twice, a circuit with two loads', async () => {
    const d = board();
    d.elements.push({ id: 'X', kind: 'load', name: 'Second', params: { P: 0.001 } });
    d.layout!.X = { at: [100, 420] } as never;
    d.wires!.push({ id: 'x', ends: ['F1.t2', 'X.t_top'] });
    await mount(d);
    await click('F2', 'name');
    await type('F3');
    await press('Enter');
    expect([shown('F2', 'name'), said()]).toEqual(['F3', expect.stringContaining('already called F3')]);
    await click('F1', 'power');
    await type('5');
    expect(said()).toContain('several loads');
  });

  it('the question goes with its drawing; what was typed into a circuit that is gone is said', async () => {
    await mount(board());
    await paste('Load\tPower\nLamp\t600');
    expect(one('.ole-paste')).not.toBeNull();
    await run(() => S().setDiagram(board({ rcd: true })));
    expect(one('.ole-paste')).toBeNull();
    // The assistant takes its steps back to the beginning and makes them again:
    // that is the same drawing, and one goes on typing.
    const { diagram, internal } = S();
    await click('F3', 'length');
    await type('33');
    await run(() => S().dispatch((x) => ({ ...x, elements: x.elements.map((e) => (e.id === 'FL1' ? { ...e, name: 'New' } : e)) })));
    await run(() => useEditorStore.setState({ diagram, internal, past: [], future: [] }));
    expect([at(), field().value]).toEqual(['F3 length', '33']);
    await press('Escape');
    await click('F2', 'length');
    await type('44');
    await run(() => S().dispatch((x) => ({ ...x, elements: x.elements.filter((e) => e.id !== 'F2' && e.id !== 'FL2'), wires: x.wires!.filter((w) => !w.ends.some((e) => /^FL?2\./.test(e))) })));
    expect(said()).toContain('44');
  });

  it('Ctrl+Z in the empty line takes the last circuit back', async () => {
    await mount(board());
    const input = one('tr.add input') as HTMLInputElement;
    await run(() => input.focus());
    await type('Fan 2 kW', input);
    await press('Enter');
    expect(names()).toHaveLength(4);
    await press('z', { ctrlKey: true });
    expect(names()).toHaveLength(3);
    await press('z', { ctrlKey: true, shiftKey: true });
    expect(names()).toHaveLength(4);
  });
});

describe('the check', () => {
  const put = async (row: string, col: string, text: string) => {
    await click(row, col);
    await type(text);
    await press('Enter');
  };
  const red = (row: string) => all(`tr[data-row="${row}"] td.bad`).map((x) => x.dataset.col);

  it('names and marks figures that do not go together', async () => {
    await mount(board());
    await run(() => one('.cols')!.click());
    await put('F2', 'breaker', 'C10');
    expect([shown('F2', 'check'), red('F2')]).toEqual(['Breaker too small', ['breaker', 'current', 'check']]);
    expect(cell('F2', 'check').title).toContain('The breaker is smaller than the load current.');
    await put('F2', 'breaker', 'C40');
    await put('F2', 'cable', '2.5');
    expect([cell('F2', 'check').title, red('F2')]).toEqual([expect.stringContaining('larger than the cable can carry'), ['breaker', 'cable', 'ampacity', 'check']]);
    await put('F1', 'cable', '1.5');
    await put('F1', 'length', '200');
    expect([cell('F1', 'check').title, red('F1')]).toEqual([expect.stringContaining('above the limit'), ['drop', 'limit', 'check']]);
    // Looked at and left so, in the list before an export: the same key.
    await run(() => S().dispatch((x) => ({ ...x, meta: { ...x.meta, healthDismissed: ['circuit:F1:drop-above-limit'] } })));
    expect(shown('F1', 'check')).toMatch(/^Ignored/);
  });

  it('says the first fault in a few words, and a press puts it right in one step', async () => {
    await mount(board());
    await run(() => one('.cols')!.click());
    await put('F2', 'breaker', 'C10');
    await put('F2', 'cable', '1.5');
    await put('F2', 'length', '200');
    const button = () => cell('F2', 'check').querySelector<HTMLButtonElement>('.fault button');
    await vi.waitFor(() => expect(button()).not.toBeNull());
    expect(cell('F2', 'check').querySelector('small')!.textContent).toMatch(/^\+\d more$/);
    expect(await steps(() => run(() => button()!.click()))).toBe(1);
    expect([shown('F2', 'check'), red('F2')]).toEqual(['Fine', []]);
    expect(button()).toBeNull();
    // The same from the keyboard.
    await run(() => S().undo());
    await vi.waitFor(() => expect(button()).not.toBeNull());
    await click('F2', 'check');
    expect(await steps(() => press('F2'))).toBe(1);
    expect(red('F2')).toEqual([]);
  });

  it('a viewer sees the fault and no way to change it', async () => {
    const d = board();
    d.elements.find((e) => e.id === 'F2')!.params!.In = 10;
    await mount(d, { readOnly: true });
    await run(() => new Promise((ok) => setTimeout(ok, 50)));
    expect(cell('F2', 'check').querySelector('.fault button')).toBeNull();
  });

  it('a demand factor: column, card and header', async () => {
    await mount(board());
    await run(() => one('.cols')!.click());
    await put('F1', 'demand', '80%');
    expect([param('FL1', 'demand'), shown('F1', 'demand')]).toEqual([0.8, '0.8']);
    await put('F1', 'demand', '80');
    expect(param('FL1', 'demand')).toBe(0.8);
    await press('Escape');
    await click('F1', 'name');
    await click('F3', 'name', { shiftKey: true });
    const input = [...one('.ole-card')!.querySelectorAll('label.row')].find((l) => l.textContent!.startsWith('Demand'))!.querySelector('input')!;
    await run(() => input.focus());
    await type('0.6', input);
    await run(() => input.blur());
    expect(['FL1', 'FL2', 'FL3'].map((id) => param(id, 'demand'))).toEqual([0.6, 0.6, 0.6]);
    await take('Load\tPower kW\tDemand factor\nFan\t2\t0.7', one('tr.add input')!);
    expect(shown(names()[3]!, 'demand')).toBe('0.7');
    await run(() => S().dispatch((x) => ({ ...x, elements: x.elements.map((e) => (e.id === 'FL1' ? { ...e, params: { ...e.params, demand: 'half' } } : e)) })));
    expect([shown('F1', 'demand'), red('F1')]).toEqual(['half', ['demand', 'check']]);
  });

  it('Tab comes into the table, and the option one is on is announced', async () => {
    await mount(board());
    const box = one('.grid-box')!;
    expect(box.tabIndex).toBe(0);
    await run(() => box.focus());
    expect(at()).toBe('F1 name');
    await click('F1', 'breaker');
    await press('F2');
    expect(field().getAttribute('role')).toBe('combobox');
    await press('ArrowDown');
    const on = field().getAttribute('aria-activedescendant')!;
    expect(document.getElementById(on)!.getAttribute('aria-selected')).toBe('true');
  });
});

describe('a cable with a piece that has no length', () => {
  /** F1 goes through a contactor: 3 m before it, nothing said behind it. */
  const pieces = (length = 3, auto = true) => {
    const d = board({ auto });
    d.elements.push({ id: 'KM', kind: 'contactor', name: 'KM1' } as Device);
    d.layout!.KM = { at: [220, 320] };
    const w = d.wires!.find((x) => x.id === 'bF1')!;
    d.wires!.push({ ...w, id: 'cF1', ends: ['KM.t2', w.ends[1]], params: { size: '3G2.5' }, autoParams: undefined } as Wire);
    Object.assign(w, { ends: [w.ends[0], 'KM.t1'], params: { size: '3G2.5', length } });
    return d;
  };
  const text = 'One piece has no length, so the voltage drop is not calculated';
  const put = async (value: string) => {
    await click('F1', 'length');
    await type(value);
    await press('Enter');
  };
  it('shows what is known as a part, and no drop', async () => {
    await mount(pieces());
    await run(() => one('.cols')!.click());
    expect(['length', 'drop', 'limit', 'check'].map((c) => shown('F1', c))).toEqual(['3 + ?', '', '', text]);
    expect([cell('F1', 'drop').title, cell('F1', 'length').title]).toEqual([text, text]);
  });
  it('left as it is, nothing is written; a total goes on the piece that has none', async () => {
    await mount(pieces());
    const before = S().diagram;
    await click('F1', 'length');
    await press('F2');
    expect(field().value).toBe('3 + ?');
    await press('Enter');
    await put('3 + ?');
    expect(S().diagram).toBe(before);
    await put('2');
    expect(S().diagram).toBe(before);
    expect(one('.ole-cell-says')!.textContent).toContain('enter the length of each one on the drawing');
    await press('Escape');
    expect(await steps(() => put('20'))).toBe(1);
    expect([wire('bF1').params!.length, wire('cF1').params!.length, shown('F1', 'length')]).toEqual([3, 17, '20']);
  });
  it('the known part alone over the limit is still wrong, and at least so much', async () => {
    await mount(pieces(300, false));
    await run(() => one('.cols')!.click());
    expect(shown('F1', 'drop')).toMatch(/^≥ \d/);
    expect(shown('F1', 'check')).toBe('Voltage drop too high');
    expect(cell('F1', 'check').title).toContain('above the limit');
    expect(cell('F1', 'drop').title).toBe('At least this much: one piece has no length');
  });
  it('the card of the circuit says the same', async () => {
    await mount(pieces());
    await run(() => usePanels.getState().setMainView('drawing'));
    await run(() => S().setSelection(['F1', 'KM', 'FL1']));
    const card = () => one('.ole-card')!;
    expect(card().textContent).toContain(text);
    expect(card().textContent).not.toContain('Voltage drop');
    const input = [...card().querySelectorAll('label')].find((l) => l.textContent!.startsWith('Length'))!.querySelector('input')!;
    expect(input.value).toBe('3 + ?');
    const before = S().diagram;
    await run(() => input.focus());
    await run(() => input.blur());
    expect(S().diagram).toBe(before);
    await run(() => S().setDiagram(pieces(300, false)));
    await run(() => S().setSelection(['F1', 'KM', 'FL1']));
    expect(card().textContent!.replace(/\s/g, ' ')).toMatch(/Voltage dropat least [\d.]+%, limit 5%/);
  });
});

describe('the last line', () => {
  it('reads a typed load as adding a circuit does', async () => {
    await mount(board(), {}, 'zh');
    const input = one('tr.add input') as HTMLInputElement;
    await run(() => input.focus());
    await type('充电桩 11 kW 25 米', input);
    expect(one('tr.add p')!.textContent).toBe('充电桩，11 kW，25 m');
    expect(await steps(() => press('Enter'))).toBe(1);
    const r = names()[3]!;
    expect(['load', 'power', 'phase', 'length'].map((c) => shown(r, c))).toEqual(['充电桩', '11', '三相', '25']);
    expect(S().diagram.elements.at(-1)!.kind).toBe('ev-charger');
    expect([shown(r, 'breaker'), input.value]).toEqual(['C20', '']);
    await type('水泵 4 2x', input);
    expect(one('tr.add p')!.textContent).toContain('没看懂：4，2x');
  });
});

describe('between busbars', () => {
  it('the arrows go through the line that adds one', async () => {
    await mount(board({ buses: 2 }));
    await click('F3', 'power');
    await press('ArrowDown');
    expect((document.activeElement as HTMLInputElement).placeholder).toContain('DB-1');
    await press('ArrowDown');
    expect(one('td[data-at]')!.closest('tr')!.dataset.row).toBe('K1');
    await press('ArrowUp');
    await press('ArrowUp');
    expect(one('td[data-at]')!.closest('tr')!.dataset.row).toBe('F3');
  });

  it('a circuit without a power is not called fine', async () => {
    await mount(board());
    await take('Load\tPower kW\tLength m\nFan\t\t9\nOven\t3\t12\nHob\t3\t');
    const [fan, oven, hob] = names().slice(3) as [string, string, string];
    expect([shown(fan, 'check'), shown(fan, 'breaker'), shown(fan, 'current')]).toEqual(['No power given', '', '']);
    expect(shown(oven, 'check')).toBe('Fine');
    expect(shown(hob, 'check')).toBe('No length, voltage drop not checked');
  });
});

describe('a paste is looked at first', () => {
  const go = () => run(() => one('.ole-paste .do .p')!.click());
  const lines = () => all('.now [data-said]').map((p) => p.textContent!.replace(/[\u2068\u2069]/g, ''));
  const choose = (s: HTMLSelectElement, value: string) =>
    run(() => {
      s.value = value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
  const onBus = (row: string) => ['B1', 'B2'].find((b) => S().diagram.wires!.some((w) => w.ends.includes(b) && w.ends.some((e) => e.startsWith(`${row}.`))));

  it('a header that is only nearly known: filled in, one press', async () => {
    await mount(board());
    await paste('Load name used\tPower kW\nFan\t2');
    expect(names()).toHaveLength(3);
    expect([one('.ole-paste h3')!.textContent, one('.ole-paste .left'), one('.ole-paste .do .p')!.textContent]).toEqual(['Check before pasting', null, 'Paste 1 row']);
    expect(one('.ole-paste th small')!.textContent).toBe('A guess. Is it right?');
    await go();
    expect(names()).toHaveLength(4);
  });

  it('how much is open, where, and that the button leaves it so', async () => {
    await mount(board());
    await paste('Load\tPower kW\tBreaker\tXyz\nFan\t2\t9-14A\t1\nOven\t3\tC16\t2\nHob\t3\twhat\t3');
    const left = () => one('.ole-paste .left')?.textContent?.replace(/[\u2068\u2069]/g, '');
    const button = () => one('.ole-paste .do .p')!.textContent;
    expect([left(), button()]).toEqual(['3 still open, first column XyzNext', 'Paste 3 rows, 3 left open']);
    const next = () => run(() => one('.ole-paste .left button')!.click());
    await next();
    expect(document.activeElement).toBe(one('.ole-paste th[data-lost] select'));
    await next();
    expect((document.activeElement as HTMLInputElement).value).toBe('9-14A');
    await next();
    expect((document.activeElement as HTMLInputElement).value).toBe('what');
    await choose(one('.ole-paste th[data-lost] select') as HTMLSelectElement, 'other');
    await type('C16', all('.ole-paste td input.ole-fi')[0] as HTMLInputElement);
    expect([left(), button()]).toEqual(['1 still open: row 3Show', 'Paste 3 rows, 1 left open']);
  });

  it('boards by name: those of the drawing are found, one is chosen, one left out; one step', async () => {
    await mount(board({ buses: 2 }));
    const text = 'Panel\tCircuit\tLoad\tPower kW\nDB-2\tW1\tFan\t2\n\tW2\tOven\t3\nDB 1\tW1\tHob\t3\nAL7\tW1\tPump\t2\nAL8\tW1\tKiln\t2';
    await paste(text);
    const picks = () => all('.ole-paste .on select') as HTMLSelectElement[];
    expect(picks().map((s) => s.value)).toEqual(['B2', 'B1', '', '']);
    expect((one('.ole-paste .do .p') as HTMLButtonElement).disabled).toBe(true);
    await choose(picks()[2], 'B1');
    await choose(picks()[3], '-');
    const n = S().past.length;
    await go();
    expect(S().past).toHaveLength(n + 1);
    const made = names().filter((r) => !/^[FK][1-3]$/.test(r!)) as string[];
    // Each board counts for itself.
    expect(made.map((r) => [shown(r, 'name'), shown(r, 'load'), onBus(r)])).toEqual([['W1', 'Hob', 'B1'], ['W2', 'Pump', 'B1'], ['W1', 'Fan', 'B2'], ['W2', 'Oven', 'B2']]);
    expect(lines()).toEqual(['On: DB-2: 2, DB 1, AL7 → DB-1: 2.', 'These numbers were taken, so they go on: W1 → W2.', 'Not used: AL8 W1 Kiln 2.']);
    await run(() => S().undo());
    expect(names()).toHaveLength(6);
  });

  it('it is read again when the drawing changes under it', async () => {
    await mount(board({ buses: 2 }));
    await paste('Panel\tLoad\tPower kW\nDB-9\tFan\t2');
    const pick = () => one('.ole-paste .on select') as HTMLSelectElement;
    expect(pick().value).toBe('');
    await run(() => S().dispatch((d) => ({ ...d, buses: d.buses!.map((b) => (b.id === 'B2' ? { ...b, name: 'DB-9' } : b)) })));
    expect(pick().value).toBe('B2');
  });

  const adds = () => one('.ole-paste .adds')?.textContent?.replace(/[\u2068\u2069]/g, '');
  const accept = () => one('.ole-paste .do .p') as HTMLButtonElement;
  const tap = (text: string) => run(() => (all('.ole-paste button') as HTMLButtonElement[]).find((b) => b.textContent === text)!.click());

  it('the header of this table is not enough: only what was copied here goes in at once', async () => {
    await mount(board());
    await click('F1', 'name');
    const text = await copy();
    // The same words, typed up elsewhere.
    await paste(text.replace('Load 1', 'Load 9'), one('tr.add input')!);
    expect(names()).toHaveLength(3);
    expect(document.activeElement).toBe(accept());
    await tap('Cancel');
    await paste(text, one('tr.add input')!);
    expect([names().length, one('.ole-paste')]).toEqual([4, null]);
  });

  it('what is about to come, and a total that is another', async () => {
    await mount(board());
    await paste('Load\tPower kW\nLights\t2\nPump room\t30\nOven\t3\nTotal\t90');
    expect(adds()).toBe('Adds 3 circuits, 35 kW in total, largest: Pump room 30 kWThe total in the list is 90 kW');
    // Without the pump room.
    await run(() => (all('.ole-paste tbody input[type=checkbox]') as HTMLInputElement[])[1].click());
    expect(adds()).toContain('Adds 2 circuits, 5 kW in total, largest: Oven 3 kW');
    await tap('Cancel');
    await paste('Load\tPower kW\nLights\t2\nOven\t3\nTotal\t5');
    expect(adds()).toBe('Adds 2 circuits, 5 kW in total, largest: Oven 3 kW');
  });

  it('a cell that cannot be right is decided first', async () => {
    await mount(board());
    await paste('Load\tPower\nFan\t70 W\nFridge\t350\nHob\t15 kW');
    expect(accept().disabled).toBe(true);
    expect((document.activeElement as HTMLInputElement).value).toBe('350');
    await tap('350 W');
    expect([accept().disabled, adds()]).toEqual([false, 'Adds 3 circuits, 15.42 kW in total, largest: Hob 15 kW, motors without their phases, taken as three-phase: 1']);
    await tap('Cancel');
    await paste('Load\tPower kW\tPhase\nFan\t1\tL1\nKiln\t30\tL2');
    expect(accept().disabled).toBe(true);
    await tap('Yes');
    expect(accept().disabled).toBe(false);
    await tap('Cancel');
    await paste('Load\tPower kW\tPhase\nFan\t1\tL1\nKiln\t30\tL2');
    await tap('Leave empty');
    expect(adds()).toBe('Adds 2 circuits, 1 kW in total, largest: Fan 1 kW, without a power: 1');
  });

  it('a line over its parts is off, one that is not their sum is asked', async () => {
    await mount(board());
    await paste('No.\tLoad\tPower kW\n1\tPumps\t30\n1.1\tPump A\t15\n1.2\tPump B\t15\n2\tHall\t9\n2.1\tFan\t2\n2.2\tOven\t3');
    expect(all('.ole-paste tbody tr').map((r) => r.hasAttribute('data-off'))).toEqual([true, false, false, false, false, false]);
    expect(one('.ole-paste tbody small')!.textContent).toBe('Sum of the rows below');
    expect(accept().disabled).toBe(true);
    await tap('No');
    expect([accept().disabled, adds()]).toEqual([false, 'Adds 4 circuits, 35 kW in total, largest: Pump A 15 kW, motors without their phases, taken as three-phase: 3']);
    // It is a circuit after all.
    await run(() => (all('.ole-paste tbody input[type=checkbox]') as HTMLInputElement[])[0].click());
    expect(adds()).toContain('Adds 5 circuits, 65 kW');
  });

  it('no residual current by the list: a plain breaker beside RCBOs', async () => {
    await mount(board({ rcd: true }));
    await take('Load\tPower kW\tRCD\nFan\t2\tnone\nOven\t3\t30');
    const made = names().slice(3).map((r) => S().diagram.elements.find((e) => e.id === r)!);
    expect(made.map((e) => [e.kind === 'breaker', e.params!.IDn])).toEqual([[true, undefined], [false, 30]]);
    // The type was not in the list, and that is said.
    expect(lines().join()).toContain(`RCD as on the circuit beside it: ${shown(names()[4]!, 'name')} type A`);
  });

  it('a row without a name has none in the table either', async () => {
    await mount(board());
    await take('Load\tPower kW\tBreaker\nFan\t2\tC16\n\t3\tC20');
    expect(names().slice(3).map((r) => shown(r!, 'load'))).toEqual(['Fan', '']);
  });

  it('RCBOs for the rows that ask for one, and what the others took from beside them', async () => {
    await mount(board());
    await take('Load\tPower kW\tRCD mA\nFan\t2\t30 mA A\nOven\t3\t\nHob\t3\t100');
    const kinds = names().slice(3).map((r) => S().diagram.elements.find((e) => e.id === r)!);
    expect(kinds.map((e) => [e.kind, e.params!.IDn, e.params!.rcdType])).toEqual([['gfci-breaker', 30, 'A'], ['breaker', undefined, undefined], ['gfci-breaker', 100, undefined]]);
    expect(lines()).toEqual([`RCBO, for the residual current in the list: ${shown(names()[3]!, 'name')} 30 mA type A, ${shown(names()[5]!, 'name')} 100 mA.`]);
    await run(() => S().setDiagram(board({ rcd: true })));
    await take('Load\tPower kW\nFan\t2\nOven\t3');
    expect(lines()).toEqual(['RCD as on the circuit beside it: 30 mA type A.']);
    await run(() => S().undo());
    // Not readable: open, and not that of the circuit beside it either.
    await paste('Load\tPower kW\tRCD\nFan\t2\tyes');
    await go();
    expect(param(names()[3]!, 'IDn')).toBeUndefined();
    expect(lines()).toEqual(['Not understood, left open: Fan RCD yes.']);
    // Typed as a line.
    await run(() => S().undo());
    const line = one('tr.add input') as HTMLInputElement;
    await run(() => line.focus());
    await type('Fan 2 kW', line);
    await press('Enter');
    expect(lines()).toEqual(['RCD as on the circuit beside it: 30 mA type A.']);
  });
});

describe('a range', () => {
  it('Ctrl+Enter writes what was typed into every marked cell', async () => {
    await mount(board());
    await click('F1', 'power');
    await click('F3', 'power', { shiftKey: true });
    const n = S().past.length;
    await type('2.4');
    await press('Enter', { ctrlKey: true });
    expect(['F1', 'F2', 'F3'].map((r) => shown(r, 'power'))).toEqual(['2.4', '2.4', '2.4']);
    expect([S().past.length, one('td[data-edit]')]).toEqual([n + 1, null]);
  });
});

describe('only looked at', () => {
  it('has no fields; a press on a row goes to the drawing', async () => {
    const d = board();
    await mount(d, { readOnly: true, diagram: d });
    expect(all('tr.add')).toHaveLength(0);
    expect(one('.ole-undo')).toBeNull();
    await click('F1', 'power');
    expect(one('.ole-cell')).toBeNull();
    await paste('Load\tPower kW\nFan\t2');
    expect(S().past).toHaveLength(0);
    await run(() => cell('F2', 'power').click());
    expect(usePanels.getState().mainView).toBe('drawing');
    expect(S().selection).toContain('F2');
  });
});

describe('a unit the header does not say', () => {
  const list = (watts: string) => `Load\tPower\tBreaker\nLights\t${watts}\tC10\nFan\t2.2\tC16\nOven\t3\tC16`;
  it('"2.2" beside "500W" is kilowatts, and the header says so', async () => {
    await mount(board());
    await paste(list('500W'));
    expect(one('.ole-paste')!.textContent).toMatch(/taken as kW/);
    expect(one('.ole-paste')!.textContent).not.toContain('2.2 W');
  });
  it('where a cell is asked, the header claims nothing', async () => {
    await mount(board());
    await paste(list('7W'));
    expect(one('.ole-paste')!.textContent).not.toMatch(/taken as kW/);
    expect(one('.ole-paste')!.innerHTML).toContain('2.2 W');
  });
});

describe('residual current', () => {
  /** The first circuit feeds sockets, the second a charger. */
  const touched = (o: Options = {}) => {
    const d = board(o);
    Object.assign(d.elements.find((e) => e.id === 'FL1')!, { kind: 'socket-outlet', name: 'Sockets' });
    Object.assign(d.elements.find((e) => e.id === 'FL2')!, { kind: 'ev-charger', name: 'Charger' });
    return d;
  };
  const row = () => [...one('.ole-card')!.querySelectorAll<HTMLElement>('.row')].find((l) => l.textContent!.startsWith('RCD') || l.textContent!.startsWith('Residual'))!;
  const kind = (id: string) => S().diagram.elements.find((e) => e.id === id)!.kind;
  const choose = async (label: string) => {
    const select = row().querySelector('select')!;
    const o = [...select.options].find((x) => x.textContent!.replace(/[\u2068\u2069]/g, '').trim() === label);
    if (!o) throw new Error(`${label} in ${[...select.options].map((x) => x.textContent).join('|')}`);
    await run(() => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, o.value);
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  };

  it('the column is there for a socket or a charger, and away when nobody needs it', async () => {
    await mount(board());
    expect(one('td[data-col="rcd"]')).toBeNull();
    await mount(touched());
    expect(one('td[data-col="rcd"]')).not.toBeNull();
    // Opened only: nothing is put in.
    expect([kind('F1'), kind('F2')]).toEqual(['breaker', 'breaker']);
  });

  it('is chosen on the card and taken off again, one step each', async () => {
    await mount(touched({ auto: false }));
    await run(() => usePanels.getState().setMainView('drawing'));
    await run(() => S().setSelection(['F2', 'FL2']));
    const was = S().diagram;
    expect(await steps(() => choose('30 mA A'))).toBe(1);
    expect([kind('F2'), param('F2', 'IDn'), param('F2', 'rcdType'), param('F2', 'In')]).toEqual(['gfci-breaker', 30, 'A', 16]);
    expect(S().diagram.layout).toEqual(was.layout);
    expect(S().diagram.wires!.map((w) => w.id).sort()).toEqual(was.wires!.map((w) => w.id).sort());
    expect(one('.ole-card')!.textContent).toContain('6 mA');
    expect(await steps(() => choose('None'))).toBe(1);
    expect([kind('F2'), param('F2', 'IDn'), param('F2', 'In')]).toEqual(['breaker', undefined, 16]);
  });

  it('on an ANSI drawing it can be chosen, and nothing is proposed', async () => {
    await mount(touched({ ansi: true }));
    await run(() => usePanels.getState().setMainView('drawing'));
    await run(() => S().setSelection(['F2', 'FL2']));
    expect(row().parentElement!.textContent).not.toMatch(/IEC|6 mA|Auto \(30/);
    await choose('30 mA');
    expect([kind('F2'), param('F2', 'IDn'), param('F2', 'rcdType')]).toEqual(['gfci-breaker', 30, undefined]);
    expect(one('.ole-card')!.textContent).not.toMatch(/IEC|6 mA/);
  });

  it('Ctrl+Enter writes it into all marked cells', async () => {
    await mount(touched());
    await click('F1', 'rcd');
    await click('F2', 'rcd', { shiftKey: true });
    expect(await steps(async () => {
      await press('F2');
      await type('100mA B');
      await press('Enter', { ctrlKey: true });
    })).toBe(1);
    expect(['F1', 'F2'].map((id) => [kind(id), param(id, 'IDn'), param(id, 'rcdType')])).toEqual([['gfci-breaker', 100, 'B'], ['gfci-breaker', 100, 'B']]);
  });

  it('pasted sockets get the usual one, and it is said', async () => {
    await mount(board());
    await take('Load\tPower kW\nSockets\t2\nFan\t1');
    const added = S().diagram.elements.filter((e) => e.kind === 'gfci-breaker');
    expect(added.map((e) => [e.params?.IDn, e.params?.rcdType])).toEqual([[30, 'A']]);
    expect(one('.ole-table')!.textContent).toMatch(/30 mA/);
  });
});

it('worked-out numbers have the decimal mark of the language, and a copied circuit goes back in the same', async () => {
  await mount(board(), {}, 'de');
  await run(() => one('.cols')!.click());
  expect([shown('F2', 'current'), shown('F2', 'ampacity')]).toEqual(['14,5', '23']);
  expect(shown('F2', 'drop')).toMatch(/^\d,\d$/);
  await click('F2', 'name');
  const text = await copy();
  expect(text).toContain('14,5');
  await paste(text, one('tr.add input')!);
  const added = names()[3]!;
  for (const c of ['power', 'current', 'ampacity', 'drop', 'cable', 'length']) expect(shown(added, c), c).toBe(shown('F2', c));
  // The figures are only read: Ctrl+Enter over them writes nothing.
  const before = S().diagram;
  await click('F1', 'current');
  await click('F3', 'current', { shiftKey: true });
  await press('Enter', { ctrlKey: true });
  expect(S().diagram).toBe(before);
});
