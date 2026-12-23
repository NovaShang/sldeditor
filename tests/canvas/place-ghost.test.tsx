// @vitest-environment jsdom
/** The ghost is where the symbol lands, to the unit, on every side of a bus. */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ColorMenu } from '../../src/components/ColorMenu';
import { PlaceGhost } from '../../src/canvas/PlaceGhost';
import { dropElement } from '../../src/canvas/drop-on-bus';
import { useKeyboardShortcuts } from '../../src/canvas/useKeyboardShortcuts';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const S = () => useEditorStore.getState();
let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  box.className = 'ole-root';
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

const sheet = (circuit: boolean, vertical: boolean): DiagramFile =>
  ({
    version: '1',
    ...(circuit ? { meta: { diagramType: 'circuit' } } : {}),
    elements: [],
    buses: [{ id: 'B1', name: 'L1', layout: { at: [0, 0], span: 400, ...(vertical ? { rot: 90 } : {}) } }],
  }) as unknown as DiagramFile;

describe('place ghost', () => {
  it.each(['pv', 'battery', 'breaker', 'load-switch', 'load'])('%s: preview is result', async (kind) => {
    for (const vertical of [false, true])
      for (const off of [-45, -31, -29, -6, -3, -1, 0, 1, 2, 3, 5, 14, 29, 31, 60])
        for (const along of [3, 197, 214]) {
          const at: [number, number] = vertical ? [off, along] : [along, off];
          await act(async () => {
            S().setDiagram(sheet(false, vertical));
            S().setActiveTool('place', { placeKind: kind });
            S().setCursorSvg(at);
            root.render(<svg><PlaceGhost /></svg>);
          });
          const shown = box.querySelector('.ole-place-ghost')!.getAttribute('transform')!;
          const { newElementId } = dropElement(kind, at);
          const p = S().diagram.layout![newElementId];
          const lands = `translate(${p.at[0]} ${p.at[1]})${p.rot ? ` rotate(${p.rot})` : ''}${p.mirror ? ' scale(-1 1)' : ''}`;
          expect(shown, `${vertical ? 'vertical' : 'horizontal'} ${at}`).toBe(lands);
        }
  });
});

it('the arrow keys go through the open colours, and the device stays', async () => {
  const Keys = () => (useKeyboardShortcuts(), null);
  await act(async () => {
    S().setDiagram({ version: '1', elements: [{ id: 'Q', kind: 'breaker' }], layout: { Q: { at: [0, 0] } } } as DiagramFile);
    S().setActiveTool('select');
    S().setSelection(['Q']);
    root.render(<div role="toolbar"><Keys /><ColorMenu selectionKey="Q" /></div>);
  });
  await act(async () => box.querySelector('button')!.click());
  const press = (key: string) => act(async () => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
  await press('ArrowRight');
  const colours = [...box.querySelectorAll('[role=menu] button')];
  expect(document.activeElement).toBe(colours[0]);
  await press('ArrowRight');
  expect(document.activeElement).toBe(colours[1]);
  await press('ArrowDown');
  expect(document.activeElement).toBe(colours[6]);
  expect(S().diagram.layout!.Q.at).toEqual([0, 0]);
});
