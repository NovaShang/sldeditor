/**
 * The bar beside the selection: copy, turn, delete, and the rest behind More;
 * for a wire its colours.
 *
 * @vitest-environment jsdom
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { ContextualToolbar } from '../../src/components/ContextualToolbar';
import { useHostActions } from '../../src/hooks/use-host-actions';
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
    wires: [
      { id: 'w1', ends: ['QF1.t2', 'J1'] },
      { id: 'w2', ends: ['QF2.t2', 'J1'] },
    ],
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
const palette = () => bar().querySelector('[role="menu"]');
const select = (...ids: string[]) => act(() => S().setSelection(ids));

const wire = (id: string) => act(() => S().setSelectedWire(id));

describe('ContextualToolbar', () => {
  it('has four buttons, and the rest behind the last one', () => {
    select('QF1');
    expect(labels()).toEqual(['Duplicate circuit breaker QF1', 'Rotate circuit breaker QF1 by 90°', 'Delete circuit breaker QF1', 'More']);
    click('More');
    const more = host.querySelector('[role="menu"]')!.textContent!;
    for (const name of ['Cut', 'Copy', 'Change type', 'Mirror']) expect(more).toContain(name);
  });

  it('puts "Ask AI" first when the host takes it', () => {
    const asked: string[] = [];
    act(() => useHostActions.setState({ onAskAi: (text) => asked.push(text) }));
    select('QF1');
    const first = bar().querySelector('button')!;
    expect(first.textContent).toBe('Ask AI');
    act(() => first.click());
    // The bar becomes a line to write on.
    const line = host.querySelector<HTMLInputElement>('.ole-say input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(line, ' make it 25 A ');
      line.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => host.querySelector<HTMLElement>('.ole-say button')!.click());
    expect(asked).toEqual(['make it 25 A']);
    expect(labels()).toContain('Delete circuit breaker QF1');
    act(() => useHostActions.setState({ onAskAi: null }));
    expect(bar().textContent).not.toContain('Ask AI');
  });

  it('turns and copies no joint', () => {
    select('J1');
    expect(labels()).toEqual(['Delete junction', 'More']);
  });

  it('says what a button acts on', () => {
    const del = () => labels().find((l) => l!.includes('Delete') || l!.includes('删除'));
    select('QF1', 'QF2', 'J1');
    expect(del()).toBe('Delete 3 components');
    wire('w1');
    expect(del()).toBe('Delete wire');
    act(() => useLocale.getState().setLocale('zh'));
    select('QF1');
    expect(del()).toBe('删除断路器 QF1');
    select('QF1', 'QF2');
    expect(del()).toBe('删除 2 个元件');
  });

  it('paints the selection and closes; one undo takes it back', () => {
    wire('w1');
    click('Colour');
    expect(palette()!.querySelectorAll('button')).toHaveLength(10);
    act(() => palette()!.querySelectorAll('button')[1].click());
    expect(S().diagram.wires![0].color).toBe('red');
    expect(palette()).toBeNull();
    act(() => S().undo());
    expect(S().diagram.wires![0].color).toBeUndefined();
  });

  it('Esc closes the palette first and leaves the selection', () => {
    wire('w1');
    click('Colour');
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void window.dispatchEvent(esc));
    expect(palette()).toBeNull();
    expect(esc.defaultPrevented).toBe(true);
    expect(S().selectedWire).toBe('w1');
  });

  it('another selection starts with the palette closed', () => {
    wire('w1');
    click('Colour');
    expect(palette()).not.toBeNull();
    wire('w2');
    expect(palette()).toBeNull();
  });
});
