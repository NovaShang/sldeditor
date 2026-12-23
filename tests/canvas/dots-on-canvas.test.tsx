/**
 * What the canvas shows of dots and crossings.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { JunctionLayer } from '../../src/canvas/JunctionLayer';
import { TargetWires } from '../../src/canvas/TargetWires';
import { WireLayer } from '../../src/canvas/WireLayer';
import { resolveDragTarget, toWireTarget } from '../../src/canvas/wire-drag';
import { publishWireTarget } from '../../src/canvas/wire-target-bus';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const S = () => useEditorStore.getState();
const j = (id: string, x: number, y: number) => ({ id, layout: { at: [x, y] } });
let box: HTMLDivElement;
let root: Root;
const show = async (d: object) => {
  S().setDiagram({ version: '1', elements: [], ...d } as unknown as DiagramFile);
  await act(async () => root.render(<svg><WireLayer /><JunctionLayer /><TargetWires /></svg>));
};
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => {
    publishWireTarget(null);
    root.unmount();
  });
  box.remove();
});
const ends = [j('W', 0, 100), j('E', 200, 100), j('N', 100, 0), j('S', 100, 200)];
const lines = (id: string) => [...box.querySelectorAll(`.ole-wire[data-wire-id="${id}"]`)].map((l) => l.getAttribute('points'));

it('near a crossing both wires light up, and the landing is on it', async () => {
  await show({ junctions: ends, wires: [{ id: 'h', ends: ['W', 'E'] }, { id: 'v', ends: ['N', 'S'] }] });
  const to = resolveDragTarget(null, [105, 103], 16);
  expect(to.world).toEqual([100, 100]);
  await act(async () => publishWireTarget(toWireTarget(to)));
  expect([...box.querySelectorAll('[data-host]')].map((p) => p.getAttribute('data-host')).sort()).toEqual(['h', 'v']);
});

it('a wire under a dot it is not joined to breaks beside it, whatever dot it is', async () => {
  for (const wires of [
    [{ id: 'h', ends: ['W', 'E'] }],
    [{ id: 'a', ends: ['N', 'M'] }, { id: 'b', ends: ['M', 'S'] }, { id: 'c', ends: ['M', 'O'] }, { id: 'h', ends: ['W', 'E'], path: [[0, 100], [200, 100]] }],
  ]) {
    await show({ junctions: [...ends, j('M', 100, 100), j('O', 160, 40)], wires });
    expect(box.querySelector('[data-junction-id="M"]')!.getAttribute('data-solder')).toBe('true');
    expect(lines('h')).toEqual(['0,100 93,100', '107,100 200,100']);
  }
});
