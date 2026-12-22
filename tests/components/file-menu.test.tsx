/**
 * File menu: `iconOnly` hides the visible label but keeps it as the button's
 * accessible name, so a host toolbar can collapse it on a narrow screen.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { FileMenu } from '../../src/components/FileMenu';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function mount(el: React.ReactElement): HTMLButtonElement {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(el));
  return host.querySelector('button')!;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

describe('FileMenu', () => {
  it('shows its label by default', () => {
    const btn = mount(<FileMenu />);
    expect(btn.textContent).toBe('File');
    expect(btn.getAttribute('aria-label')).toBeNull();
  });

  it('iconOnly keeps the label as the accessible name and tooltip', () => {
    const btn = mount(<FileMenu iconOnly />);
    expect(btn.textContent).toBe('');
    expect(btn.getAttribute('aria-label')).toBe('File');
    expect(btn.getAttribute('title')).toBe('File');
    expect(btn.getAttribute('aria-haspopup')).toBe('menu');
  });

  it('carries its own style scope, so it renders right inside a host toolbar', () => {
    const btn = mount(<FileMenu iconOnly />);
    const scope = btn.closest('.ole-root');
    expect(scope).not.toBeNull();
    expect(scope!.classList.contains('ole-inline')).toBe(true);
    expect(host!.contains(scope)).toBe(true);
  });
});

describe('replacing a drawing', () => {
  const busOnly = {
    version: '1' as const,
    meta: { title: 'Rail' },
    elements: [],
    buses: [{ id: 'b1', layout: { at: [0, 0] as [number, number], span: 200 } }],
  };
  const file = { version: '1', meta: { title: 'File' }, elements: [{ id: 'm1', kind: 'load' }] };
  const title = () => useEditorStore.getState().diagram.meta?.title;
  const item = (text: string) =>
    [...host!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((b) =>
      b.textContent!.includes(text),
    )!;
  const click = async (el: HTMLElement) => {
    await act(async () => {
      el.click();
      await new Promise((r) => setTimeout(r, 20));
    });
  };

  beforeEach(() => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    vi.stubGlobal('showOpenFilePicker', async () => [
      { getFile: async () => ({ name: 'file.json', text: async () => JSON.stringify(file) }) },
    ]);
    useEditorStore.getState().setDiagram(busOnly);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(['New', 'Open'])('%s asks first, even with only a bus drawn', async (name) => {
    const ask = vi.fn(() => false);
    vi.stubGlobal('confirm', ask);
    const btn = mount(<FileMenu />);
    await click(btn);
    await click(item(name));
    expect(ask).toHaveBeenCalledTimes(1);
    expect(title()).toBe('Rail');
  });

  it('lists the replaced drawing and brings it back', async () => {
    vi.stubGlobal('confirm', () => true);
    const btn = mount(<FileMenu />);
    await click(btn);
    await click(item('Open'));
    expect(title()).toBe('File');
    expect(useEditorStore.getState().fileSession?.name).toBe('file.json');
    await click(btn);
    expect(item('Rail').textContent).toContain('Items: 1');
    await click(item('Rail'));
    expect(title()).toBe('Rail');
    expect(useEditorStore.getState().fileSession).toBeNull();
  });

  it('does not ask on an empty canvas', async () => {
    useEditorStore.getState().setDiagram({ version: '1', elements: [] });
    const ask = vi.fn(() => true);
    vi.stubGlobal('confirm', ask);
    const btn = mount(<FileMenu />);
    await click(btn);
    await click(item('New'));
    expect(ask).not.toHaveBeenCalled();
  });

  it.each([
    ['a picture', '\u0089PNG\r\n\u001a\n'],
    ['a DXF', '0\nSECTION\n'],
    ['JSON cut short', '{"version":"1","elements":[{"id":'],
    ['other JSON', '{"name":"x"}'],
    ['null', 'null'],
    ['a damaged drawing', '{"version":"1","elements":[null]}'],
    ['damaged wires', '{"version":"1","elements":[],"wires":[{"id":"w1"}]}'],
  ])('%s: one plain sentence, and the drawing stays', async (_, text) => {
    vi.stubGlobal('showOpenFilePicker', async () => [
      { getFile: async () => ({ name: 'x', text: async () => text }) },
    ]);
    const ask = vi.fn(() => true);
    const say = vi.fn();
    vi.stubGlobal('confirm', ask);
    vi.stubGlobal('alert', say);
    const btn = mount(<FileMenu />);
    await click(btn);
    await click(item('Open'));
    expect(say.mock.calls).toEqual([
      ['Only drawings saved from this editor as .json files can be opened here.'],
    ]);
    expect(ask).not.toHaveBeenCalled();
    expect(title()).toBe('Rail');
  });
});
