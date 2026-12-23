/**
 * A busbar from an older drawing has no label. Writing its name or voltage in
 * the panel shows it, in one undo step; one hidden on purpose stays hidden.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { RightPanel } from '../../src/components/RightPanel';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { useEditorStore } from '../../src/store';
import type { Bus } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let box: HTMLDivElement;
let root: Root;
const S = () => useEditorStore.getState();
const bus = () => S().diagram.buses![0];

beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

async function open(extra: Partial<Bus>, diagramType?: 'circuit') {
  S().setDiagram({
    version: '1',
    ...(diagramType ? { meta: { diagramType } } : {}),
    elements: [],
    buses: [{ id: 'B1', name: 'Main', layout: { at: [0, 0], span: 200 }, ...extra }],
  });
  await act(async () => {
    S().setSelection(['B1']);
    root.render(
      <ContextMenuHost>
        <RightPanel />
      </ContextMenuHost>,
    );
  });
}

async function type(input: HTMLInputElement, text: string) {
  await act(async () => {
    input.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => input.blur());
}
const nameBox = () => box.querySelector<HTMLInputElement>('input[type=text]:not([inputmode])')!;
const voltBox = () => box.querySelector<HTMLInputElement>('input[aria-label="Rated voltage"]')!;

it('opening and selecting an older busbar changes nothing', async () => {
  await open({});
  expect(bus().showName).toBeUndefined();
  expect(S().past).toHaveLength(0);
});

it.each([
  ['name', () => type(nameBox(), 'MSP bus'), { name: 'MSP bus' }],
  ['voltage', () => type(voltBox(), '0.4'), { params: { Un: 0.4 } }],
] as const)('editing its %s shows the label, and one undo takes both back', async (_what, edit, changed) => {
  await open({});
  const before = S().diagram;
  await edit();
  expect(bus()).toMatchObject({ ...changed, showName: true });
  expect(S().past).toHaveLength(1);
  await act(async () => S().undo());
  expect(S().diagram).toEqual(before);
});

it('a label hidden on purpose stays hidden', async () => {
  await open({ showName: false });
  await type(nameBox(), 'MSP bus');
  await type(voltBox(), '0.4');
  expect(bus()).toMatchObject({ name: 'MSP bus', params: { Un: 0.4 }, showName: false });
});

it('a circuit rail needs no switch', async () => {
  await open({}, 'circuit');
  await type(nameBox(), 'L1');
  expect(bus().showName).toBeUndefined();
});
