/**
 * The settings card: which parts it has for which drawing, that a sheet or its
 * title block opens it at its own part, one card at a time; and the paper
 * choice for one more sheet.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useWheelDevice } from '../../src/canvas/wheel-device';
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { AddSheet, nextPaper } from '../../src/components/AddSheet';
import { RightPanel } from '../../src/components/RightPanel';
import { openSettings } from '../../src/components/settings/open';
import { useNotice } from '../../src/hooks/use-notice';
import { useLocale } from '../../src/i18n';
import type { DiagramFile, SheetFrame } from '../../src/model';
import { sheetFrame } from '../../src/model/sheet';
import { useEditorStore } from '../../src/store';
import { useCardOverride } from '../../src/store/card-override';
import { useSettingsGoal } from '../../src/store/settings-goal';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const st = () => useEditorStore.getState();
const sheet = (id: string, more: Partial<SheetFrame> = {}): SheetFrame => ({ id, paper: 'a4', orientation: 'landscape', at: [0, 0], ...more }) as SheetFrame;
const drawing = (more: Partial<DiagramFile> = {}): DiagramFile => ({ version: '1', elements: [{ id: 'Q1', kind: 'breaker' }], ...more });
const button = (name: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === name || b.getAttribute('aria-label') === name);
const press = (name: string) => act(() => button(name)!.click());
const row = (name: string) => host.querySelector(`[role="group"][aria-label="${name}"]`);
const parts = () => [...host.querySelectorAll('.ole-set section')].map((s) => s.querySelector('h3')?.textContent ?? '');
const card = () => useCardOverride.getState().card?.id;

beforeEach(() => {
  useLocale.setState({ locale: 'en' });
  useCardOverride.getState().close();
  useWheelDevice.setState({ choice: 'auto', trackpad: false });
  st().setReadOnly(false);
  st().clearSelection();
  st().setDiagram(drawing());
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = () => act(() => root.render(<ContextMenuHost><RightPanel /></ContextMenuHost>));

describe('the settings card', () => {
  it('has no sheet and no title block without a sheet', () => {
    show();
    act(openSettings);
    expect(parts()).toEqual(['', 'Display']);
  });

  it('has the sheet in view and the title block with one', () => {
    st().setDiagram(drawing({ sheets: [sheet('S1')] }));
    show();
    act(openSettings);
    expect(parts()).toEqual(['', 'Sheet 1', 'Title block', 'Display']);
  });

  it('is only how it is looked at where nothing can be changed, without the check marks', () => {
    st().setDiagram(drawing({ sheets: [sheet('S1')] }));
    st().setReadOnly(true);
    show();
    act(openSettings);
    expect(parts()).toEqual(['Display']);
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(1);
  });

  it('asks for the contact index in a circuit diagram only', () => {
    st().setDiagram(drawing({ elements: [] }));
    show();
    act(openSettings);
    const before = host.querySelectorAll('[role="switch"]').length;
    act(() => void st().setDiagramType('circuit'));
    expect(host.querySelectorAll('[role="switch"]').length).toBe(before + 1);
  });

  it('gives way to the card of what is selected, and takes its place', () => {
    show();
    act(openSettings);
    act(() => st().setSelection(['Q1']));
    expect(card()).toBeUndefined();
    act(openSettings);
    expect(st().selection).toEqual([]);
    expect(host.querySelectorAll('.ole-card')).toHaveLength(1);
    expect(host.querySelector('.ole-set')).not.toBeNull();
  });

  it('opens for a sheet that is selected, at the part that was pressed', () => {
    st().setDiagram(drawing({ sheets: [sheet('S1'), sheet('S2', { at: [2000, 0] })] }));
    show();
    act(() => {
      useSettingsGoal.getState().ask('title');
      st().setSelectedSheet('S2');
    });
    expect(parts()).toEqual(['', 'Sheet 2', 'Title block', 'Display']);
    expect(useSettingsGoal.getState().part).toBeNull();
  });

  it('pressing what is set already is no edit, and opening it is none', () => {
    show();
    const before = st().diagram;
    act(openSettings);
    act(() => row('Symbol standard')!.querySelector<HTMLButtonElement>('[aria-pressed="true"]')!.click());
    expect(st().diagram).toBe(before);
  });

  it('shows what the wheel does now, and keeps what is picked', () => {
    useWheelDevice.setState({ choice: 'auto', trackpad: true });
    show();
    act(openSettings);
    const [zoom, move] = [...row('Mouse wheel')!.querySelectorAll('button')];
    expect(move!.getAttribute('aria-pressed')).toBe('true');
    // Also what it does already: from then on it is no guess.
    act(() => move!.click());
    expect(useWheelDevice.getState().choice).toBe('pan');
    act(() => zoom!.click());
    expect(useWheelDevice.getState().choice).toBe('zoom');
  });
});

describe('one more sheet', () => {
  const papers = () => [...host.querySelectorAll('[role="radio"]')].map((b) => b.textContent);
  const chosen = () => host.querySelector('[role="radio"][aria-checked="true"]')?.textContent;
  const open = () => act(() => root.render(<AddSheet onAdded={() => {}} />));

  it('offers the four usual papers, the rest behind "more"', () => {
    st().setDiagram(drawing({ sheets: [sheet('S1', { paper: 'a3', orientation: 'portrait' })] }));
    open();
    expect(papers()).toEqual(['A4', 'A3', 'A2', 'A1']);
    expect(chosen()).toBe('A3');
    press('More');
    expect(papers().length).toBeGreaterThan(4);
    expect(new Set(papers()).size).toBe(papers().length);
  });

  it('offers US papers for an ANSI drawing', () => {
    st().setDiagram(drawing({ meta: { symbolStandard: 'ansi' } }));
    open();
    expect(papers()).not.toContain('A4');
    expect(papers()).toHaveLength(4);
    expect(nextPaper(st().diagram)).toBe('tabloid');
  });

  it('adds what was picked, as one step', () => {
    st().setDiagram(drawing({ sheets: [sheet('S1', { paper: 'a3' })] }));
    open();
    press('A2');
    press('Portrait');
    press('Add');
    expect(st().diagram.sheets?.at(-1)).toMatchObject({ paper: 'a2', orientation: 'portrait' });
    act(() => st().undo());
    expect(st().diagram.sheets).toHaveLength(1);
  });

  it('says when the first frame came out larger than the paper', () => {
    st().setDiagram(
      drawing({ elements: ['Q1', 'Q2'].map((id) => ({ id, kind: 'breaker' })), layout: { Q1: { at: [0, 0] }, Q2: { at: [6000, 0] } } }),
    );
    open();
    press('A4');
    press('Add');
    expect(st().diagram.sheets![0]!.scale).toBeGreaterThan(1);
    expect(useNotice.getState().text).toContain('A4');
  });
});

describe('one row for the label size', () => {
  const type = (text: string) =>
    act(() => {
      const el = row('Size')!.querySelector('input')!;
      el.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.blur();
    });
  const size = () => st().diagram.meta?.labelFontSize;

  it('small, medium, large, and after them the number', () => {
    show();
    act(openSettings);
    const field = () => row('Size')!.querySelector('input')!;
    expect(field().value).toBe('7');
    act(() => row('Size')!.querySelectorAll('button')[2].click());
    expect([size(), field().value]).toEqual([10, '10']);
    type('12');
    expect(size()).toBe(12);
    expect(row('Size')!.querySelector('[aria-pressed="true"]')).toBeNull();
    type('99');
    expect([size(), field().value]).toEqual([32, '32']);
    type('x');
    expect([size(), field().value]).toEqual([32, '32']);
    act(() => st().undo());
    expect(field().value).toBe('12');
  });
});

describe('what lies where it should not', () => {
  const said = (at: [number, number]) => {
    st().setDiagram(drawing({ elements: [{ id: 'Q1', kind: 'breaker' }], layout: { Q1: { at } }, sheets: [sheet('S1')] }));
    show();
    act(openSettings);
    return [...host.querySelectorAll('[role="status"]')].map((x) => x.textContent);
  };
  it('on the title block is not past the frame', () => {
    const { frame, title } = sheetFrame(sheet('S1') as never);
    const middle = [(title.x + frame.x + frame.w) / 2, (title.y + frame.y + frame.h) / 2] as [number, number];
    expect(said(middle)).toEqual(['Part of the drawing lies on the title block']);
    expect(said([frame.x, frame.y + 200])).toEqual(['Part of the drawing runs past the frame']);
    expect(said([frame.x + 200, frame.y + 200])).toEqual([]);
  });
});
