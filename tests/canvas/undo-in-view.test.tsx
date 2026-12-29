/**
 * An undo that leaves an empty screen brings the drawing back; one that does
 * not, never moves the view. And two things a frame has like any device: the
 * menu on its grips, Cut and Copy.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { throughGrip } from '../../src/canvas/hit-test';
import { sheetInView } from '../../src/canvas/sheet-nav';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { RightPanel } from '../../src/components/RightPanel';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { TierContext } from '../../src/hooks/editor-tier';
import { useLocale } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';
import { OneLineEditor } from '../../src/OneLineEditor';
import { startAdding } from '../../src/components/shell/add-circuit';
import { useEditorStore } from '../../src/store';
import { full } from '../lib/full-sheet';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIAGRAM: DiagramFile = {
  version: '1',
  elements: [{ id: 'A', kind: 'breaker' }],
  layout: { A: { at: [0, 0] } },
  annotations: [{ id: 'e', type: 'enclosure', at: [-50, -50], size: [100, 100] }],
  wires: [],
};
const S = () => useEditorStore.getState();
const view = () => getViewportApi()!.getViewport();
const real = Element.prototype.getBoundingClientRect;
let box: HTMLDivElement;
let root: Root;

/** jsdom has no layout: what is drawn stands where the model has it. */
function rectOf(this: Element): DOMRect {
  if (this.classList.contains('ole-canvas-root')) return new DOMRect(0, 0, 800, 600);
  const id = this.getAttribute('data-element-id') ?? this.getAttribute('data-annotation-id');
  if (!id || !this.closest('.ole-viewport')) return new DOMRect(0, 0, 0, 0);
  const at = S().diagram.layout?.[id]?.at;
  const ann = S().diagram.annotations?.find((a) => a.id === id);
  const [x, y, w, h] = at ? [at[0] - 10, at[1] - 20, 20, 40] : ann && 'size' in ann ? [...ann.at, ...ann.size!] : [0, 0, 0, 0];
  const v = view();
  return new DOMRect(v.tx + x * v.scale, v.ty + y * v.scale, w * v.scale, h * v.scale);
}

const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 450))));

beforeEach(async () => {
  globalThis.DOMRect ??= class {
    constructor(public x = 0, public y = 0, public width = 0, public height = 0) {}
    get left() { return this.x; }
    get top() { return this.y; }
    get right() { return this.x + this.width; }
    get bottom() { return this.y + this.height; }
  } as unknown as typeof DOMRect;
  Element.prototype.getBoundingClientRect = rectOf;
  // No slide: jsdom's frames and its clock count from different moments.
  window.matchMedia = ((q: string) => ({
    matches: q.includes('reduce'),
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  useLocale.setState({ locale: 'en' });
  S().setDiagram(structuredClone(DIAGRAM));
  S().setActiveTool('select');
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  Element.prototype.getBoundingClientRect = real;
});

describe('undo and redo', () => {
  beforeEach(async () => {
    await act(async () => root.render(<OneLineEditor />));
    await settle();
  });
  const look = (x: number, y: number) =>
    act(async () => getViewportApi()!.setViewport({ scale: 1, tx: 400 - x, ty: 300 - y }));
  const sees = (x: number, y: number) => {
    const v = view();
    const [sx, sy] = [v.tx + x * v.scale, v.ty + y * v.scale];
    return sx > 0 && sx < 800 && sy > 0 && sy < 600;
  };

  it('brings the drawing back when the copy one was at is gone, and the copy on redo', async () => {
    await act(async () => S().addElement('breaker', [5000, 5000]));
    await look(5000, 5000);
    await act(async () => S().undo());
    await settle();
    expect(sees(0, 0)).toBe(true);
    // Looking at nothing: the redo shows what it did, at the zoom one has.
    await look(-9000, 0);
    await act(async () => S().redo());
    await settle();
    expect(sees(5000, 5000)).toBe(true);
    expect(view().scale).toBe(1);
  });

  it('never moves the view while anything is to be seen', async () => {
    await act(async () => S().addElement('breaker', [5000, 5000]));
    await look(380, 0);
    const was = view();
    await act(async () => S().undo());
    await settle();
    expect(view()).toEqual(was);
    await act(async () => S().redo());
    await settle();
    expect(view()).toEqual(was);
  });

  it('leaves every other change alone, also in the empty', async () => {
    await look(9000, 9000);
    const was = view();
    await act(async () => S().addElement('breaker', [100, 0]));
    await settle();
    expect(view()).toEqual(was);
  });

  it('a press on a grip means the frame it belongs to', async () => {
    await act(async () => S().setSelectedAnnotation('e'));
    const grip = box.querySelector('.ole-annotation-handle')!;
    expect((throughGrip(grip) as Element).getAttribute('data-annotation-id')).toBe('e');
    const canvas = box.querySelector('.ole-canvas-root')!;
    expect(throughGrip(canvas)).toBe(canvas);
    await act(async () => {
      grip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
    });
    const menu = [...document.querySelectorAll('[role=menuitem]')].map((m) => m.textContent);
    expect(menu.join()).toContain('Cut');
    expect(menu.join()).not.toContain('Select all');
  });
});

describe('a circuit that went on on a new sheet', () => {
  const start = async () => {
    await act(async () => S().setDiagram(full()));
    await act(async () => root.render(<OneLineEditor />));
    await settle();
    await act(async () => getViewportApi()!.setViewport({ scale: 0.6, tx: 40, ty: 60 }));
    const was = view();
    await act(async () => startAdding('B1'));
    await settle();
    await act(async () => [...box.querySelectorAll('button')].find((b) => b.textContent === 'Continue on a new sheet')!.click());
    await settle();
    return was;
  };
  it('undone, the view is where it was asked for', async () => {
    const was = await start();
    expect(sheetInView()).toBe(2);
    await act(async () => S().undo());
    await settle();
    expect(S().diagram.sheets).toHaveLength(2);
    expect(view()).toEqual(was);
    expect(sheetInView()).toBe(0);
  });
  it('gone elsewhere since, it stays there', async () => {
    await start();
    await act(async () => getViewportApi()!.setViewport({ scale: 0.8, tx: 100, ty: 100 }));
    const now = view();
    await act(async () => S().undo());
    await settle();
    expect(view()).toEqual(now);
  });
});

it('a phone offers Cut and Copy for a frame alone', async () => {
  await act(async () =>
    root.render(
      <TierContext.Provider value="mini">
        <ContextMenuHost>
          <RightPanel />
        </ContextMenuHost>
      </TierContext.Provider>,
    ),
  );
  await act(async () => S().setSelectedAnnotation('e'));
  await act(async () => box.querySelector<HTMLElement>('[aria-label="More"]')!.click());
  const item = (name: string) => [...box.querySelectorAll<HTMLElement>('[role=menuitem]')].find((m) => m.textContent?.startsWith(name));
  expect(item('Cut')).toBeDefined();
  await act(async () => item('Copy')!.click());
  expect(S().clipboard?.annotations).toHaveLength(1);
});
