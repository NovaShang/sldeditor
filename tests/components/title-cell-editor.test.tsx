/**
 * Typing into the title block on the sheet, and what is offered again.
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() { return mem.size; },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    } as Storage,
  });
});

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { editTitleCell, endTitleEdit, useTitleEdit } from '../../src/canvas/title-edit';
import { TitleCellEditor } from '../../src/components/TitleCellEditor';
import { useLocale } from '../../src/i18n';
import { forget, lastTime, recall, remember, rememberLogo } from '../../src/lib/title-memory';
import type { TitleBlockCell } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const st = () => useEditorStore.getState();
const input = () => host.querySelector('input');
const open = (field: TitleBlockCell) => act(() => editTitleCell('S1', field));
const type = (v: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), v);
    input()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const key = (k: string, shiftKey = false) =>
  act(() => void input()!.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true, cancelable: true })));

beforeEach(() => {
  localStorage.clear();
  useLocale.setState({ locale: 'en' });
  st().setDiagram({ version: '1', elements: [], sheets: [{ id: 'S1', paper: 'a4', orientation: 'landscape', at: [0, 0] }] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<TitleCellEditor />));
});
afterEach(() => {
  act(() => endTitleEdit());
  act(() => root.unmount());
  host.remove();
});

describe('a cell of the title block', () => {
  it('takes typing, one undo step per value', () => {
    open('client');
    type('City of Bergen');
    key('Enter');
    expect(st().diagram.meta!.titleBlock!.client).toBe('City of Bergen');
    expect(input()).toBeNull();
    act(() => st().undo());
    expect(st().diagram.meta?.titleBlock?.client).toBeUndefined();
  });

  it('goes to the next one with Tab and keeps what was typed', () => {
    open('designer');
    type('G. Shang');
    key('Tab');
    expect(st().diagram.meta!.titleBlock!.designer).toBe('G. Shang');
    expect(useTitleEdit.getState().at!.field).not.toBe('designer');
    key('Tab', true);
    expect(useTitleEdit.getState().at!.field).toBe('designer');
  });

  it('keeps the sheet count automatic unless something else is typed', () => {
    open('sheetNo');
    type(input()!.placeholder);
    key('Enter');
    expect(st().diagram.sheets![0].sheetNo).toBeUndefined();
    open('sheetNo');
    type('E-101');
    key('Enter');
    expect(st().diagram.sheets![0].sheetNo).toBe('E-101');
  });

  it('offers what was typed on an earlier drawing', () => {
    remember('designer', 'G. Shang');
    open('designer');
    expect([...host.querySelectorAll('[role=option]')].map((o) => o.textContent)).toEqual(['G. Shang']);
    key('ArrowDown');
    key('Enter');
    expect(st().diagram.meta!.titleBlock!.designer).toBe('G. Shang');
  });
});

describe('what is remembered', () => {
  it('is the last five, without repeats, until it is taken away', () => {
    for (const v of ['A', 'B', 'C', 'D', 'E', 'F', 'B']) remember('company', v);
    expect(recall('company')).toEqual(['B', 'F', 'E', 'D', 'C']);
    forget('company', 'B');
    expect(recall('company')[0]).toBe('F');
  });

  it('fills only what is empty, and never what belongs to one project', () => {
    remember('company', 'ACME');
    remember('client', 'City');
    remember('title', 'Main board');
    rememberLogo({ src: 'data:image/png;base64,iVBORw0KGgo=', w: 2, h: 1 });
    expect(lastTime({})).toEqual({ company: 'ACME', logo: { src: 'data:image/png;base64,iVBORw0KGgo=', w: 2, h: 1 } });
    // The logo of one company never goes next to the name of another.
    expect(lastTime({ company: 'Other' })).toBeNull();
  });

  it('survives a storage that holds something else', () => {
    localStorage.setItem('sldeditor:title-block', '{"designer":5,"logo":7}');
    expect(recall('designer')).toEqual([]);
    expect(lastTime({})).toBeNull();
  });
});
