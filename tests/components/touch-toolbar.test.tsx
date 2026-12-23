/**
 * The phone's bottom bar: Place always asks what to place, drawing tools say
 * how to leave them, and Undo is on the screen.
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
import { ViewSheet } from '../../src/components/ViewToolbar';
import { usePanels } from '../../src/hooks/use-panels';
import { BottomBarContext } from '../../src/hooks/bottom-bar';
import { TierContext } from '../../src/hooks/editor-tier';
import { useLocale } from '../../src/i18n';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

const S = () => useEditorStore.getState();
let host: HTMLDivElement;
let root: Root;

function mount(coarse: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: coarse && q === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  act(() =>
    root.render(
      <TierContext.Provider value="mini">
        <BottomBarContext.Provider
          value={{ mode: 'dense', width: 360, widths: {}, report: () => {} }}
        >
          <ContextMenuHost>
            <FloatingToolbar />
            <ViewSheet />
            <LibraryPopover />
            <RightPanel />
          </ContextMenuHost>
        </BottomBarContext.Provider>
      </TierContext.Provider>,
    ),
  );
}
const btn = (label: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.getAttribute('aria-label') === label || b.textContent === label,
  );
const click = (label: string) => act(() => btn(label)!.click());
const library = () => host.querySelector('[role="dialog"]');
const pick = (kind: string) =>
  act(() => host.querySelector<HTMLElement>(`[data-kind="${kind}"]`)!.click());

beforeEach(() => {
  useLocale.setState({ locale: 'en' });
  S().setDiagram({ version: '1', elements: [], layout: {}, wires: [] });
  S().setActiveTool('pan');
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('phone bottom bar', () => {
  it('Place opens the library every time', () => {
    mount(true);
    click('Place');
    pick('breaker');
    expect(library()).toBeNull();
    click('Done');
    click('Place');
    expect(library()).not.toBeNull();
    expect(S().placeKind).toBeNull();
    pick('fuse');
    click('Change component');
    expect(library()).not.toBeNull();
  });

  it('keeps library and properties away while placing', () => {
    mount(true);
    click('Place');
    pick('breaker');
    act(() => {
      S().addElement('breaker', [0, 0]);
    });
    expect(S().selection).toHaveLength(1);
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    expect(library()).toBeNull();
    expect(host.querySelector('.ole-inspector-peek')).toBeNull();
    click('Done');
    expect(host.querySelector('.ole-inspector-peek')).toBeNull();
    act(() => S().setSelection([S().diagram.elements[0].id]));
    // One line, and only a tap on it opens the fields.
    expect(host.querySelector('.ole-inspector-peek')).not.toBeNull();
    expect(host.querySelector('.ole-inspector-sheet')).toBeNull();
    act(() => host.querySelector<HTMLElement>('.ole-inspector-peek button')!.click());
    expect(host.querySelector('.ole-inspector-peek')).toBeNull();
    expect(host.querySelector('.ole-inspector-sheet')).not.toBeNull();
  });

  it('offers what was placed last again on top of the picker', () => {
    mount(true);
    click('Place');
    pick('fuse');
    click('Change component');
    const kinds = [...host.querySelectorAll('[data-kind]')].map((e) => e.getAttribute('data-kind'));
    expect(kinds[0]).toBe('fuse');
    expect(library()!.textContent).toContain('Recently used');
  });

  it.each(['busbar', 'junction', 'text', 'rect', 'enclosure', 'ellipse', 'line', 'table'] as const)(
    '%s says what is in hand and how to put it down',
    (tool) => {
      mount(true);
      act(() => S().setActiveTool(tool));
      expect(btn('Done')).toBeDefined();
      click('Done');
      expect(S().activeTool).toBe('pan');
    },
  );

  it('a frame just drawn is there to be named once the tool is put down', () => {
    mount(true);
    act(() => S().setActiveTool('enclosure'));
    act(() => {
      S().setSelectedAnnotation(S().insertAnnotation({ type: 'enclosure', at: [0, 0], size: [80, 60] } as never));
    });
    expect(host.querySelector('.ole-inspector-peek')).toBeNull();
    click('Done');
    expect(host.querySelector('.ole-inspector-peek')!.textContent).toContain('Enclosure');
  });

  it('a junction is called one', () => {
    mount(true);
    act(() => S().setSelection([S().addJunction([0, 0])!]));
    expect(host.querySelector('.ole-inspector-peek')!.textContent).toContain('Junction');
  });

  it('a host opens the drawing settings in the View sheet, over the checks too', () => {
    mount(true);
    act(() => usePanels.getState().setHealthOpen(true));
    act(() => usePanels.getState().setSettingsOpen(true));
    const sheet = () => host.querySelector('.ole-view-sheet');
    expect(sheet()!.textContent).toContain('Symbol standard');
    act(() => usePanels.getState().setHealthOpen(true));
    expect(sheet()!.textContent).not.toContain('Symbol standard');
    act(() => usePanels.getState().setSettingsOpen(true));
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(sheet()).toBeNull();
    expect(usePanels.getState().settingsOpen).toBe(false);
  });

  it('undo and redo are one tap away', () => {
    mount(true);
    expect(btn('Undo')).toBeUndefined();
    act(() => {
      S().addElement('breaker', [0, 0]);
      S().clearSelection();
    });
    click('Undo');
    expect(S().diagram.elements).toHaveLength(0);
    click('Redo');
    expect(S().diagram.elements).toHaveLength(1);
  });

  it('More and View do not share an icon', () => {
    mount(true);
    expect(btn('More')!.querySelector('svg')!.innerHTML).not.toBe(
      btn('View')!.querySelector('svg')!.innerHTML,
    );
  });

  it('a mouse gets none of this', () => {
    mount(false);
    act(() => {
      S().addElement('breaker', [0, 0]);
      S().clearSelection();
      S().setActiveTool('wire');
    });
    expect(btn('Undo')).toBeUndefined();
    expect(btn('Done')).toBeUndefined();
    act(() => S().setActiveTool('place', { placeKind: 'fuse' }));
    act(() => S().setActiveTool('pan'));
    click('Place');
    expect(S().placeKind).toBe('fuse');
  });
});
