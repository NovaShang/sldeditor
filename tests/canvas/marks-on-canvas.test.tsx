// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { HealthLayer } from '../../src/canvas/HealthLayer';
import { showHealthNow } from '../../src/health/pace';
import { usePanels } from '../../src/hooks/use-panels';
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
      { id: 'GRID1', kind: 'grid-source' },
      { id: 'L1', kind: 'load', params: { P: 0.022 } },
      { id: 'L2', kind: 'load' },
    ],
    buses: [{ id: 'B1', name: 'LV', layout: { at: [0, 0], span: 200, axis: 'x' } }],
    wires: [
      { id: 'w1', ends: ['GRID1.t_bottom', 'B1'] },
      { id: 'w2', ends: ['B1', 'L1.t_top'] },
      { id: 'w3', ends: ['B1', 'L2.t_top'] },
    ],
    layout: { GRID1: { at: [0, -60] }, L1: { at: [-50, 60] }, L2: { at: [50, 60] } },
  });
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  await act(async () => {
    root.render(<svg><HealthLayer /></svg>);
    showHealthNow();
  });
});
afterEach(async () => {
  await act(async () => {
    usePanels.getState().setHealthFigures(false);
    root.unmount();
  });
  box.remove();
});

it('load totals stand on the drawing only when switched on, and say what is missing', async () => {
  expect(box.querySelector('.ole-health-figure')).toBeNull();
  await act(async () => usePanels.getState().setHealthFigures(true));
  expect(box.querySelector('.ole-health-figure text')!.textContent).toBe('Known load 22 kW · 1 not filled in');
  // Without the markers, too.
  await act(async () => usePanels.getState().setHealthMarkers(false));
  expect(box.querySelector('.ole-health-figure')).not.toBeNull();
  await act(async () => usePanels.getState().setHealthMarkers(true));
});

it('marks, pin rings and grips do not grow with the zoom', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  expect(css).toMatch(/--ole-grip-scale: min\(1, calc\(2 \/ var\(--canvas-scale, 1\)\)\)/);
  const rule = css.slice(0, css.indexOf('scale: var(--ole-grip-scale)')).split('}').at(-1)!;
  for (const c of ['.ole-terminal', '.ole-bus-handle', '.ole-wire-end', '.ole-annotation-handle']) expect(rule).toContain(c);
  expect(css).toMatch(/\.ole-health-marker-body \{\s*scale: max\(/);
});
