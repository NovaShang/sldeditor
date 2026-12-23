/**
 * Showing something that lies outside the view.
 *
 * @vitest-environment jsdom
 */
import { afterEach, expect, it, vi } from 'vitest';
import { reveal } from '../../src/canvas/reveal';
import { setViewportApi, type ViewportApi } from '../../src/canvas/viewport-bus';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

/** Like the browser's: its sides are getters, so spreading it gives nothing. */
class Rect {
  constructor(private b: [number, number, number, number]) {}
  get left() { return this.b[0]; }
  get top() { return this.b[1]; }
  get right() { return this.b[2]; }
  get bottom() { return this.b[3]; }
  get width() { return this.b[2] - this.b[0]; }
  get height() { return this.b[3] - this.b[1]; }
}

afterEach(() => setViewportApi(null));

it('slides to the middle of what no panel covers, and stays when it is in view', () => {
  document.body.innerHTML = '<div class="ole-canvas-root"></div><aside style="position:absolute;background:white"></aside>';
  // The outline, over the left part of the canvas.
  document.querySelector('aside')!.getBoundingClientRect = () => new Rect([0, 0, 200, 800]) as unknown as DOMRect;
  const root = document.querySelector('.ole-canvas-root')!;
  root.getBoundingClientRect = () => new Rect([0, 0, 1000, 800]) as unknown as DOMRect;
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  let view = { tx: 0, ty: 0, scale: 1 };
  const set = vi.fn((v: Partial<typeof view>) => void (view = { ...view, ...v }));
  setViewportApi({ getViewport: () => view, setViewport: set } as unknown as ViewportApi);
  useEditorStore.getState().setDiagram({
    version: '1',
    elements: [{ id: 'A', kind: 'fuse' }],
    layout: { A: { at: [5000, 3000] } },
  } as DiagramFile);
  reveal(['A']);
  expect(Math.abs(view.tx + 5000 - 600)).toBeLessThan(5);
  expect(Math.abs(view.ty + 3000 - 400)).toBeLessThan(5);
  reveal(['A']);
  expect(set).toHaveBeenCalledTimes(1);
  vi.unstubAllGlobals();
});
