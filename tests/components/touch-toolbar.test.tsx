/**
 * The shell on a phone: the library asks every time, tools say how to leave
 * them, and what has no cell of its own is in the library.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { FloatingToolbar } from '../../src/components/FloatingToolbar';
import { LibraryPopover } from '../../src/components/LibraryPopover';
import { RightPanel } from '../../src/components/RightPanel';
import { ViewToolbar } from '../../src/components/ViewToolbar';
import { useHostActions } from '../../src/hooks/use-host-actions';
import { usePanels } from '../../src/hooks/use-panels';
import { TierContext } from '../../src/hooks/editor-tier';
import { useLocale } from '../../src/i18n';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

const S = () => useEditorStore.getState();
let host: HTMLDivElement;
let root: Root;

function mount(coarse = true) {
  window.matchMedia = ((q: string) => ({
    matches: coarse && q === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  act(() =>
    root.render(
      <TierContext.Provider value="mini">
        <ContextMenuHost>
          <FloatingToolbar />
          <ViewToolbar />
          <LibraryPopover />
          <RightPanel />
        </ContextMenuHost>
      </TierContext.Provider>,
    ),
  );
}
const btn = (label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.getAttribute('aria-label') === label || b.textContent === label);
const click = (label: string) => act(() => btn(label)!.click());
const cells = () => [...host.querySelectorAll('.ole-tc')].map((c) => c.textContent);
const cell = (name: string) => act(() => [...host.querySelectorAll<HTMLElement>('.ole-tc button')].find((b) => b.textContent === name)!.click());
const library = () => host.querySelector('.ole-lib');
const card = () => host.querySelector('.ole-inspector-peek');
const pick = (kind: string) => act(() => host.querySelector<HTMLElement>(`.ole-lib [data-kind="${kind}"]`)!.click());

beforeEach(() => {
  useLocale.setState({ locale: 'en' });
  S().setDiagram({ version: '1', elements: [], layout: {}, wires: [] });
  S().setActiveTool('pan');
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  act(() => usePanels.setState({ settingsOpen: false, healthOpen: false }));
  host.remove();
});

describe('phone toolbar', () => {
  it('has names without keys or carets, and undo at hand', () => {
    mount();
    expect(cells()).toEqual(['Select', 'Circuit', 'Wire', 'Symbols', 'Notes']);
    expect(host.querySelectorAll('.ole-tc kbd, .ole-tc .ar')).toHaveLength(0);
    expect(btn('Undo')!.disabled).toBe(true);
    act(() => {
      S().addElement('breaker', [0, 0]);
      S().clearSelection();
    });
    click('Undo');
    expect(S().diagram.elements).toHaveLength(0);
    click('Redo');
    expect(S().diagram.elements).toHaveLength(1);
  });

  it('Symbols opens the library every time, what was picked last on top', () => {
    mount();
    cell('Symbols');
    pick('fuse');
    expect(library()).toBeNull();
    click('Done');
    cell('Symbols');
    expect(S().placeKind).toBeNull();
    expect(library()!.textContent).toContain('Recently used');
    expect(library()!.querySelector('[data-kind]')!.getAttribute('data-kind')).toBe('fuse');
  });

  it('the library has the busbar, the junction and the layout', () => {
    mount();
    act(() => void S().addElement('breaker', [0, 0]));
    act(() => S().clearSelection());
    cell('Symbols');
    expect([...library()!.querySelectorAll('section button')].slice(0, 3).map((b) => b.textContent)).toEqual([
      'Busbar',
      'Junction',
      expect.stringMatching(/layout/i),
    ]);
    act(() => library()!.querySelector<HTMLElement>('section button')!.click());
    expect(S().activeTool).toBe('busbar');
  });

  it('keeps the card away while placing', () => {
    mount();
    cell('Symbols');
    pick('breaker');
    act(() => void S().addElement('breaker', [0, 0]));
    expect(S().selection).toHaveLength(1);
    expect(card()).toBeNull();
    click('Done');
    expect(card()).toBeNull();
    act(() => S().setSelection([S().diagram.elements[0].id]));
    // In the toolbar's place, with the actions in its head.
    expect(card()).not.toBeNull();
    expect(host.querySelector('.ole-tbar')).toBeNull();
    for (const a of ['Duplicate', 'Rotate 90°', 'Delete', 'More', 'Undo']) expect(btn(a)).toBeDefined();
  });

  it.each(['circuit', 'wire', 'busbar', 'junction', 'text', 'rect', 'enclosure', 'ellipse', 'line', 'table'] as const)(
    '%s says what is in hand and how to put it down',
    (tool) => {
      mount();
      act(() => S().setActiveTool(tool));
      expect(host.querySelector('.ole-params b')!.textContent).not.toBe('');
      click('Done');
      expect(S().activeTool).toBe('pan');
      expect(host.querySelector('.ole-params')).toBeNull();
    },
  );

  it('Notes opens its group', () => {
    mount();
    cell('Notes');
    act(() => [...host.querySelectorAll<HTMLElement>('[role=menuitem]')].find((m) => m.textContent?.startsWith('Rectangle'))!.click());
    expect(S().activeTool).toBe('rect');
  });

  it('a frame just drawn is there to be named once the tool is put down', () => {
    mount();
    act(() => S().setActiveTool('enclosure'));
    act(() => {
      S().setSelectedAnnotation(S().insertAnnotation({ type: 'enclosure', at: [0, 0], size: [80, 60] } as never));
    });
    expect(card()).toBeNull();
    click('Done');
    expect(card()!.textContent).toContain('Enclosure');
  });

  it('a junction is called one', () => {
    mount();
    act(() => S().setSelection([S().addJunction([0, 0])!]));
    expect(card()!.textContent).toContain('Junction');
  });

  it('a mouse on a narrow window leaves tools with Done as well, and rests on Select', () => {
    mount(false);
    act(() => S().setActiveTool('select'));
    cell('Wire');
    expect(S().activeTool).toBe('wire');
    cell('Select');
    expect(S().activeTool).toBe('select');
  });
});

describe('phone view menu', () => {
  const menu = () => host.querySelector('.ole-eye');

  it('has the views, the settings and what the host adds', () => {
    let ran = 0;
    act(() => useHostActions.setState({ menuItems: [{ id: 'help', label: 'Help me', onSelect: () => ran++ }] as never }));
    mount();
    act(() => host.querySelector<HTMLElement>('[data-view-menu]')!.click());
    expect(menu()!.textContent).toContain('Symbol standard');
    act(() => [...menu()!.querySelectorAll('button')].find((b) => b.textContent === 'Help me')!.click());
    expect(ran).toBe(1);
    expect(menu()).toBeNull();
    act(() => useHostActions.setState({ menuItems: [] }));
  });

  it('a host opens it, and the checks take its place', () => {
    mount();
    act(() => usePanels.getState().setSettingsOpen(true));
    expect(menu()).not.toBeNull();
    act(() => usePanels.getState().setHealthOpen(true));
    expect(menu()).toBeNull();
    act(() => usePanels.getState().setSettingsOpen(true));
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
    expect(usePanels.getState().settingsOpen).toBe(false);
  });
});
