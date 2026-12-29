/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  createCoverReader,
  scanCanvasCover,
  watchCanvasCover,
} from '../../src/components/canvas-cover';
import { placePalette, type PalettePlace } from '../../src/components/color-palette-place';
import {
  placeContextualToolbar,
  spotRect,
  WEIGHT,
  type ScreenBox,
  type ToolbarSide,
} from '../../src/components/contextual-toolbar-place';

/** `data-r="left,top,right,bottom"` is what an element measures. */
function measured(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-r]')) {
    const [left, top, right, bottom] = el.dataset.r!.split(',').map(Number);
    el.getBoundingClientRect = () =>
      ({ left, top, right, bottom, width: right - left, height: bottom - top }) as DOMRect;
  }
}
function page(html: string): Element {
  document.body.innerHTML = html;
  measured(document);
  return document.querySelector('#canvas')!;
}
const lefts = (canvas: Element, except: Element | null = null) =>
  scanCanvasCover(canvas, except).covers.map((b) => b.left);

afterEach(() => {
  document.body.innerHTML = '';
});

const CANVAS = '<div id="canvas" style="position:absolute" data-r="0,0,1000,800"></div>';
const BAR = 'position:absolute;background:#fff';

describe('scanCanvasCover', () => {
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

describe('popups and dialogs', () => {
  it('takes a popup that sticks out of a painted bar, not what is inside it', () => {
    const canvas = page(`${CANVAS}
      <div style="${BAR}" data-r="700,750,990,790">
        <button style="background:#eee" data-r="710,755,740,785"></button>
        <div style="position:relative" data-r="940,755,980,785">
          <div style="${BAR}" data-r="730,600,980,745"><p data-r="740,610,970,640">Text</p></div>
        </div>
      </div>
      <div style="${BAR};overflow:hidden" data-r="10,100,200,700">
        <div style="${BAR}" data-r="20,0,190,2000"></div>
      </div>`);
    expect(lefts(canvas)).toEqual([700, 730, 10]);
  });

  const DIALOG = (o: string) => `
    <div id="back" style="position:fixed;background:#0001;opacity:${o}" data-r="0,0,1000,800"></div>
    <div id="pop" style="position:fixed;background:#fff" data-r="300,300,700,500"></div>`;

  it('keeps the cover while a dialog is open and until its last part is gone', () => {
    const panel = `<div style="${BAR}" data-r="5,0,100,800"></div>`;
    const read = createCoverReader();
    const canvas = page(CANVAS + panel);
    expect(read(canvas, null, 0).covers.map((c) => c.left)).toEqual([5]);
    const host = document.createElement('div');
    document.body.append(host);
    const fresh = document.createElement('div');
    fresh.innerHTML = DIALOG('0');
    measured(fresh);
    host.append(...fresh.children);
    const seen = (now: number) => {
      const r = read(canvas, null, now);
      return [r.covers.map((c) => c.left), r.leaving];
    };
    expect(seen(10)).toEqual([[5], false]);
    document.querySelector<HTMLElement>('#back')!.style.opacity = '1';
    expect(seen(20)).toEqual([[5], false]);
    document.querySelector('#back')!.remove();
    expect(seen(30)).toEqual([[5], true]);
    document.querySelector('#pop')!.remove();
    expect(seen(40)).toEqual([[5], false]);
  });

  it('counts what stays after the dialog', () => {
    const read = createCoverReader();
    const canvas = page(CANVAS + DIALOG('1'));
    expect(read(canvas, null, 0).covers).toEqual([]);
    document.querySelector('#back')!.remove();
    expect(read(canvas, null, 100).leaving).toBe(true);
    expect(read(canvas, null, 600).covers.map((c) => c.left)).toEqual([300]);
  });

  it('reports changes of the page, not of the canvas or the toolbar', async () => {
    const canvas = page(`${CANVAS}<div id="bar"></div><div id="panel"><p></p></div>`);
    const bar = document.querySelector<HTMLElement>('#bar')!;
    let calls = 0;
    const watch = watchCanvasCover(canvas, bar, () => calls++);
    const after = async (change: () => void) => {
      calls = 0;
      change();
      await Promise.resolve();
      return calls;
    };
    expect(await after(() => canvas.append(document.createElement('i')))).toBe(0);
    expect(await after(() => (bar.style.transform = 'none'))).toBe(0);
    expect(await after(() => (document.querySelector('p')!.className = 'x'))).toBe(1);
    const late = document.createElement('div');
    expect(await after(() => document.body.append(late))).toBe(1);
    // A panel that came later is watched too.
    expect(await after(() => (late.style.width = '10px'))).toBe(1);
    const tip = document.createElement('div');
    tip.className = 'ole-portal';
    expect(await after(() => document.body.append(tip))).toBe(0);
    watch.stop();
    expect(await after(() => late.remove())).toBe(0);
  });
});

describe('placePalette', () => {
  const area = { left: 0, top: 0, right: 1000, bottom: 800 };
  const size = { width: 160, height: 66 };
  const rect = (left: number, top: number, w: number, h: number) => ({
    left,
    top,
    right: left + w,
    bottom: top + h,
  });
  const put = (bar: ScreenBox, covers: ScreenBox[], away: ToolbarSide, cur?: PalettePlace) => {
    const button = rect(bar.left + 60, bar.top + 5, 28, 28);
    const p = placePalette(bar, button, size, area, covers, away, cur);
    return rect(bar.left + p.dx, bar.top + p.dy, size.width, size.height);
  };
  const apart = (a: ScreenBox, b: ScreenBox) =>
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

  it('opens on the side away from the selection', () => {
    expect(put(rect(400, 300, 140, 38), [], 'top').bottom).toBe(294);
    expect(put(rect(400, 300, 140, 38), [], 'bottom').top).toBe(344);
  });

  it('slides along the toolbar from under a panel', () => {
    const help = rect(480, 200, 400, 98);
    const bar = rect(400, 300, 140, 38);
    const below = rect(0, 340, 1000, 200);
    const p = put(bar, [help, below], 'top');
    for (const c of [help, below, bar]) expect(apart(p, c)).toBe(true);
    expect(p.bottom).toBe(294);
  });

  it('finds the free corner when every side is taken', () => {
    const bar = rect(400, 300, 140, 38);
    const covers = [
      rect(0, 100, 1000, 198),
      rect(0, 340, 1000, 300),
      rect(0, 290, 398, 60),
      rect(542, 290, 458, 60),
    ];
    const p = put(bar, covers, 'top');
    for (const c of [...covers, bar]) expect(apart(p, c)).toBe(true);
    expect(p.left).toBeGreaterThanOrEqual(0);
    expect(p.bottom).toBeLessThanOrEqual(800);
  });

  it('stays where it is while all of it can be reached', () => {
    const bar = rect(400, 300, 140, 38);
    expect(put(bar, [], 'top', { dx: 0, dy: 44 }).top).toBe(344);
    expect(put(bar, [rect(300, 350, 300, 50)], 'top', { dx: 0, dy: 44 }).bottom).toBe(294);
  });
});

describe('placeContextualToolbar between panels', () => {
  const area = { left: 0, top: 0, right: 1000, bottom: 800 };
  const size = { width: 140, height: 38 };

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
