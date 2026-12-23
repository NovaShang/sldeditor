/**
 * Hints wait until the user stops; mistakes do not.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePanels } from '../../src/hooks/use-panels';
import { HEALTH_PAUSE_MS, showHealthNow, useHealthPace, useTimelyHealth } from '../../src/health/pace';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const S = () => useEditorStore.getState();
let codes: string[] = [];
function Probe() {
  useHealthPace();
  codes = useTimelyHealth().issues.map((i) => i.code);
  return null;
}
let root: Root;
const supply = (): DiagramFile => ({
  version: '1',
  elements: [{ id: 'G', kind: 'grid-source' }, { id: 'L', kind: 'load' }],
  layout: { G: { at: [0, 0] }, L: { at: [0, 200] } },
  wires: [{ id: 'w', ends: ['G.t_bottom', 'L.t_top'] }],
}) as DiagramFile;

beforeEach(() => {
  vi.useFakeTimers();
  usePanels.setState({ healthOpen: false });
  S().setDiagram(supply());
  S().setActiveTool('select');
  root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});
const place = () => act(() => void S().addElement('breaker', [300, 0]));
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

it('says nothing of a device just placed until the user pauses', () => {
  place();
  expect(codes).toEqual([]);
  pass(HEALTH_PAUSE_MS - 100);
  expect(codes).toEqual([]);
  // Any edit starts the pause anew.
  act(() => void S().addElement('fuse', [400, 0]));
  pass(HEALTH_PAUSE_MS - 100);
  expect(codes).toEqual([]);
  pass(200);
  expect(codes).toContain('unwired');
});

it('shows everything when asked: the checks, or an export', () => {
  place();
  act(() => showHealthNow());
  expect(codes).toContain('unwired');
});

it('shows what a document has when it is opened', () => {
  const d = supply();
  d.elements.push({ id: 'X', kind: 'breaker' });
  d.layout!.X = { at: [300, 0] };
  act(() => S().setDiagram(d));
  expect(codes).toContain('unwired');
});

it('waits as long as a tool is in the hand', () => {
  act(() => S().setActiveTool('wire'));
  place();
  pass(HEALTH_PAUSE_MS * 3);
  expect(codes).toEqual([]);
});

it('says at once that a pin on a busbar is not connected', () => {
  const d = supply();
  d.buses = [{ id: 'B1', layout: { at: [300, 0], span: 200 } }];
  d.wires!.push({ id: 'v', ends: ['G.t_bottom', 'B1'] });
  act(() => S().setDiagram(d));
  // Through the store nothing is joined: a host or a script did this.
  act(() => S().dispatch((x) => ({ ...x, elements: [...x.elements, { id: 'Q', kind: 'breaker' }], layout: { ...x.layout, Q: { at: [300, 20] } } })));
  expect(codes).toContain('unwired');
  // One side wired, the other only lying there.
  act(() => S().dispatch((x) => ({ ...x, wires: [...x.wires!, { id: 'u', ends: ['Q.t2', 'L.t_top'] }] })));
  expect(codes.some((c) => c === 'open-side' || c === 'feeder-end')).toBe(true);
});
