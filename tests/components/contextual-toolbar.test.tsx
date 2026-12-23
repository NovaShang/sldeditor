/**
 * The selection toolbar's contents, and its one colour button.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { ContextualToolbar } from '../../src/components/ContextualToolbar';
import { useLocale } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const S = () => useEditorStore.getState();
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  useLocale.getState().setLocale('en');
  S().setDiagram({
    version: '1',
    elements: [
      { id: 'QF1', kind: 'breaker' },
      { id: 'QF2', kind: 'breaker', color: 'red' },
    ],
    junctions: [{ id: 'J1' }],
    layout: { QF1: { at: [0, 0] }, QF2: { at: [100, 0] }, J1: { at: [50, 100] } },
  } as unknown as DiagramFile);
  S().setActiveTool('select');
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() =>
    root.render(
      <ContextMenuHost>
        <ContextualToolbar />
      </ContextMenuHost>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const bar = () => host.querySelector<HTMLElement>('[role="toolbar"]')!;
const labels = () => [...bar().querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
const click = (label: string) =>
  act(() => bar().querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!.click());
const palette = () => bar().querySelector('[role="group"]');
const select = (...ids: string[]) => act(() => S().setSelection(ids));

describe('ContextualToolbar', () => {
  it('has four buttons, with the colours behind one of them', () => {
    select('QF1');
    expect(labels()).toHaveLength(4);
    expect(palette()).toBeNull();
  });

  it('offers a joint nothing but Delete', () => {
    select('J1');
    expect(labels()).toEqual(['Delete']);
  });

  it('paints the selection and closes; one undo takes it back', () => {
    select('QF1');
    const color = bar().querySelector('[aria-haspopup]')!.getAttribute('aria-label')!;
    click(color);
    expect(palette()!.querySelectorAll('button')).toHaveLength(10);
    act(() => palette()!.querySelectorAll('button')[1].click());
    expect(S().diagram.elements[0].color).toBe('red');
    expect(palette()).toBeNull();
    act(() => S().undo());
    expect(S().diagram.elements[0].color).toBeUndefined();
  });

  it('Esc closes the palette first and leaves the selection', () => {
    select('QF1');
    act(() => bar().querySelector<HTMLButtonElement>('[aria-haspopup]')!.click());
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(esc));
    expect(palette()).toBeNull();
    expect(esc.defaultPrevented).toBe(true);
    expect(S().selection).toEqual(['QF1']);
  });

  it('another selection starts with the palette closed', () => {
    select('QF1');
    act(() => bar().querySelector<HTMLButtonElement>('[aria-haspopup]')!.click());
    expect(palette()).not.toBeNull();
    select('QF2');
    expect(palette()).toBeNull();
  });
});
