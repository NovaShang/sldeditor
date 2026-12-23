/**
 * Numeric fields of the property panel: a decimal comma is taken, and text
 * that is no clear number stays in the box, marked, without touching the
 * drawing.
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
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
      clear: () => {
        mem.clear();
      },
    } as Storage,
  });
});

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OneLineEditor } from '../../src/OneLineEditor';
import { useEditorStore } from '../../src/store';
import { useLocale } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const store = () => useEditorStore.getState();
let container: HTMLDivElement;
let root: Root;

const DOC: DiagramFile = {
  version: '1',
  elements: [{ id: 'M1', kind: 'async-motor', params: { P: 3.5 } }],
  buses: [{ id: 'B1', params: { Un: 10 }, layout: { at: [0, 0], span: 200 } }],
  annotations: [{ id: 'T1', at: [0, 200], text: 'note' }],
  layout: { M1: { at: [0, 100] } },
};

beforeEach(async () => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    useLocale.getState().setLocale('en');
    store().setDiagram(DOC);
    root.render(<OneLineEditor />);
  });
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const field = (label: string) => {
  const el = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (!el) throw new Error(`no field ${label}`);
  return el;
};
async function type(el: HTMLInputElement, text: string) {
  await act(async () => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => el.blur());
}
const select = (ids: string[], anns: string[] = []) =>
  act(async () => store().setSelection(ids, anns));
const Un = () => store().diagram.buses![0].params?.Un;
const P = () => store().diagram.elements[0].params?.P;

describe('numeric fields', () => {
  it('no field is a type="number" input', async () => {
    for (const id of ['M1', 'B1']) {
      await select([id]);
      expect(document.querySelector('input[type="number"]')).toBeNull();
    }
  });

  it('takes a decimal comma for a bus voltage', async () => {
    await select(['B1']);
    await type(field('Rated voltage'), '0,4');
    expect(Un()).toBe(0.4);
    expect(field('Rated voltage').value).toBe('0.4');
    expect(field('Rated voltage').getAttribute('aria-invalid')).toBeNull();
  });

  it('takes a bus voltage in volts', async () => {
    await select(['B1']);
    await type(field('Rated voltage'), '400 V');
    expect(Un()).toBe(0.4);
    expect(field('Rated voltage').value).toBe('0.4');
  });

  it('keeps an ambiguous or unreadable voltage in the box, marked, and out of the drawing', async () => {
    await select(['B1']);
    const past = store().past.length;
    for (const text of ['1,250', '400 A', 'abc']) {
      await type(field('Rated voltage'), text);
      expect(field('Rated voltage').value).toBe(text);
      expect(field('Rated voltage').getAttribute('aria-invalid')).toBe('true');
      const msg = document.getElementById(field('Rated voltage').getAttribute('aria-describedby')!);
      expect(msg?.textContent).toBeTruthy();
    }
    expect(Un()).toBe(10);
    expect(store().past.length).toBe(past);
    // Corrected: the mark goes.
    await type(field('Rated voltage'), '1250');
    expect(Un()).toBe(1250);
    expect(field('Rated voltage').getAttribute('aria-invalid')).toBeNull();
  });

  it('says how to write an ambiguous number', async () => {
    await select(['B1']);
    await type(field('Rated voltage'), '1,250');
    expect(container.textContent).toContain('Write 1250 or 1.25');
  });

  it('takes a comma for a power rating and keeps what it cannot read', async () => {
    await select(['M1']);
    const label = document.querySelector('select[aria-label="Unit"]')!.parentElement!.querySelector('input')!.getAttribute('aria-label')!;
    await type(field(label), '7,4');
    expect(P()).toBe(7.4);
    await type(field(label), '7,4 amps');
    expect(P()).toBe(7.4);
    expect(field(label).value).toBe('7,4 amps');
    expect(field(label).getAttribute('aria-invalid')).toBe('true');
  });

  it('symbol size: out of range is clamped, every time', async () => {
    await select(['M1']);
    for (let i = 0; i < 2; i++) {
      await type(field('Size'), '900');
      expect(store().diagram.layout!.M1.scale).toBe(4);
      expect(field('Size').value).toBe('400');
    }
    await type(field('Size'), '0');
    expect(store().diagram.layout!.M1.scale).toBe(4);
    expect(field('Size').getAttribute('aria-invalid')).toBe('true');
  });

  it('reads "C16" as 16 A with trip curve C', async () => {
    await act(async () => store().setDiagram({ ...DOC, elements: [{ id: 'QF1', kind: 'breaker' }] }));
    const params = () => store().diagram.elements[0].params;
    await select(['QF1']);
    await type(field('Rated current'), 'C16');
    expect(params()).toEqual({ In: 16, tripCurve: 'C' });
    expect(field('Rated current').value).toBe('16');
    // Same number, other letter; a Cyrillic С is the same C.
    await type(field('Rated current'), 'b 16 A');
    expect(params()).toEqual({ In: 16, tripCurve: 'B' });
    await type(field('Rated current'), 'С20');
    expect(params()).toEqual({ In: 20, tripCurve: 'C' });
    // 1600, not 1.6 A with curve K.
    await type(field('Rated current'), '1.6k');
    expect(params()).toEqual({ In: 1600, tripCurve: 'C' });
    // Not a trip curve: refused, not cut down to a number.
    await type(field('Rated current'), 'X10');
    expect(params()).toEqual({ In: 1600, tripCurve: 'C' });
    expect(field('Rated current').getAttribute('aria-invalid')).toBe('true');
  });

  it('trip curve is a choice, and pressing it again takes it off', async () => {
    await act(async () => store().setDiagram({ ...DOC, elements: [{ id: 'QF1', kind: 'breaker' }] }));
    await select(['QF1']);
    const press = (l: string) =>
      act(async () => document.querySelector<HTMLButtonElement>(`button[aria-label="${l}"]`)!.click());
    await press('D');
    expect(store().diagram.elements[0].params).toEqual({ tripCurve: 'D' });
    await press('D');
    expect(store().diagram.elements[0].params).toBeUndefined();
  });

  it('an RCD without a stored 30 mA shows it as the default, not as set', async () => {
    await act(async () => store().setDiagram({ ...DOC, elements: [{ id: 'F1', kind: 'rcd' }] }));
    await select(['F1']);
    expect(field('Residual operating current').value).toBe('');
    expect(field('Residual operating current').placeholder).toContain('30');
  });

  it('an empty power field starts in kW / kVA', async () => {
    await act(async () => store().setDiagram({ ...DOC, elements: [{ id: 'T1', kind: 'transformer-2w' }] }));
    await select(['T1']);
    await type(field('Rated apparent power'), '630');
    expect(store().diagram.elements[0].params?.S).toBe(0.63);
    expect(field('Rated apparent power').value).toBe('630');
  });

  it('the unit does not flip while a value is corrected', async () => {
    await act(async () =>
      store().setDiagram({ version: '1', elements: [{ id: 'T1', kind: 'transformer-2w' }, { id: 'L1', kind: 'load' }], layout: { T1: { at: [0, 0] }, L1: { at: [90, 0] } } }),
    );
    const S = () => store().diagram.elements[0].params?.S;
    await select(['T1']);
    await type(field('Rated apparent power'), '1000');
    expect(S()).toBe(1);
    expect(field('Rated apparent power').value).toBe('1000');
    await type(field('Rated apparent power'), '1250');
    expect(S()).toBe(1.25);
    // Selected again it reads 1.25 MVA; 1600 there is asked about.
    await select(['L1']);
    await select(['T1']);
    await type(field('Rated apparent power'), '1600');
    expect(container.textContent).toContain('Did you mean 1.6 MVA?');
  });

  it('no unit is carried over from the last device, and a wild value is asked about', async () => {
    const load = (id: string, x: number) => ({ el: { id, kind: 'load' }, at: [x, 0] as [number, number] });
    const loads = [load('L1', 0), load('L2', 90)];
    await act(async () =>
      store().setDiagram({ version: '1', elements: loads.map((l) => l.el), layout: Object.fromEntries(loads.map((l) => [l.el.id, { at: l.at }])) }),
    );
    const P = (i: number) => store().diagram.elements[i].params?.P;
    await select(['L1']);
    await type(field('Active power'), '1.5 MW');
    expect(P(0)).toBe(1.5);
    await select(['L2']);
    await type(field('Active power'), '750');
    expect(P(1)).toBe(0.75);
    // Beside "MW" the number is megawatts, and that is asked about.
    await select(['L1']);
    await type(field('Active power'), '750');
    expect(P(0)).toBe(750);
    const ask = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Did you mean 750 kW?')!;
    await act(async () => ask.click());
    expect(P(0)).toBe(0.75);
    await type(field('Active power'), '-5');
    expect(P(0)).toBe(0.75);
    expect(container.textContent).toContain('Not possible for this rating');
  });
});
