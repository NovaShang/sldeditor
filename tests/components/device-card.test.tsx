/**
 * The contacts in the card of a device on a circuit diagram, on the desktop and
 * in the sheet of a phone.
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
import { ContextMenuHost } from '../../src/components/ContextMenu';
import { RightPanel } from '../../src/components/RightPanel';
import { FloatingToolbar } from '../../src/components/FloatingToolbar';
import { usePanels } from '../../src/hooks/use-panels';
import { TierContext, type Tier } from '../../src/hooks/editor-tier';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { useLocale } from '../../src/i18n';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let coarse = false;
const st = () => useEditorStore.getState();

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  useLocale.setState({ locale: 'en' });
  st().setDiagram(reversingStarter());
  st().setSelection(['K1']);
  usePanels.getState().setInspectorOpen(false);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(tier: Tier) {
  act(() =>
    root.render(
      <TierContext.Provider value={tier}>
        <ContextMenuHost>
          <FloatingToolbar />
          <RightPanel />
        </ContextMenuHost>
      </TierContext.Provider>,
    ),
  );
}

const rows = () => [...host.querySelectorAll('[data-ole-device] li')].map((r) => r.textContent!.replace(/\s+/g, ' ').trim());
const edit = (change: (d: DiagramFile) => DiagramFile) => act(() => st().dispatch(change));

describe('device card', () => {
  it.each(['K1', 'K1h', 'K1m'])('is the same list from %s', (id) => {
    coarse = false;
    st().setSelection([id]);
    render('full');
    const list = rows();
    expect(list).toHaveLength(5);
    expect(list[0]).toContain('Main contacts 1-2 3-4 5-6');
    expect(list[1]).toContain('13-14 NO');
    expect(list[4]).toContain('43-44 NO');
  });

  it('on a phone: opened, a contact is gone to, the free one is in hand', () => {
    coarse = true;
    render('mini');
    act(() => host.querySelector<HTMLElement>('.ole-inspector-peek .fs > button')!.click());
    expect(host.querySelector('.ole-inspector-sheet [data-ole-device]')).not.toBeNull();
    act(() => host.querySelector<HTMLElement>('[data-contact="K1h"]')!.click());
    expect(st().selection).toEqual(['K1h']);
    act(() => st().setSelection(['K1']));
    if (!host.querySelector('[data-free]')) {
      act(() => host.querySelector<HTMLElement>('.ole-inspector-peek .fs > button')!.click());
    }
    act(() => host.querySelector<HTMLElement>('[data-free]')!.click());
    expect(st()).toMatchObject({ activeTool: 'place', placeKind: 'make-contact' });
    expect(st().placeTemplate).toMatchObject({ pins: { t1: '43', t2: '44' } });
  });

  it('on a phone the contacts come before the values, on the desktop the coil voltage', () => {
    const at = (tier: Tier) => {
      render(tier);
      if (tier === 'mini') act(() => host.querySelector<HTMLElement>('.ole-inspector-peek .fs > button')!.click());
      const card = host.querySelector('[data-ole-device]')!;
      const [list, field] = [card.querySelector('ul')!, card.querySelector('input, select')!];
      return list.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING ? 'contacts' : 'values';
    };
    coarse = true;
    st().setActiveTool('select');
    st().setSelection(['K1']);
    expect(at('mini')).toBe('contacts');
    coarse = false;
    expect(at('full')).toBe('values');
  });

  it('calls the rungs of a ladder rows', () => {
    coarse = false;
    render('full');
    expect(rows().join()).toMatch(/column \d/);
    act(() => st().setDiagram({
      version: '1',
      meta: { diagramType: 'circuit' },
      elements: [{ id: 'K1', kind: 'relay-coil', name: '-K1' }, { id: 'c', kind: 'make-contact', name: '-K1' }],
      layout: { K1: { at: [300, 100], rot: 270 }, c: { at: [100, 200], rot: 270 } },
    }));
    act(() => st().setSelection(['K1']));
    expect(rows()).toEqual([expect.stringContaining('row 2')]);
  });

  it('two contacts on the same numbers, and one on no sheet', () => {
    coarse = false;
    render('full');
    edit((d) => ({
      ...d,
      elements: d.elements.map((e) => (e.id === 'K1s' ? { ...e, pinLabels: undefined } : e)),
      layout: { ...d.layout, K1s: { at: [9000, 9000] } },
    }));
    expect(host.querySelector('[data-ole-device] .warn')!.textContent).toContain('13-14');
    expect(host.querySelector('[data-contact="K1s"]')!.textContent).toContain('on no sheet');
  });

  it.each([
    ['overload-relay-3p', ['95-96', '97-98'], 'overload-contact-break'],
    ['thermal-overload', ['95-96', '97-98'], 'overload-contact-break'],
    ['motor-breaker-3p', ['13-14', '21-22'], 'make-contact'],
  ])('a contact is added to %s', (kind, pins, first) => {
    coarse = false;
    act(() => st().setDiagram({ version: '1', meta: { diagramType: 'circuit' }, elements: [{ id: 'F1', kind, name: '-F1' }], layout: { F1: { at: [0, 0] } } }));
    act(() => st().setSelection(['F1']));
    render('full');
    const add = () => host.querySelector<HTMLElement>('[data-ole-device] [aria-haspopup="menu"]');
    act(() => add()!.click());
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((x) => /\d\d-\d\d/.exec(x.textContent!)![0])).toEqual(pins);
    act(() => items[0].click());
    expect(st()).toMatchObject({ placeKind: first, placeTemplate: { tag: '-F1' } });
    act(() => {
      st().addElement(first, [200, 0]);
      st().stampPlaced(st().diagram.elements.at(-1)!.id);
      st().setSelection(['F1']);
    });
    expect(rows()).toEqual([expect.stringContaining(pins[0])]);
    if (first === 'make-contact') return;
    // There is one of each: the other one is left, then none.
    expect(st().activeTool).not.toBe('place');
    act(() => {
      st().armContact('F1', 'overload-contact-make');
      st().addElement('overload-contact-make', [300, 0]);
      st().stampPlaced(st().diagram.elements.at(-1)!.id);
      st().setSelection(['F1']);
    });
    expect(rows().map((x) => /\d\d-\d\d/.exec(x)![0])).toEqual(pins);
    expect(add()).toBeNull();
  });

  it('says it when more are drawn than there are', () => {
    coarse = false;
    render('full');
    expect(host.querySelector('[data-ole-device] .warn')).toBeNull();
    edit((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'K1' ? { ...e, params: { ...e.params, contacts: '1NO+1NC' } } : e)) }));
    expect(host.querySelector('[data-ole-device] .warn')!.textContent).toContain('1NO+1NC');
    expect(host.querySelector('[data-free]')).toBeNull();
  });

  it('two coils of one name: says so, offers nothing', () => {
    coarse = false;
    render('full');
    edit((d) => ({ ...d, elements: d.elements.map((e) => (e.id === 'K2' ? { ...e, name: '-K1' } : e)) }));
    expect(host.querySelector('[data-ole-device] .warn')!.textContent).toContain('-K1');
    expect(host.querySelector('[data-free]')).toBeNull();
  });

  it('the contact cell names its kinds in Chinese too', () => {
    coarse = false;
    useLocale.setState({ locale: 'zh' });
    st().setSelection([]);
    render('full');
    act(() => host.querySelectorAll<HTMLElement>('.ole-tbar .ar')[2].click());
    const menu = document.querySelector('[role="menu"]')!.textContent!;
    expect(menu).toContain('常开触点');
    expect(menu).not.toContain('make-contact');
  });

  it('has the contacts before what is seldom needed', () => {
    coarse = false;
    useLocale.setState({ locale: 'zh' });
    render('full');
    const card = host.querySelector('.ole-right-panel')!.textContent!;
    const at = ['线圈电压', '主触点', '触点用在哪', '型号', '图上没有显示', '端子号'].map((x) => card.indexOf(x));
    expect(at.every((n) => n >= 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('the tidy menu numbers the wires, and does not lay out', () => {
    coarse = false;
    useLocale.setState({ locale: 'zh' });
    st().setSelection([]);
    render('full');
    act(() => [...host.querySelectorAll<HTMLElement>('.ole-tbar .ar')].at(-1)!.click());
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items.map((x) => x.textContent)).toEqual(['编线号', '填补未排版位置', '填补未排版选区']);
    const past = st().past.length;
    act(() => items[0].click());
    expect(st().past).toHaveLength(past + 1);
  });
});
