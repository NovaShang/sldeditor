/**
 * Finding one's way: the column of the sheets, which of them is the one, the
 * red dots, the button of the checks and its two pages.
 *
 * @vitest-environment jsdom
 */

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compile } from '../../src/compiler';
import { goToSheet, sheetFilling } from '../../src/canvas/sheet-nav';
import { getViewportApi } from '../../src/canvas/viewport-bus';
import { requestSheetDelete } from '../../src/components/sheet-delete';
import { sheetRect } from '../../src/model/sheet';
import { sheetSvg } from '../../src/canvas/sheet-thumb';
import { OneLineEditor, type OneLineEditorProps } from '../../src/OneLineEditor';
import { useOpenProblems } from '../../src/health/open';
import { unsureOnSheet } from '../../src/health/unsure';
import { usePanels } from '../../src/hooks/use-panels';
import { t, useLocale } from '../../src/i18n';
import { libText } from '../../src/i18n/library';
import { lookThrough } from '../../src/components/handin/items';
import { buildExportSvg } from '../../src/lib/export-image';
import { withUnsureKept, type DiagramFile, type Sheet } from '../../src/model';
import { useEditorStore } from '../../src/store';
import { useCardOverride } from '../../src/store/card-override';
import { useRoom } from '../../src/components/nav/room';
import { useUnsureCard } from '../../src/store/unsure-card';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
Element.prototype.scrollIntoView = () => {};

const S = () => useEditorStore.getState();
const sheet = (id: string, x: number, title?: string): Sheet => ({ id, paper: 'a4', orientation: 'landscape', at: [x, 0], ...(title ? { title } : {}) }) as Sheet;
/** Breakers with nothing on them: one on each sheet, and one beside them. */
const drawing = (): DiagramFile =>
  ({
    version: '1',
    elements: [
      { id: 'Q1', kind: 'breaker' },
      { id: 'Q2', kind: 'breaker' },
      { id: 'Q3', kind: 'breaker' },
    ],
    layout: { Q1: { at: [300, 300] }, Q2: { at: [2400, 300] }, Q3: { at: [9000, 300] } },
    wires: [],
    sheets: [sheet('S1', 0, 'Main'), sheet('S2', 2000, 'Kitchen')],
  }) as DiagramFile;

let host: HTMLDivElement;
let root: Root;
const wait = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
async function mount(d: DiagramFile, props: OneLineEditorProps = {}) {
  act(() => S().setDiagram(d));
  await act(async () => root.render(<OneLineEditor {...props} />));
  await wait();
}
const click = (el: Element | null | undefined) => act(async () => (el as HTMLElement).click());
const go = () => [...host.querySelectorAll<HTMLElement>('.ole-sheets .go')];
const rows = () => [...host.querySelectorAll<HTMLElement>('.ole-menu .it')];
const row = (name: string) => rows().find((r) => r.textContent === name);
const more = (i: number) => click(host.querySelectorAll('.ole-sheets .more')[i]);
const checks = () => host.querySelector<HTMLElement>('.ole-checks');

beforeEach(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  useLocale.setState({ locale: 'en' });
  S().setReadOnly(false);
  S().clearSelection();
  useCardOverride.getState().close();
  usePanels.setState({ mainView: 'drawing', healthOpen: false, checksPage: 'problems' });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

describe('the sheet the view is on', () => {
  const sheets = [sheet('a', 0), sheet('b', 1200)];
  const w = 1122;
  const seen = (x: number, was?: number) => sheetFilling(sheets, { x, y: 0, w: 1200, h: 700 }, was);

  it('is the one that fills most of it', () => {
    expect(seen(0)).toBe(0);
    expect(seen(900)).toBe(1);
  });
  it('stays while two of them are seen half and half', () => {
    const middle = (1200 + w - 1200) / 2;
    expect(seen(middle - 10, 1)).toBe(1);
    expect(seen(middle + 10, 0)).toBe(0);
    expect(seen(middle + 300, 0)).toBe(1);
  });
  it('is the nearest where none is in view', () => {
    expect(seen(-5000)).toBe(0);
    expect(seen(9000)).toBe(1);
  });
});

describe('the column of the sheets', () => {
  it('names each, with its problems, and marks the one', async () => {
    await mount(drawing());
    const names = go().map((b) => b.getAttribute('aria-label'));
    expect(names[0]).toMatch(/^Sheet 1 Main, (1 problem|\d+ problems)$/);
    expect(host.querySelectorAll('.ole-sheets .dot')).toHaveLength(2);
    expect(host.querySelectorAll('.ole-sheets [aria-current]')).toHaveLength(1);
  });

  it('what lies on no sheet counts in the checks and has no dot', async () => {
    let all = 0;
    const Count = () => ((all = useOpenProblems()), null);
    await mount(drawing());
    const extra = createRoot(document.createElement('div'));
    await act(async () => extra.render(<Count />));
    const bySheet = go().map((b) => Number(/(\d+) problems?$/.exec(b.getAttribute('aria-label')!)![1]));
    expect(checks()!.querySelector('b')!.textContent).toBe(String(all));
    expect(all).toBeGreaterThan(bySheet.reduce((a, b) => a + b, 0));
    await act(async () => extra.unmount());
  });

  it('is gone through by keyboard, and gives the focus back', async () => {
    await mount(drawing());
    const button = host.querySelector<HTMLElement>('.ole-sheets .more')!;
    const matches = button.matches.bind(button);
    button.matches = (q: string) => q === ':focus-visible' || matches(q);
    button.focus();
    await click(button);
    const key = (k: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })));
    expect(document.activeElement).toBe(rows()[0]);
    await key('ArrowDown');
    expect(document.activeElement).toBe(rows()[1]);
    await key('ArrowUp');
    await key('ArrowUp');
    expect(document.activeElement).toBe(rows().at(-1));
    await key('Escape');
    expect(rows()).toEqual([]);
    expect(document.activeElement).toBe(button);
    // The field to rename it in keeps the focus it has.
    await click(button);
    await click(row('Rename'));
    expect(document.activeElement).toBe(host.querySelector('.ole-rename'));
  });

  it('moves, renames, exports and deletes from its menu, each in one step', async () => {
    const out = vi.fn();
    await mount(drawing(), { onExportSheet: out });
    await more(0);
    expect(rows().map((r) => r.textContent)).toEqual(['Rename', 'Paper and title block', 'Move later', 'Export only this sheet', 'Delete']);
    await click(row('Move later'));
    expect(S().diagram.sheets!.map((s) => s.id)).toEqual(['S2', 'S1']);
    await act(async () => S().undo());
    await more(1);
    expect(row('Move later')).toBeUndefined();
    await click(row('Export only this sheet'));
    expect(out).toHaveBeenCalledWith('S2');
    await more(0);
    await click(row('Rename'));
    const input = host.querySelector<HTMLInputElement>('.ole-rename')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Hall');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(S().diagram.sheets![0].title).toBe('Hall');
    await act(async () => S().undo());
    expect(S().diagram.sheets![0].title).toBe('Main');
  });

  it('paper and title block opens the settings', async () => {
    await mount(drawing());
    await more(1);
    await click(row('Paper and title block'));
    expect(host.querySelector('.ole-card [data-part="sheet"] h3')!.textContent).toBe('Sheet 2');
  });

  it('asks for the first sheet where there is none', async () => {
    await mount({ ...drawing(), sheets: undefined });
    expect(host.querySelector('.ole-sheets')!.textContent).toBe('Add a sheet');
    await click(host.querySelector('.ole-sheets .add'));
    await click([...host.querySelectorAll('.ole-newsheet button')].find((b) => b.textContent === 'Add'));
    expect(go()).toHaveLength(1);
  });

  it('only goes to them where nothing can be changed', async () => {
    const d = drawing();
    await mount(d, { readOnly: true, diagram: d });
    expect(go().map((b) => b.getAttribute('aria-label'))).toEqual(['Sheet 1 Main', 'Sheet 2 Kitchen']);
    expect(host.querySelector('.ole-sheets :is(.add, .more, .dot)')).toBeNull();
    expect(checks()).toBeNull();
    await click(host.querySelector('.ole-viewbar button'));
    expect([...host.querySelectorAll('.ole-set h3')].map((h) => h.textContent)).toEqual(['Display']);
  });
});

describe('the pictures', () => {
  it('have what lies on their sheet, and change only with it', () => {
    const svg = (d: DiagramFile, i: number) => sheetSvg(d, compile(d), d.sheets![i]);
    const d = drawing();
    const [one, two] = [svg(d, 0), svg(d, 1)];
    expect(one).toContain('id="Q1"');
    expect(one).not.toContain('id="Q2"');
    const moved = { ...d, layout: { ...d.layout, Q1: { at: [360, 300] as [number, number] } } };
    expect(svg(moved, 1)).toBe(two);
    expect(svg(moved, 0)).not.toBe(one);
  });
});

describe('the checks', () => {
  it('open from their button, without problems as well, with the outline as a second page', async () => {
    await mount({ version: '1', elements: [], wires: [] } as DiagramFile);
    expect(checks()!.textContent).toBe('Checks');
    await click(checks());
    const tabs = [...host.querySelectorAll('.ole-health-panel [role="tab"]')];
    expect(tabs.map((t) => t.textContent)).toEqual(['Problems', 'Outline']);
    await act(async () => S().setDiagram(drawing()));
    await click(tabs[1]);
    expect(host.querySelectorAll('.ole-health-panel li')).toHaveLength(3);
    await click(checks());
    expect(host.querySelector('.ole-health-panel')).toBeNull();
  });
});

describe('what could not be read', () => {
  const opened = vi.fn();
  const spots = (...more: object[]) => ({ ...drawing(), meta: { unsure: more.map((m, i) => ({ n: i + 1, why: 'blur', ...m })) } }) as DiagramFile;
  /** Nothing else is wrong with it. */
  const plain = (d: DiagramFile): DiagramFile => ({ ...d, elements: d.elements.map((e) => ({ ...e, kind: 'earth' })) });
  const [one, two, loose] = [{ on: 'Q1', prop: 'name' }, { on: 'Q2', prop: 'name' }, { value: 'x' }];
  const line = () => host.querySelector<HTMLElement>('[data-unsure]');
  const number = () => checks()!.querySelector('b')?.textContent;
  beforeEach(() => {
    opened.mockClear();
    useUnsureCard.setState({ open: opened });
  });
  afterEach(() => useUnsureCard.setState({ open: null }));

  it('is of the sheet it stands on; what stands nowhere goes with the first', () => {
    const d = spots(one, two, loose, { on: 'Q3', prop: 'name', done: true });
    expect(unsureOnSheet(d, 'S1').map((s) => s.n)).toEqual([1, 3, 4]);
    expect(unsureOnSheet(d, 'S2').map((s) => s.n)).toEqual([2]);
    expect(unsureOnSheet({ ...d, sheets: undefined }, null)).toHaveLength(4);
  });

  it('a wire and a note count where they are drawn', () => {
    const d = spots({ on: 'w', prop: 'label' }, { on: 'n', prop: 'text' });
    d.elements.push({ id: 'Q4', kind: 'breaker' });
    d.layout!.Q4 = { at: [2400, 500] };
    d.wires = [{ id: 'w', ends: ['Q2.t2', 'Q4.t1'], label: 'a' }] as DiagramFile['wires'];
    d.annotations = [{ id: 'n', at: [2500, 200], text: 'b' }] as DiagramFile['annotations'];
    expect(unsureOnSheet(d, 'S2')).toHaveLength(2);
  });

  it('is a line on top of the checks and in their number, with nothing else wrong', async () => {
    await mount(plain(spots(one, loose, two)));
    expect(number()).toBe('3');
    expect(go().map((b) => b.getAttribute('aria-label'))).toEqual(['Sheet 1 Main, 2 problems', 'Sheet 2 Kitchen, 1 problem']);
    await click(checks());
    expect(line()!.textContent).toBe('Not clear: 3');
    await click(line());
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('goes once all are settled', async () => {
    await mount(plain(spots(one)));
    await click(checks());
    expect(line()).not.toBeNull();
    await act(async () => S().dispatch((d) => withUnsureKept(d)));
    expect(line()).toBeNull();
    expect(number()).toBeUndefined();
  });

  it('is not there without a card of the host, nor where nothing can be changed', async () => {
    useUnsureCard.setState({ open: null });
    await mount(plain(spots(one)));
    expect(number()).toBeUndefined();
    await act(async () => useUnsureCard.setState({ open: opened }));
    expect(number()).toBe('1');
    await act(async () => S().setReadOnly(true));
    expect(host.querySelector('.ole-sheets .dot')).toBeNull();
  });
});

describe('a narrow editor beside a window of the host', () => {
  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, 'offsetWidth');
    useRoom.setState({ width: 0, start: 0, end: 0 });
  });

  it('keeps the toolbar in what is free, in two rows if need be', async () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('ole-tbar') ? Math.min(340, parseFloat(this.style.maxWidth) || 340) : 0;
      },
    });
    window.matchMedia = (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
    await mount(drawing());
    await act(async () => useRoom.setState({ width: 766, start: 374, end: 0 }));
    const bar = host.querySelector<HTMLElement>('.ole-tbar')!;
    const aside = () => parseFloat(bar.closest('.ole-dock')!.parentElement!.style.getPropertyValue('--ole-aside'));
    // Its start, in the middle of what is left of the padding.
    const start = (width: number) => aside() + (width - aside() - bar.offsetWidth) / 2;
    expect(start(766)).toBeGreaterThanOrEqual(374);
    expect(bar.classList.contains('rows')).toBe(false);
    await act(async () => useRoom.setState({ width: 606, start: 374, end: 0 }));
    expect(bar.classList.contains('rows')).toBe(true);
    expect(start(606)).toBeGreaterThanOrEqual(374);
    expect(start(606) + bar.offsetWidth).toBeLessThanOrEqual(606);
    // Nothing of the host at the start: a real phone, in the middle.
    await act(async () => useRoom.setState({ width: 390, start: 0, end: 0 }));
    expect(aside()).toBe(0);
  });
});

describe('the view after a sheet is gone or new', () => {
  const real = Element.prototype.getBoundingClientRect;
  beforeEach(() => {
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return this.classList.contains('ole-canvas-root') ? new DOMRect(0, 0, 1000, 700) : new DOMRect(0, 0, 0, 0);
    };
  });
  afterEach(() => {
    Element.prototype.getBoundingClientRect = real;
  });
  /** The sheet in the middle of the view. */
  const shown = () => {
    const [x, y] = getViewportApi()!.screenToSvg(500, 350);
    return S().diagram.sheets!.find((s) => {
      const r = sheetRect(s);
      return x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;
    })?.id;
  };

  it('goes to the one that is marked, and stays where another one went', async () => {
    const d = drawing();
    d.sheets!.push(sheet('S3', 4000), sheet('S4', 6000));
    await mount(d);
    await act(async () => goToSheet(2));
    expect(shown()).toBe('S3');
    await more(2);
    await click(row('Delete'));
    await wait();
    expect(shown()).toBeDefined();
    expect(host.querySelectorAll('.ole-sheets li')[S().diagram.sheets!.findIndex((s) => s.id === shown())].className).toContain('on');
    await act(async () => goToSheet(0));
    const before = getViewportApi()!.getViewport();
    requestSheetDelete('S4');
    await wait();
    expect(getViewportApi()!.getViewport()).toEqual(before);
  });

  it('a new one is framed again once its card is there', async () => {
    await mount(drawing());
    await click(host.querySelector('.ole-sheets .add'));
    // The card, at the end.
    Element.prototype.getBoundingClientRect = function (this: Element) {
      return this.classList.contains('ole-canvas-root') ? new DOMRect(0, 0, 1000, 700) : this.classList.contains('ole-right-panel') ? new DOMRect(700, 72, 290, 500) : new DOMRect(0, 0, 0, 0);
    };
    await click([...host.querySelectorAll('.ole-newsheet button')].at(-1));
    await wait(100);
    const { x, w } = sheetRect(S().diagram.sheets![2]);
    const { tx, scale } = getViewportApi()!.getViewport();
    expect(x * scale + tx).toBeGreaterThanOrEqual(0);
    expect((x + w) * scale + tx).toBeLessThanOrEqual(700);
  });
});

describe('a sheet nobody has named', () => {
  const names = () => [...host.querySelectorAll('.ole-sheets .cp')].map((x) => x.textContent);
  const add = (n: number) =>
    act(async () => {
      for (let i = 0; i < n; i++) S().addSheet('a4', 'landscape');
    });
  const texts = (at: number) => [...buildExportSvg(S().internal, { sheets: [S().diagram.sheets![at]], titleBlock: S().diagram.meta?.titleBlock }).matchAll(/<text[^>]*>([^<]*)</g)].map((m) => m[1]);

  it('goes by its place, also after a change of order and undo; what has a name keeps it', async () => {
    await mount({ version: '1', elements: [{ id: 'Q1', kind: 'breaker' }], layout: { Q1: { at: [400, 300] } } });
    await add(3);
    const ids = S().diagram.sheets!.map((s) => s.id);
    expect(S().diagram.sheets!.some((s) => 'title' in s)).toBe(false);
    expect(names()).toEqual(['Sheet 1', 'Sheet 2', 'Sheet 3']);
    await more(2);
    await click(row('Rename'));
    const input = () => host.querySelector<HTMLInputElement>('.ole-rename')!;
    expect([input().value, input().placeholder]).toEqual(['', 'Sheet 3']);
    const before = S().past.length;
    await act(async () => void input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    // Left empty, it is no edit.
    expect(S().past).toHaveLength(before);
    await act(async () => S().updateSheet(ids[2], { title: 'Kitchen' }));
    await act(async () => S().reorderSheet(ids[2], -1));
    expect(names()).toEqual(['Sheet 1', 'Kitchen', 'Sheet 3']);
    expect(S().diagram.sheets!.map((s) => s.title)).toEqual([undefined, 'Kitchen', undefined]);
    // The title block says the place once, and no name.
    expect(texts(2)).toContain('Title');
    expect(texts(2).filter((x) => /Sheet \d/.test(x))).toEqual([]);
    await act(async () => S().undo());
    expect(names()).toEqual(['Sheet 1', 'Sheet 2', 'Kitchen']);
    await act(async () => S().updateSheet(ids[2], { title: '' }));
    expect(names()).toEqual(['Sheet 1', 'Sheet 2', 'Sheet 3']);
  });

  it('is among what the title block lacks', () => {
    const d = { ...drawing(), sheets: [sheet('S1', 0, 'Main'), sheet('S2', 2000)] };
    const one = lookThrough(d, compile(d), { t, libT: libText, locale: 'en' }).items.find((i) => i.id === 'title')!;
    expect(one.ones.map((o) => o.name)).toContain('Title, Sheet 2');
    expect(one.ones.map((o) => o.name)).not.toContain('Title, Sheet 1');
  });
});
