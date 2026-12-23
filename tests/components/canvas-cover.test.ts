/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { boxesOverCanvas } from '../../src/components/canvas-cover';
import {
  placeContextualToolbar,
  spotRect,
  WEIGHT,
} from '../../src/components/contextual-toolbar-place';

/** `data-r="left,top,right,bottom"` is what an element measures. */
function page(html: string): Element {
  document.body.innerHTML = html;
  for (const el of document.querySelectorAll<HTMLElement>('[data-r]')) {
    const [left, top, right, bottom] = el.dataset.r!.split(',').map(Number);
    el.getBoundingClientRect = () =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
  }
  return document.querySelector('#canvas')!;
}
const lefts = (canvas: Element, except: Element | null = null) =>
  boxesOverCanvas(canvas, except).map((b) => b.left);

afterEach(() => {
  document.body.innerHTML = '';
});

const CANVAS = '<div id="canvas" style="position:absolute" data-r="0,0,1000,800"></div>';
const BAR = 'position:absolute;background:#fff';

describe('boxesOverCanvas', () => {
  it('finds bars of the host page that declare nothing', () => {
    const canvas = page(`
      <main>
        <section><div>${CANVAS}<div style="${BAR}" data-r="1,700,90,790"></div></div></section>
        <header style="${BAR};z-index:40" data-r="2,10,500,50"></header>
        <div style="position:absolute" data-r="0,0,1000,800">
          <div style="${BAR};pointer-events:none" data-r="3,60,400,120"></div>
        </div>
      </main>
      <div style="position:fixed;background:#fff" data-r="4,0,1000,800"></div>`);
    expect(lefts(canvas).sort()).toEqual([1, 2, 3, 4]);
  });

  it('leaves out what is behind, beside, hidden, a tooltip, or paints nothing', () => {
    const canvas = page(`
      <div style="${BAR}" data-r="1,0,1000,800"></div>
      ${CANVAS}
      <div style="${BAR};z-index:-1" data-r="2,0,1000,800"></div>
      <div style="${BAR}" data-r="1000,0,1300,800"></div>
      <div style="${BAR};display:none" data-r="4,0,100,100"></div>
      <div style="${BAR};visibility:hidden" data-r="5,0,100,100"></div>
      <div class="ole-portal"><div style="${BAR}" data-r="6,0,100,100"></div></div>
      <div style="position:absolute" data-r="7,0,1000,800"></div>
      <div id="self" style="${BAR}" data-r="8,0,100,100"></div>`);
    expect(lefts(canvas, document.querySelector('#self'))).toEqual([]);
  });
});

describe('placeContextualToolbar between panels', () => {
  const area = { left: 0, top: 0, right: 1000, bottom: 800 };
  const size = { long: 140, short: 38 };

  it('finds the one free corner when every side of the selection is taken', () => {
    const box = { left: 100, right: 130, top: 60, bottom: 120 };
    const panels = [
      { left: 0, right: 1000, top: 0, bottom: 500, weight: WEIGHT.chrome },
      { left: 0, right: 800, top: 500, bottom: 800, weight: WEIGHT.chrome },
    ];
    const r = spotRect(placeContextualToolbar(box, size, area, panels), box, size, area);
    expect(r.left).toBeGreaterThanOrEqual(800);
    expect(r.top).toBeGreaterThanOrEqual(500);
    expect(r.right).toBeLessThanOrEqual(1000);
    expect(r.bottom).toBeLessThanOrEqual(800);
  });

  it('rather covers the selection than goes under a panel', () => {
    const box = { left: 0, right: 1000, top: 200, bottom: 800 };
    const panel = { left: 0, right: 1000, top: 0, bottom: 200, weight: WEIGHT.chrome };
    const r = spotRect(placeContextualToolbar(box, size, area, [panel]), box, size, area);
    expect(r.top).toBeGreaterThanOrEqual(200);
  });
});
