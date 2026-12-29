/**
 * Draft safety: replacing a drawing keeps it, tabs do not overwrite each
 * other, read-only and host-owned documents stay out of the draft storage.
 * A "tab" is a fresh copy of the store module with its own sessionStorage.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiagramFile } from '../../src/model';

const KEY = 'ole-editor';
const RING = 'ole-editor-backups';

class MemStorage {
  map = new Map<string, string>();
  writes = 0;
  quota = Infinity;
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    let size = v.length;
    for (const [key, val] of this.map) if (key !== k) size += val.length;
    if (size > this.quota) throw new DOMException('full', 'QuotaExceededError');
    this.writes++;
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

let local: MemStorage;
const put = (name: string, value: unknown) =>
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const drawing = (title: string, n = 1): DiagramFile => ({
  version: '1',
  meta: { title },
  elements: Array.from({ length: n }, (_, i) => ({ id: `${title}${i}`, kind: 'load' })),
});
const stored = (d: DiagramFile) =>
  JSON.stringify({
    state: { diagram: d, activeTool: 'select', placeKind: null, lastPlaceKind: null },
    version: 2,
  });

type Mod = typeof import('../../src/store');

async function openTab(session = new MemStorage()) {
  put('sessionStorage', session);
  vi.resetModules();
  const mod: Mod = await import('../../src/store');
  /** Run as this tab. */
  const as = <T>(fn: (m: Mod) => T): T => {
    put('sessionStorage', session);
    return fn(mod);
  };
  return {
    session,
    as,
    title: () => mod.useEditorStore.getState().diagram.meta?.title,
    set: (d: DiagramFile) => as((m) => m.useEditorStore.getState().setDiagram(d)),
    edit: (x = 0) => as((m) => m.useEditorStore.getState().addElement('load', [x, 0])),
    reload: () => openTab(session),
    /** Duplicate-tab: the browser copies sessionStorage. */
    duplicate: () => {
      const copy = new MemStorage();
      copy.map = new Map(session.map);
      return openTab(copy);
    },
    backups: () => as((m) => m.listDraftBackups()),
  };
}
const titles = (t: { backups: () => { title: string | null }[] }) => t.backups().map((b) => b.title);

beforeEach(() => {
  local = new MemStorage();
  put('localStorage', local);
});
afterEach(() => {
  put('sessionStorage', undefined);
});

describe('one tab', () => {
  it('loads an existing v2 draft unchanged and writes nothing for it', async () => {
    const raw = stored(drawing('old', 3));
    local.map.set(KEY, raw);
    const tab = await openTab();
    expect(tab.as((m) => m.useEditorStore.getState().diagram)).toEqual(drawing('old', 3));
    tab.as((m) => {
      m.useEditorStore.getState().clearSelection();
      m.useEditorStore.getState().setCursorSvg([1, 2]);
      m.useEditorStore.getState().setActiveTool('wire');
    });
    expect(local.getItem(KEY)).toBe(raw);
    expect(local.writes).toBe(0);
  });

  it('setDiagram keeps what it replaces, and forgets the open file', async () => {
    const tab = await openTab();
    tab.as((m) =>
      m.useEditorStore.getState().loadDiagramFromFile(drawing('mine'), { name: 'mine.json' }),
    );
    expect(tab.as((m) => m.useEditorStore.getState().fileSession?.name)).toBe('mine.json');
    tab.set(drawing('template'));
    expect(tab.as((m) => m.useEditorStore.getState().fileSession)).toBeNull();
    expect(titles(tab)).toEqual(['mine']);
  });

  it('opening a file keeps what it replaces', async () => {
    const tab = await openTab();
    tab.set(drawing('mine'));
    tab.as((m) =>
      m.useEditorStore.getState().loadDiagramFromFile(drawing('file'), { name: 'f.json' }),
    );
    expect(titles(tab)).toEqual(['mine']);
  });

  it('restores a previous drawing and keeps the current one', async () => {
    const tab = await openTab();
    tab.set(drawing('a', 2));
    tab.set(drawing('b'));
    const [a] = tab.backups();
    expect(a).toMatchObject({ title: 'a', elementCount: 2 });
    expect(tab.as((m) => m.restoreDraftBackup(a.id))).toBe(true);
    expect(tab.title()).toBe('a');
    expect(titles(tab)).toEqual(['b', 'a']);
    expect(tab.as((m) => m.restoreDraftBackup('nope'))).toBe(false);
    expect((await tab.reload()).title()).toBe('a');
  });

  it('keeps thirty, newest first, without duplicates or empty canvases', async () => {
    const tab = await openTab();
    for (let n = 1; n <= 33; n++) tab.set(drawing(String(n)));
    expect(titles(tab)).toHaveLength(30);
    expect(titles(tab).slice(0, 3)).toEqual(['32', '31', '30']);
    tab.set(drawing('30'));
    tab.set({ version: '1', elements: [] });
    tab.set(drawing('34'));
    expect(titles(tab).slice(0, 4)).toEqual(['30', '33', '32', '31']);
    expect(titles(tab)).toHaveLength(30);
  });

  it('tells untitled drawings apart by the first names in them', async () => {
    const tab = await openTab();
    tab.set({ version: '1', elements: [{ id: 'a', kind: 'load', name: 'M1\n5 kW' }, { id: 'b', kind: 'load' }], buses: [{ id: 'x', name: 'Main' }] });
    tab.set(drawing('next'));
    expect(tab.backups()[0]).toMatchObject({ title: null, names: ['Main', 'M1'] });
  });

  it('keeps the drawing a page started with when everything is deleted', async () => {
    local.map.set(KEY, stored(drawing('yesterday', 3)));
    const tab = await openTab();
    tab.as((m) => {
      const s = m.useEditorStore.getState();
      s.setSelection(s.diagram.elements.map((e) => e.id));
      m.useEditorStore.getState().deleteSelection();
    });
    expect(tab.backups()).toMatchObject([{ title: 'yesterday', elementCount: 3 }]);
    // Placing and undoing one symbol is not a drawing to keep.
    for (let i = 0; i < 6; i++) {
      tab.edit();
      tab.as((m) => m.useEditorStore.getState().undo());
    }
    expect(titles(tab)).toEqual(['yesterday']);
  });
});

describe('two tabs', () => {
  it('a click in an old tab does not touch the newer drawing', async () => {
    local.map.set(KEY, stored(drawing('one')));
    const a = await openTab();
    const b = await openTab();
    b.set(drawing('two', 3));
    a.as((m) => m.useEditorStore.getState().clearSelection());
    expect((await b.reload()).title()).toBe('two');
    expect((await openTab()).title()).toBe('two');
  });

  it('each tab reloads its own drawing; a new tab gets the latest', async () => {
    const a = await openTab();
    a.set(drawing('A'));
    const b = await openTab();
    b.set(drawing('B'));
    a.edit();
    expect(titles(a)).toContain('B');
    expect((await a.reload()).title()).toBe('A');
    expect((await b.reload()).title()).toBe('B');
    expect((await openTab()).title()).toBe('A');
  });

  it('an unedited tab keeps its drawing once it has been in the background', async () => {
    local.map.set(KEY, stored(drawing('A')));
    const a = await openTab();
    a.as((m) => m.keepTabDraft());
    const b = await openTab();
    b.set(drawing('B'));
    const again = await a.reload();
    expect(again.title()).toBe('A');
    // …and its first edit does not silently drop B from the shared draft.
    again.edit();
    expect(titles(again)).toContain('B');
  });

  it('editing two tabs in turn takes one place each in the ring', async () => {
    const a = await openTab();
    a.set(drawing('keep'));
    a.set(drawing('A'));
    const b = await openTab();
    b.set(drawing('B'));
    for (let i = 0; i < 8; i++) {
      a.edit(i * 100);
      b.edit(i * 100);
    }
    expect(titles(a).sort()).toEqual(['A', 'B', 'keep']);
  });

  it('an old copy of a drawing does not push its newer version out of the ring', async () => {
    const a = await openTab();
    a.set(drawing('A'));
    const old = await openTab();
    a.edit();
    a.set(drawing('B'));
    old.set(drawing('C'));
    const counts = a.backups().filter((b) => b.title === 'A').map((b) => b.elementCount);
    expect(counts.sort()).toEqual([1, 2]);
  });

  it('a duplicated tab does not overwrite the original', async () => {
    const a = await openTab();
    a.set(drawing('A'));
    const b = await a.duplicate();
    a.edit();
    const inA = a.as((m) => m.useEditorStore.getState().diagram);
    b.edit(100);
    b.edit(200);
    expect((await a.reload()).as((m) => m.useEditorStore.getState().diagram)).toEqual(inA);
    expect(a.backups()).toMatchObject([{ title: 'A', elementCount: 2 }]);
  });

  it('an empty canvas does not take the shared draft from a drawing', async () => {
    const a = await openTab();
    const b = await openTab();
    b.set(drawing('B'));
    a.set({ version: '1', meta: { wireHops: true }, elements: [] });
    expect((await openTab()).title()).toBe('B');
  });
});

describe('read-only and host documents', () => {
  it('read-only writes nothing; stashDraft takes the stored draft', async () => {
    const raw = stored(drawing('mine'));
    local.map.set(KEY, raw);
    const tab = await openTab();
    tab.as((m) => m.useEditorStore.getState().setReadOnly(true));
    tab.set(drawing('shared'));
    tab.as((m) => m.keepTabDraft());
    expect(local.writes).toBe(0);
    expect(tab.session.writes).toBe(0);
    expect(tab.as((m) => m.stashDraft())).toBe(true);
    expect(titles(tab)).toEqual(['mine']);
  });

  it('a document that arrived read-only does not wipe the draft when editing starts', async () => {
    local.map.set(KEY, stored(drawing('mine')));
    const tab = await openTab();
    tab.as((m) => m.useEditorStore.getState().setReadOnly(true));
    tab.set(drawing('shared'));
    tab.as((m) => m.useEditorStore.getState().setReadOnly(false));
    expect(titles(tab)).toEqual(['mine']);
    expect((await tab.reload()).title()).toBe('shared');
  });

  it('persistence off leaves the draft alone; on brings it back without undo', async () => {
    const tab = await openTab();
    tab.set(drawing('draft'));
    const before = [local.getItem(KEY), tab.session.getItem(KEY)];
    tab.as((m) => m.setDraftPersistence(false));
    tab.set(drawing('cloud 1'));
    tab.edit();
    tab.set(drawing('cloud 2'));
    tab.edit();
    expect([local.getItem(KEY), tab.session.getItem(KEY)]).toEqual(before);
    expect(tab.backups()).toEqual([]);
    expect(tab.as((m) => m.stashDraft())).toBe(true);
    const [draft] = tab.backups();
    expect(draft.title).toBe('draft');
    expect(tab.as((m) => m.restoreDraftBackup(draft.id))).toBe(false);
    tab.as((m) => m.setDraftPersistence(true));
    expect(tab.title()).toBe('draft');
    expect(tab.as((m) => m.useEditorStore.getState().past)).toEqual([]);
    expect(titles(tab)).toEqual(['draft']);
    tab.edit();
    expect((await tab.reload()).as((m) => m.useEditorStore.getState().diagram.elements)).toHaveLength(2);
  });
});

describe('templates', () => {
  type Tab = Awaited<ReturnType<typeof openTab>>;
  const template = (tab: Tab, name: string) =>
    tab.as((m) => m.useEditorStore.getState().setDiagram(drawing(name), { template: true }));
  const untouched = (tab: Tab) => tab.as((m) => m.isUntouchedTemplate());

  it('looking through them files the own drawing once and no template', async () => {
    const tab = await openTab();
    tab.set(drawing('mine'));
    for (let i = 0; i < 40; i++) template(tab, `t${i}`);
    expect(untouched(tab)).toBe(true);
    expect(tab.as((m) => m.stashDraft())).toBe(false);
    tab.as((m) => m.useEditorStore.getState().loadDiagramFromFile(drawing('file'), { name: 'f.json' }));
    expect(titles(tab)).toEqual(['mine']);
  });

  it('is the user’s own from the first edit on, and a template again after undo', async () => {
    const tab = await openTab();
    template(tab, 't');
    tab.edit();
    expect(untouched(tab)).toBe(false);
    tab.as((m) => m.useEditorStore.getState().undo());
    expect(untouched(tab)).toBe(true);
    tab.edit();
    tab.set(drawing('next'));
    expect(titles(tab)).toEqual(['t']);
  });

  it('is still one after a reload, a trip to a host document, and in a second tab', async () => {
    let tab = await openTab();
    template(tab, 't');
    tab = await tab.reload();
    expect(untouched(tab)).toBe(true);
    tab.as((m) => {
      m.setDraftPersistence(false);
      m.useEditorStore.getState().setDiagram(drawing('cloud'));
      expect(m.stashDraft()).toBe(false);
      m.setDraftPersistence(true);
    });
    expect(tab.title()).toBe('t');
    expect(untouched(tab)).toBe(true);

    const second = await openTab();
    expect(untouched(second)).toBe(true);
    second.set(drawing('other'));
    // …and a tab that finds somebody else's untouched template in its place.
    template(tab, 't2');
    second.edit();
    expect(titles(second)).toEqual(['other']);
    expect(titles(second)).not.toContain('t2');
  });

  it('restoring from one needs no room for it', async () => {
    const tab = await openTab();
    tab.set(drawing('mine'));
    template(tab, 't');
    const [mine] = tab.backups();
    expect(tab.as((m) => m.restoreDraftBackup(mine.id))).toBe(true);
    expect(tab.title()).toBe('mine');
    expect(titles(tab)).toEqual(['mine']);
  });
});

it('withBackupRoom: a host write takes its room from the oldest drawings', async () => {
  const tab = await openTab();
  for (const n of ['1', '2', '3', '4', '5']) tab.set(drawing(n, 20));
  const size = [...local.map.values()].reduce((sum, v) => sum + v.length, 0);
  local.quota = size + 10;
  const save = (chars: number) => () => {
    try {
      local.setItem('host', 'x'.repeat(chars));
      return true;
    } catch {
      return false;
    }
  };
  expect(tab.as((m) => m.withBackupRoom(save(800)))).toBe(true);
  expect(titles(tab)[0]).toBe('4');
  expect(titles(tab).length).toBeLessThan(4);
  const left = titles(tab);
  // Hopeless: nothing is thrown away for it.
  expect(tab.as((m) => m.withBackupRoom(save(1e6)))).toBe(false);
  expect(titles(tab)).toEqual(left);
});

describe('storage trouble', () => {
  it('blocked storage: no crash, and the draft survives a host document', async () => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        get() {
          throw new DOMException('denied', 'SecurityError');
        },
      });
    }
    vi.resetModules();
    const m: Mod = await import('../../src/store');
    m.useEditorStore.getState().setDiagram(drawing('a'));
    expect(m.stashDraft()).toBe(false);
    expect(m.listDraftBackups()).toEqual([]);
    m.setDraftPersistence(false);
    m.useEditorStore.getState().setDiagram(drawing('cloud'));
    m.setDraftPersistence(true);
    expect(m.useEditorStore.getState().diagram.meta?.title).toBe('a');
  });

  it('corrupt storage reads as empty', async () => {
    local.map.set(KEY, '{oops');
    local.map.set(RING, '[{"id":"x"},null]');
    const tab = await openTab();
    expect(tab.backups()).toEqual([]);
    tab.set(drawing('a'));
    expect((await openTab()).title()).toBe('a');
  });

  it('full storage drops the oldest backups before the live drawing', async () => {
    const tab = await openTab();
    local.quota = 9000;
    for (const n of ['1', '2', '3', '4']) tab.set(drawing(n, 80));
    expect((await openTab()).title()).toBe('4');
    expect(titles(tab)[0]).toBe('3');
    expect(titles(tab).length).toBeLessThan(3);
  });

  it('refuses to restore when the current drawing cannot be kept', async () => {
    const tab = await openTab();
    tab.set(drawing('small'));
    tab.set(drawing('big', 100));
    const [small] = tab.backups();
    local.quota = 0;
    expect(tab.as((m) => m.restoreDraftBackup(small.id))).toBe(false);
    expect(tab.title()).toBe('big');
    expect(titles(tab)).toEqual(['small']);
  });
});

it('hasDiagramContent sees everything a user can draw', async () => {
  const { hasDiagramContent } = await import('../../src/store');
  const empty: DiagramFile = { version: '1', meta: { title: 'x' }, elements: [] };
  expect(hasDiagramContent(empty)).toBe(false);
  expect(hasDiagramContent({ ...empty, buses: [{ id: 'b' }] })).toBe(true);
  expect(hasDiagramContent({ ...empty, annotations: [{ id: 'n', at: [0, 0], text: 'x' }] })).toBe(true);
  expect(hasDiagramContent({ ...empty, junctions: [{ id: 'j' }] })).toBe(true);
  expect(
    hasDiagramContent({
      ...empty,
      sheets: [{ id: 's1', paper: 'A4', orientation: 'landscape', at: [0, 0], scale: 1 }],
    }),
  ).toBe(true);
});

describe('an empty sheet is a blank page', () => {
  type Tab = Awaited<ReturnType<typeof openTab>>;
  const withSheet = async (title?: string) => {
    const tab = await openTab();
    tab.set({ version: '1', meta: { ...(title ? { title } : {}), titleBlock: { project: title } }, elements: [] });
    tab.as((m) => m.useEditorStore.getState().addSheet('a3', 'landscape'));
    return tab;
  };
  const kept = (tab: Tab) => {
    tab.set(drawing('next'));
    return tab.backups().length;
  };

  it.each([undefined, 'Pump house'])('nobody touched: it is not kept (%s)', async (title) => {
    const tab = await withSheet(title);
    expect(tab.as((m) => m.stashDraft())).toBe(false);
    tab.as((m) => m.useEditorStore.getState().updateSheet('S1', { paper: 'a4', at: [40, 40] }));
    expect(kept(tab)).toBe(0);
  });

  it('nor in another language, or by a second tab', async () => {
    const tab = await withSheet();
    const { useLocale } = await import('../../src/i18n');
    useLocale.setState({ locale: 'ja' });
    expect(tab.as((m) => m.stashDraft())).toBe(false);
    const other = await openTab();
    other.set(drawing('other'));
    expect(titles(other)).toEqual([]);
  });

  it('is still there after a reload', async () => {
    const tab = await (await withSheet('Pump house')).reload();
    expect(tab.as((m) => m.useEditorStore.getState().diagram.sheets)).toHaveLength(1);
  });

  it.each<[string, (m: Mod) => void]>([
    ['a client', (m) => m.useEditorStore.getState().updateTitleBlock({ client: 'City of Example' })],
    ['another project name', (m) => m.useEditorStore.getState().updateTitleBlock({ project: 'Block B' })],
    ['a logo', (m) => m.useEditorStore.getState().updateTitleBlock({ logo: { src: 'data:image/png;base64,AAAA', w: 1, h: 1 } })],
    ['a caption', (m) => m.useEditorStore.getState().updateTitleBlock({ labels: { designer: 'Drawn by' } })],
    ['a field left out', (m) => m.useEditorStore.getState().updateTitleBlock({ hidden: ['checker'] })],
    ['a title', (m) => m.useEditorStore.getState().updateSheet('S1', { title: 'Main board' })],
    ['a number', (m) => m.useEditorStore.getState().updateSheet('S1', { number: 'E-01' })],
    ['a date of its own', (m) => m.useEditorStore.getState().updateSheet('S1', { date: '3 May' })],
    ['a second sheet', (m) => m.useEditorStore.getState().addSheet('a3', 'landscape')],
  ])('with %s it is work, and kept', async (_, edit) => {
    const tab = await withSheet('Pump house');
    tab.as(edit);
    expect(kept(tab)).toBe(1);
    tab.as((m) => expect(m.restoreDraftBackup(m.listDraftBackups()[0].id)).toBe(true));
    expect(tab.title()).toBe('Pump house');
  });
});
