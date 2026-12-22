/**
 * Ctrl+P prints the drawing: one page per sheet, nothing of the page around.
 * @vitest-environment jsdom
 */
import { act, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { usePrintDrawing } from '../../src/hooks/use-print-drawing';
import { buildPrintPages } from '../../src/lib/print-drawing';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const doc: DiagramFile = {
  version: '1',
  elements: [{ id: 'QF1', kind: 'breaker' }],
  layout: { QF1: { at: [100, 100] } },
};
const sheets: DiagramFile['sheets'] = [
  { id: 's1', paper: 'a4', orientation: 'landscape', at: [0, 0] },
  { id: 's2', paper: 'a3', orientation: 'portrait', at: [2000, 0] },
];

describe('print pages', () => {
  it('makes one page per sheet at its paper size', () => {
    const d = { ...doc, sheets };
    const { css, pages } = buildPrintPages(d, compile(d));
    expect(pages).toHaveLength(2);
    expect(css).toContain('size:297mm 210mm');
    expect(css).toContain('size:297mm 420mm');
  });

  it('fits a drawing without sheets to one page', () => {
    const { css, pages } = buildPrintPages(doc, compile(doc));
    expect(pages).toHaveLength(1);
    expect(css).toMatch(/size:(portrait|landscape)/);
  });
});

describe('usePrintDrawing', () => {
  let root: Root;
  let host: HTMLDivElement;
  function Editor({ size, on = true }: { size: number; on?: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    usePrintDrawing(ref, on);
    return (
      <div
        ref={(el) => {
          ref.current = el;
          if (el) el.getBoundingClientRect = () => ({ width: size, height: size }) as DOMRect;
        }}
      />
    );
  }
  const mount = (size: number, on = true) => {
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
    act(() => root.render(<Editor size={size} on={on} />));
  };
  const printed = () => document.querySelectorAll('.ole-print svg').length;
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  it('puts the drawing in for the print and takes it out after', () => {
    useEditorStore.getState().setDiagram(doc);
    mount(5000);
    window.dispatchEvent(new Event('beforeprint'));
    expect(printed()).toBe(1);
    window.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('.ole-print')).toBeNull();
  });

  it('stays out of it when small, switched off or empty', () => {
    useEditorStore.getState().setDiagram(doc);
    mount(100);
    window.dispatchEvent(new Event('beforeprint'));
    expect(printed()).toBe(0);
    act(() => root.render(<Editor size={5000} on={false} />));
    window.dispatchEvent(new Event('beforeprint'));
    expect(printed()).toBe(0);
    useEditorStore.getState().setDiagram({ version: '1', elements: [] });
    act(() => root.render(<Editor size={5000} />));
    window.dispatchEvent(new Event('beforeprint'));
    expect(printed()).toBe(0);
  });
});
