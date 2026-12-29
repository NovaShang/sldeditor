/**
 * The bar beside the selection while the view moves: never over a panel, and
 * not held on top of what it is about.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setViewportApi } from '../../src/canvas';
import type { ViewportApi } from '../../src/canvas/useViewport';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { ContextualToolbar } from '../../src/components/ContextualToolbar';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const S = () => useEditorStore.getState();
const view = { tx: 300, ty: 300, scale: 1 };
let host: HTMLDivElement;
let root: Root;

const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;

/** A chat panel from x = 700 on. */
const PANEL = rect(700, 0, 300, 700);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout'] });
  Object.assign(view, { tx: 300, ty: 300, scale: 1 });
  Object.assign(window, { innerWidth: 1000, innerHeight: 700 });
  setViewportApi({ getViewport: () => view } as unknown as ViewportApi);
  host = document.body.appendChild(document.createElement('div'));
  const canvas = host.appendChild(document.createElement('div'));
  canvas.className = 'ole-canvas-root';
  canvas.getBoundingClientRect = () => rect(0, 0, 1000, 700);
  const panel = host.appendChild(document.createElement('div'));
  panel.style.cssText = 'position:absolute;background-color:rgb(255,255,255)';
  panel.getBoundingClientRect = () => PANEL;
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 160 });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 34 });
  root = createRoot(host.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setViewportApi(null);
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
  Reflect.deleteProperty(HTMLElement.prototype, 'offsetHeight');
  vi.useRealTimers();
});

const bar = () => host.querySelector<HTMLElement>('[role="toolbar"]')!;
const shows = () => bar().style.display !== 'none' && bar().style.visibility !== 'hidden';
const box = () => {
  const [x, y] = /translate3d\((-?\d+)px, (-?\d+)px/.exec(bar().style.transform)!.slice(1).map(Number);
  const [w, h] = [160, 34];
  return { left: x, right: x + w, top: y, bottom: y + h };
};
const frames = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

describe.each(['single-line', 'circuit'])('the bar on a %s drawing', (type) => {
  beforeEach(() => {
    S().setDiagram({
      version: '1',
      meta: type === 'circuit' ? { diagramType: 'circuit' } : {},
      elements: [{ id: 'F1', kind: 'fuse' }],
      layout: { F1: { at: [100, 0] } },
    } as unknown as DiagramFile);
    S().setActiveTool('select');
    act(() => root.render(<ContextMenuHost><ContextualToolbar /></ContextMenuHost>));
    act(() => S().setSelection(['F1']));
    frames(300);
  });

  it('is out of sight while the view would carry it over a panel, and back at rest', () => {
    expect(shows()).toBe(true);
    const seen: boolean[] = [];
    for (let i = 0; i < 26; i++) {
      view.tx += 10;
      frames(20);
      seen.push(shows());
      if (shows()) expect(box().right).toBeLessThanOrEqual(PANEL.left);
    }
    // It goes along until it gets there.
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
    frames(400);
    expect(shows()).toBe(true);
    expect(box().right).toBeLessThanOrEqual(PANEL.left);
  });

  /** A mouse press, as the browser sends it: `detail` counts clicks. */
  const mouse = (type: string, x: number, y: number, on: Element) => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: type === 'click' ? 1 : 0 });
    act(() => void on.dispatchEvent(e));
    return e;
  };
  const canvas = () => host.querySelector('.ole-canvas-root')!;
  const bin = () => bar().querySelector<HTMLElement>('button[aria-label^="Delete"]')!;
  const press = (x: number, y: number) => {
    mouse('pointerdown', x, y, bin());
    mouse('click', x, y, bin());
  };
  const there = () => S().diagram.elements.length;

  it('takes no press right after it shows up', () => {
    act(() => S().setSelection([]));
    act(() => S().setSelection(['F1']));
    frames(100);
    press(500, 100);
    expect(there()).toBe(1);
    frames(300);
    press(500, 100);
    expect(there()).toBe(0);
  });

  it('takes no second press of a double click', () => {
    frames(1000);
    mouse('pointerdown', 400, 300, canvas());
    frames(100);
    press(403, 301);
    expect(there()).toBe(1);
  });

  it('nor does a card that came up there', () => {
    const card = host.appendChild(document.createElement('button'));
    let presses = 0;
    card.addEventListener('click', () => presses++);
    const twice = () => {
      mouse('pointerdown', 401, 300, card);
      mouse('click', 401, 300, card);
    };
    mouse('pointerdown', 400, 300, canvas());
    frames(100);
    twice();
    expect(presses).toBe(0);
    frames(600);
    twice();
    expect(presses).toBe(1);
  });

  it('answers the keyboard at once', () => {
    act(() => S().setSelection([]));
    act(() => S().setSelection(['F1']));
    act(() => bin().click());
    expect(there()).toBe(0);
  });

  it('does not come up under the pointer', () => {
    const at = box();
    const [x, y] = [(at.left + at.right) / 2, (at.top + at.bottom) / 2];
    act(() => S().setSelection([]));
    mouse('pointermove', x, y, canvas());
    act(() => S().setSelection(['F1']));
    frames(100);
    const now = box();
    expect(x > now.left && x < now.right && y > now.top && y < now.bottom).toBe(false);
  });

  it('stays under the pointer, unless it lies on what it is about', () => {
    const before = box();
    act(() => void bar().dispatchEvent(new Event('pointerenter')));
    act(() => S().dispatch((d) => ({ ...d, layout: { F1: { at: [104, 0] } } })));
    frames(100);
    expect(box()).toEqual(before);
    // Moved to where the bar is.
    const to: [number, number] = [(before.left + before.right) / 2 - view.tx, (before.top + before.bottom) / 2 - view.ty];
    act(() => S().dispatch((d) => ({ ...d, layout: { F1: { at: to } } })));
    frames(100);
    expect(box()).not.toEqual(before);
  });
});
