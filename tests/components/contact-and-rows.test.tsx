// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPopover } from '../../src/components/LibraryPopover';
import { busTarget } from '../../src/components/param-edit';
import { TextRow } from '../../src/components/property-fields';
import { LIBRARY } from '../../src/compiler';
import { shownUnit } from '../../src/lib/param-entry';
import { useEditorStore } from '../../src/store';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let box: HTMLDivElement;
beforeEach(() => {
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.restoreAllMocks();
});

it('adding a contact does not open the library; the library key does', async () => {
  useEditorStore.getState().setDiagram({
    version: '1',
    meta: { diagramType: 'circuit' },
    elements: [{ id: 'KM1', kind: 'relay-coil', name: '-KM1' }],
    layout: { KM1: { at: [0, 0] } },
  });
  await act(async () => root.render(<LibraryPopover />));
  await act(async () => useEditorStore.getState().armContact('KM1', 'make-contact'));
  expect(useEditorStore.getState().placeKind).toBe('make-contact');
  expect(box.querySelector('[role=dialog]')).toBeNull();
  await act(async () => useEditorStore.getState().setActiveTool('place', { placeKind: null }));
  expect(box.querySelector('[role=dialog]')).not.toBeNull();
});

it('a supply rail is given in volts, a busbar in kV', () => {
  const unit = (circuit: boolean) => {
    const un = busTarget({ id: 'B1' }, LIBRARY, circuit).fields.find((f) => f.name === 'Un')!;
    return shownUnit(un, 0.024);
  };
  expect(unit(true)).toBe('V');
  expect(unit(false)).toBe('kV');
});

it('a name that wraps gets the height of all its lines', async () => {
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(44);
  await act(async () => root.render(<TextRow label="Name" multiline value="Bay 2 40 A · Type A+RDC-DD" onCommit={() => {}} />));
  expect(box.querySelector('textarea')!.style.height).toBe('44px');
});
