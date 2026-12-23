// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { PropertyPanel } from '../../src/components/PropertyPanel';
import { useLocale } from '../../src/i18n';
import { useEditorStore } from '../../src/store';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let box: HTMLDivElement;
beforeEach(async () => {
  useLocale.getState().setLocale('en');
  useEditorStore.getState().setDiagram({
    version: '1',
    elements: [
      { id: 'e_1', kind: 'breaker', name: 'QF1' },
      { id: 'e_2', kind: 'pv-inverter', name: 'INV1' },
      { id: 'QF3', kind: 'breaker' },
    ],
    junctions: [{ id: 'j_9', layout: { at: [100, 100] } }],
    wires: [
      { id: 'w_1t23bpr', ends: ['e_1.t2', 'j_9'] },
      { id: 'w_2', ends: ['QF3.t1', 'j_9'] },
    ],
    layout: { e_1: { at: [100, 0] }, e_2: { at: [0, 200] }, QF3: { at: [100, 200] } },
  });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => root.render(<ContextMenuHost><PropertyPanel /></ContextMenuHost>));
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

it('says what the wire joins, without internal numbers', async () => {
  await act(async () => useEditorStore.getState().setSelectedWire('w_1t23bpr'));
  expect(box.textContent).toContain('QF1');
  expect(box.textContent).toContain('bottom');
  expect(box.textContent).toContain('Junction');
  expect(box.textContent).not.toMatch(/w_1t23bpr|j_9|e_1|\bt2\b/);
});

it('an end is a button that goes to the device', async () => {
  await act(async () => useEditorStore.getState().setSelectedWire('w_1t23bpr'));
  const end = [...box.querySelectorAll('button')].find((b) => b.textContent?.includes('QF1'))!;
  await act(async () => end.click());
  expect(useEditorStore.getState().selection).toEqual(['e_1']);
});

it('everything joined to it reads the same way', async () => {
  const node = useEditorStore.getState().internal.terminalToNode.get('e_1.t2')!;
  await act(async () => useEditorStore.getState().setSelectedNode(node));
  expect(box.textContent).toContain('Wires: 2');
  expect(box.textContent).toContain('QF3Circuit breaker');
  expect(box.textContent).not.toMatch(/e_\d|N\d|\bt\d\b/);
});
