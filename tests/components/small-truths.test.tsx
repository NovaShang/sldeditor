/**
 * Small things a drawing says about itself: the file is called after the
 * drawing, an empty drawing cannot be exported, a relay's contacts say which
 * sheet they are on, and a hovered pin says which one it is.
 *
 * @vitest-environment jsdom
 */
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ElementHoverLabel } from '../../src/canvas/ElementHoverLabel';
import { publishHoverElement, publishHoverPin, subscribeHoverPin } from '../../src/canvas/hover-bus';
import { CanvasSvg } from '../../src/canvas';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { ExportMenu } from '../../src/components/ExportMenu';
import { PropertyPanel } from '../../src/components/PropertyPanel';
import { saveDiagram } from '../../src/lib/file-io';
import { setFileSaver } from '../../src/lib/file-saver';
import { sheetRect, type DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const mount = (el: ReactElement) => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root!.render(el));
  return host;
};
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = host = null;
  setFileSaver(null);
});
const store = () => useEditorStore.getState();

describe('the saved file', () => {
  it('is named after the drawing, without what a file system refuses', async () => {
    const save = vi.fn();
    setFileSaver(save);
    const named = (title?: string): DiagramFile => ({ version: '1', meta: { title }, elements: [] });
    await saveDiagram(named('Pump 1/2: control'), null);
    await saveDiagram(named(), null);
    await saveDiagram(named('New title'), { name: 'mine.json' });
    expect(save.mock.calls.map((c) => c[1])).toEqual([
      'Pump 1 2 control.json',
      'diagram.json',
      'mine.json',
    ]);
  });
});

describe('the export menu', () => {
  it('is off while nothing is drawn', () => {
    store().setDiagram({ version: '1', elements: [] });
    const btn = mount(<ExportMenu />).querySelector('button')!;
    expect(btn.disabled).toBe(true);
    act(() => store().setDiagram({ version: '1', elements: [{ id: 'QF1', kind: 'breaker' }] }));
    expect(btn.disabled).toBe(false);
  });
});

describe('contacts of a relay', () => {
  it('say which sheet they are on', () => {
    const s1 = { id: 's1', paper: 'a4', orientation: 'landscape', at: [0, 0] } as const;
    const r = sheetRect(s1 as never);
    store().setDiagram({
      version: '1',
      meta: { diagramType: 'circuit' },
      elements: [
        { id: 'K1', kind: 'relay-coil', name: '-K1' },
        { id: 'K1b', kind: 'make-contact', name: '-K1' },
      ],
      layout: { K1: { at: [200, 200] }, K1b: { at: [r.w + 300, 200] } },
      sheets: [s1, { ...s1, id: 's2', at: [r.w + 100, 0] }] as never,
    });
    store().setSelection(['K1']);
    const el = mount(
      <ContextMenuHost>
        <PropertyPanel />
      </ContextMenuHost>,
    );
    expect(el.textContent).toContain('sheet 2/2');
  });
});

describe('the hover tag', () => {
  it('leads with the pin under the cursor', () => {
    vi.useFakeTimers();
    store().setDiagram({
      version: '1',
      elements: [{ id: 'INV1', kind: 'inverter' }],
      layout: { INV1: { at: [0, 0] } },
    });
    mount(<ElementHoverLabel />);
    const ac = store().internal.library.get('inverter')!.terminals.find((t) => t.current === 'ac')!;
    act(() => {
      publishHoverElement('INV1');
      publishHoverPin(`INV1.${ac.id}`);
    });
    act(() => void vi.advanceTimersByTime(1000));
    expect(document.querySelector('[data-pin-name]')?.textContent).toBe('AC side');
    act(() => publishHoverPin(null));
    expect(document.querySelector('[data-pin-name]')).toBeNull();
    act(() => publishHoverElement(null));
    vi.useRealTimers();
  });

  // Outside the wire tool a pin lets the pointer through to the body.
  it('finds the pin from the body around it', () => {
    store().setDiagram({
      version: '1',
      elements: [{ id: 'INV1', kind: 'inverter' }],
      layout: { INV1: { at: [0, 0] } },
    });
    const el = mount(
      <ContextMenuHost>
        <CanvasSvg />
      </ContextMenuHost>,
    );
    el.querySelectorAll('.ole-terminal').forEach((c) => {
      const x = c.getAttribute('data-terminal-id') === 'INV1.t_ac' ? 100 : 200;
      c.getBoundingClientRect = () => ({ left: x, top: 100, width: 6, height: 6 }) as DOMRect;
    });
    const seen: (string | null)[] = [];
    const off = subscribeHoverPin((r) => seen.push(r));
    const body = el.querySelector('.ole-element[data-element-id="INV1"]')!;
    const move = (x: number) =>
      body.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: 106 }));
    move(105);
    move(150);
    off();
    expect(seen).toEqual(['INV1.t_ac', null]);
  });
});
