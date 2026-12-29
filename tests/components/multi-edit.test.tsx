/**
 * The inspector for several objects: the fields they share, "Mixed" where the
 * values differ, one edit for all in one undo step.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, expect, it } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { RightPanel } from '../../src/components/RightPanel';
import { useLocale } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';
import { showOwn } from '../../src/store/own-card';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const S = useEditorStore.getState;
const DOC: DiagramFile = {
  version: '1',
  elements: [
    { id: 'QF1', kind: 'breaker', params: { In: 100, Icu: 25 } },
    { id: 'QF2', kind: 'breaker', params: { In: 160, Icu: 25 }, state: { open: true } },
    { id: 'QS1', kind: 'disconnector' },
    { id: 'M1', kind: 'async-motor', params: { P: 15 } },
    { id: 'L1', kind: 'load', params: { P: 0.015 } },
    { id: 'KM1', kind: 'make-contact' },
    { id: 'T1', kind: 'transformer-2w', params: { uk: 6 } },
  ],
  buses: [{ id: 'B1', params: { Un: 0.4 }, layout: { at: [0, 0], span: 300 } }],
  wires: [
    { id: 'w1', ends: ['B1', 'QF1.t1'] },
    { id: 'w2', ends: ['B1', 'QF2.t1'] },
  ],
  layout: Object.fromEntries(['QF1', 'QF2', 'QS1', 'M1', 'L1', 'KM1', 'T1'].map((id, i) => [id, { at: [i * 80, 100] }])),
};

let box: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  useLocale.setState({ locale: 'en' });
  S().setDiagram(structuredClone(DOC));
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () =>
    root.render(
      <ContextMenuHost>
        <RightPanel />
      </ContextMenuHost>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const select = (...ids: string[]) => act(async () => S().setSelection(ids));
/** The second press: a device by itself, not its circuit. */
const own = (id: string) => act(async () => showOwn(id));
const row = (label: string) =>
  [...box.querySelectorAll('label')].find((l) => l.title === label)?.parentElement ?? null;
const input = (label: string) => row(label)!.querySelector<HTMLInputElement>('input, textarea')!;
const labels = () => [...box.querySelectorAll('label')].map((l) => l.title);
async function type(el: HTMLInputElement, text: string) {
  await act(async () => {
    el.focus();
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => el.blur());
}
const press = async (label: string, option: string) => {
  const b = [...row(label)!.querySelectorAll('button')].find((x) => x.textContent === option)!;
  await act(async () => b.click());
};
const pressed = (label: string) => row(label)!.querySelector('[aria-pressed="true"]')?.textContent ?? null;
const params = (id: string) => S().diagram.elements.find((e) => e.id === id)!.params;

it('says how many once, under the name of the kind they share', async () => {
  await select('QF1', 'QF2');
  const title = () => box.querySelector('h2')!.textContent;
  expect(title()).toMatch(/^2 × Circuit breaker/);
  expect(box.textContent).not.toContain('selected');
  await select('QF1', 'QS1');
  expect(title()).toBe('2 selected');
});

it('shows a shared value, "Mixed" where they differ, and one edit is one undo step', async () => {
  await select('QF1', 'QF2');
  expect(input('Breaking capacity').value).toBe('25');
  expect(input('Rated current').value).toBe('');
  expect(input('Rated current').placeholder).toBe('Mixed');
  await type(input('Rated current'), '250');
  expect([params('QF1')!.In, params('QF2')!.In]).toEqual([250, 250]);
  expect(input('Rated current').value).toBe('250');
  expect(S().past).toHaveLength(1);
  await act(async () => S().undo());
  expect(S().diagram).toEqual(DOC);
  expect(input('Rated current').placeholder).toBe('Mixed');
});

it('leaving a mixed field alone, or typing what is there, is no edit', async () => {
  await select('QF1', 'QF2');
  await act(async () => input('Rated current').focus());
  await act(async () => input('Rated current').blur());
  await type(input('Breaking capacity'), '25');
  expect(S().past).toHaveLength(0);
});

it('C16 sets current and trip curve on all', async () => {
  await select('QF1', 'QF2');
  await type(input('Rated current'), 'C16');
  expect(params('QF2')).toEqual({ In: 16, Icu: 25, tripCurve: 'C' });
  expect(S().past).toHaveLength(1);
});

it('a mix of kinds and a busbar shares what all of them have', async () => {
  await select('QF1', 'QS1', 'B1');
  expect(labels()).toContain('Rated current');
  expect(labels()).not.toContain('Breaking capacity');
  await type(input('Rated current'), '630');
  expect(params('QS1')).toEqual({ In: 630 });
  expect(S().diagram.buses![0]).toMatchObject({ params: { Un: 0.4, In: 630 }, labelParams: ['In'], showName: true });
  expect(S().past).toHaveLength(1);
});

it('a load in MW and a motor in kW share their power', async () => {
  await select('M1', 'L1');
  const p = [...box.querySelectorAll('label')].find((l) => /power/i.test(l.title))!.title;
  expect(input(p).value).toBe('15');
  await type(input(p), '22');
  expect([params('M1')!.P, params('L1')!.P]).toEqual([22, 0.022]);
});

it('open and closed mean the same on a breaker and a contact', async () => {
  await select('QF1', 'QF2');
  expect(pressed('State')).toBeNull();
  await press('State', 'Open');
  expect(pressed('State')).toBe('Open');
  expect(S().past).toHaveLength(1);
  await select('QF1', 'KM1');
  expect(pressed('State')).toBe('Open');
  await press('State', 'Closed');
  const state = (id: string) => S().diagram.elements.find((e) => e.id === id)!.state;
  expect(state('QF1')).toBeUndefined();
  expect(state('KM1')).toEqual({ closed: true });
});

it('hides and shows the labels of all in one step', async () => {
  await select('QF1', 'QS1', 'B1');
  expect(pressed('Label')).toBeNull();
  await press('Label', 'Hidden');
  expect(S().diagram.elements.filter((e) => e.labelHidden).map((e) => e.id)).toEqual(['QF1', 'QS1']);
  expect(S().diagram.buses![0].showName).toBeFalsy();
  await press('Label', 'Shown');
  expect(S().diagram.elements.some((e) => e.labelHidden)).toBe(false);
  expect(S().past).toHaveLength(2);
});

it('gives the wires between the selected devices a cable', async () => {
  await select('QF1', 'QF2', 'B1');
  await type(input('Cross-section'), '4×70');
  expect(S().diagram.wires!.map((w) => w.params)).toEqual([{ size: '4×70 mm²' }, { size: '4×70 mm²' }]);
  expect(S().past).toHaveLength(1);
  await select('QF1', 'QF2');
  expect(row('Cross-section')).toBeNull();
});

it('narrows a mix down to one kind', async () => {
  await select('QF1', 'QF2', 'QS1');
  const chip = [...box.querySelectorAll('button')].find((b) => b.title.startsWith('Select only: Circuit breaker'))!;
  await act(async () => chip.click());
  expect(S().selection).toEqual(['QF1', 'QF2']);
});

it('one device: ratings right under the name, appearance last and folded', async () => {
  await own('QF1');
  const order = labels();
  expect(order.slice(0, 2)).toEqual(['Name', 'Rated current']);
  expect(order.indexOf('Color')).toBeGreaterThan(order.indexOf('Note'));
  expect(box.querySelector('[aria-expanded]')!.getAttribute('aria-expanded')).toBe('false');
  expect(pressed('State')).toBe('Closed');
});

it('the id the drawing shows as a name is the name; clearing it brings it back', async () => {
  await own('QF1');
  expect(input('Name').value).toBe('QF1');
  await type(input('Name'), 'QF1');
  await type(input('Name'), '');
  expect(input('Name').value).toBe('QF1');
  expect(S().past).toHaveLength(0);
  await type(input('Name'), 'Main');
  await type(input('Name'), '');
  expect(input('Name').value).toBe('QF1');
  expect(S().diagram.elements[0].name).toBeUndefined();
});

it('says which values of an older file are not on the drawing, and puts them there', async () => {
  await select('T1');
  expect(input('Impedance voltage').value).toBe('6');
  expect(box.textContent).toContain('Not on the drawing: Impedance voltage');
  await act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Show')!.click());
  expect(S().diagram.elements.find((e) => e.id === 'T1')!.labelParams).toEqual(['uk']);
  expect(box.textContent).not.toContain('Not on the drawing');
});

it('an empty busbar voltage is empty, not 0', async () => {
  await act(async () => S().setDiagram({ version: '1', elements: [], buses: [{ id: 'B1', layout: { at: [0, 0], span: 100 } }] }));
  await select('B1');
  expect(input('Rated voltage').value).toBe('');
  expect(input('Rated current').value).toBe('');
});
