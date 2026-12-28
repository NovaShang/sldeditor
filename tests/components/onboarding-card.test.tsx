/**
 * The quick-start card belongs on a blank canvas: never over a drawing.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mem.size;
      },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
      removeItem: (k: string) => {
        mem.delete(k);
      },
      clear: () => {
        mem.clear();
      },
    } as Storage,
  });
});

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OneLineEditor } from '../../src/OneLineEditor';
import { OnboardingCard } from '../../src/components/OnboardingCard';
import { useOnboarding } from '../../src/hooks/use-onboarding';
import { useEditorStore } from '../../src/store';
import type { DiagramFile } from '../../src/model';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BLANK: DiagramFile = { version: '1', elements: [] };
const DRAWN: DiagramFile = { version: '1', elements: [{ id: 'QF1', kind: 'breaker' }] };
const store = () => useEditorStore.getState();
let container: HTMLDivElement;
let root: Root;
const mount = () => act(async () => root.render(<OnboardingCard />));
const card = () => container.querySelector('[role="dialog"]');

beforeEach(() => {
  localStorage.clear();
  useOnboarding.getState().reset();
  store().setDiagram(BLANK);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe('quick-start card', () => {
  it('shows on a blank canvas and leaves with the first thing drawn', async () => {
    await mount();
    expect(card()).not.toBeNull();
    await act(async () => store().setDiagram(DRAWN));
    expect(card()).toBeNull();
    // It does not come back when that is undone or cleared…
    await act(async () => store().setDiagram(BLANK));
    expect(card()).toBeNull();
    // …but nobody read it either: a later blank visit gets it.
    expect(localStorage.getItem('ole-onboarding-dismissed')).toBeNull();
  });

  it.each([
    ['a bus', { buses: [{ id: 'B1' }] }],
    ['a note', { annotations: [{ id: 'T1', at: [0, 0] as [number, number], text: 'x' }] }],
  ])('does not show over a drawing of only %s', async (_, part) => {
    store().setDiagram({ ...BLANK, ...part });
    await mount();
    expect(card()).toBeNull();
  });

  it('a host can still ask for it over a drawing', async () => {
    store().setDiagram(DRAWN);
    await mount();
    expect(card()).toBeNull();
    await act(async () => useOnboarding.getState().reset());
    expect(card()).not.toBeNull();
    await act(async () => useOnboarding.getState().dismiss());
    expect(card()).toBeNull();
    expect(localStorage.getItem('ole-onboarding-dismissed')).toBe('1');
  });
});

describe('an empty editor', () => {
  it('shows no card until a host asks for one', async () => {
    useOnboarding.setState({ dismissed: false, asked: false });
    await act(async () => root.render(<OneLineEditor />));
    expect(card()).toBeNull();
    await act(async () => useOnboarding.getState().reset());
    expect(card()).not.toBeNull();
    await act(async () => useOnboarding.getState().hide());
    expect(card()).toBeNull();
  });
});
