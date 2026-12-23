/** What a new sheet knows by itself, empty pages, partners on other sheets and
 *  room for labels that were made larger. */

import { beforeEach, describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { useHostActions } from '../../src/hooks/use-host-actions';
import { useLocale } from '../../src/i18n';
import { elementLabelBoxes } from '../../src/lib/element-labels';
import { checkPrint } from '../../src/lib/print-check';
import { today, useEditorStore } from '../../src/store';
import { openConnectors, withPair, withPartnerOn } from '../../src/store/continuation';
import type { DiagramFile } from '../../src/model';
import { MM_PER_UNIT, sheetRect, type Sheet } from '../../src/model/sheet';

const st = () => useEditorStore.getState();
const load = (d: Partial<DiagramFile> = {}) => st().setDiagram({ version: '1', elements: [], ...d });
beforeEach(() => {
  useLocale.setState({ locale: 'en' });
  useHostActions.setState({ projectName: undefined });
  load();
});

describe('a new sheet', () => {
  it('fills in what is certain, in one undo step', () => {
    useHostActions.setState({ projectName: 'North pumping station' });
    st().addSheet({ paper: 'tabloid', orientation: 'landscape' });
    expect(st().diagram.sheets![0]).toMatchObject({ title: 'Single-line diagram', date: today(), scaleText: 'NTS' });
    expect(st().diagram.meta!.titleBlock).toMatchObject({ project: 'North pumping station' });
    st().undo();
    expect(st().diagram.sheets ?? []).toEqual([]);
    expect(st().diagram.meta?.titleBlock).toBeUndefined();
  });

  it('takes the title of the drawing, and never writes over a project', () => {
    useHostActions.setState({ projectName: 'Other' });
    load({ meta: { title: 'Main board', titleBlock: { project: 'Mine' } } });
    st().addSheet({ paper: 'a4', orientation: 'landscape' });
    expect(st().diagram.sheets![0].title).toBe('Main board');
    expect(st().diagram.meta!.titleBlock!.project).toBe('Mine');
  });

  it('does not change the sheets that are there', () => {
    const old: Sheet = { id: 'S1', paper: 'a4', orientation: 'landscape', at: [0, 0], title: 'Old' };
    load({ sheets: [old], meta: { titleBlock: { client: 'C' } } });
    st().addSheet({ paper: 'a4', orientation: 'landscape' });
    expect(st().diagram.sheets![0]).toEqual(old);
    expect(st().diagram.meta!.titleBlock).toEqual({ client: 'C' });
  });
});

describe('an empty sheet', () => {
  it('has nothing that could print too small', () => {
    const sheets: Sheet[] = [
      { id: 'S1', paper: 'a4', orientation: 'landscape', at: [0, 0], scale: 3 },
      { id: 'S2', paper: 'a4', orientation: 'landscape', at: [5000, 0], scale: 3 },
    ];
    const d: DiagramFile = { version: '1', elements: [{ id: 'QF1', kind: 'breaker' }], layout: { QF1: { at: [300, 300] } }, sheets };
    const m = compile(d);
    expect(checkPrint(d, m, MM_PER_UNIT / 3, sheets[0]).small).toBe(true);
    expect(checkPrint(d, m, MM_PER_UNIT / 3, sheets[1]).small).toBe(false);
  });
});

describe('off-page partners', () => {
  const sheets: Sheet[] = [
    { id: 'S1', paper: 'a4', orientation: 'landscape', at: [0, 0] },
    { id: 'S2', paper: 'a4', orientation: 'landscape', at: [1200, 0] },
  ];
  const d: DiagramFile = {
    version: '1',
    elements: [
      { id: 'X1', kind: 'continuation-out' },
      { id: 'X2', kind: 'continuation-in' },
      { id: 'X3', kind: 'continuation-in', name: 'L3' },
      { id: 'X4', kind: 'continuation-out', name: 'L3' },
    ],
    layout: { X1: { at: [900, 300] }, X2: { at: [1400, 300] }, X3: { at: [1400, 400] }, X4: { at: [900, 400] } },
    sheets,
  };
  it('offers the free ones of the other direction', () => {
    expect(openConnectors(d, 'X1').map((e) => e.id)).toEqual(['X2']);
  });
  it('pairs two under one name', () => {
    const names = Object.fromEntries(withPair(d, 'X1', 'X2').elements.map((e) => [e.id, e.name]));
    expect(names).toEqual({ X1: 'X1', X2: 'X1', X3: 'L3', X4: 'L3' });
  });
  it('puts the partner on the other sheet, at the side it comes in and the same height', () => {
    const made = withPartnerOn(d, compile(d), 'X1', 'S2')!;
    const [x, y] = made.diagram.layout![made.partner].at;
    const r = sheetRect(sheets[1]);
    expect(x).toBeGreaterThan(r.x);
    expect(x).toBeLessThan(r.x + r.w / 4);
    expect(y).toBeCloseTo(300, -1);
    expect(made.diagram.elements.find((e) => e.id === made.partner)).toMatchObject({ kind: 'continuation-in', name: 'X1' });
  });
});

describe('labels made larger', () => {
  // Side by side, with room for labels of the usual size.
  const d: DiagramFile = {
    version: '1',
    elements: ['QF1', 'QF2', 'QF3'].map((id) => ({ id, kind: 'breaker', name: `${id} FEED` })),
    layout: { QF1: { at: [100, 100] }, QF2: { at: [160, 100] }, QF3: { at: [220, 100] } },
  };
  const hits = () => {
    const { diagram, internal } = st();
    const b = [...elementLabelBoxes(internal, { labelMode: 'all', labelFontSize: diagram.meta?.labelFontSize }).values()];
    return b.flatMap((p, i) => b.slice(i + 1).filter((q) => p.x1 < q.x2 - 2 && q.x1 < p.x2 - 2 && p.y1 < q.y2 - 2 && q.y1 < p.y2 - 2)).length;
  };
  it('make room for each other; undo brings everything back', () => {
    load(d);
    expect(hits()).toBe(0);
    st().dispatch((x) => ({ ...x, meta: { ...x.meta, labelFontSize: 12 } }));
    expect(st().diagram.elements.some((e) => e.labelPlace)).toBe(true);
    expect(hits()).toBe(0);
    st().undo();
    expect(st().diagram.elements).toEqual(d.elements);
  });
  it('are left alone in a drawing that is only opened', () => {
    load({ ...d, meta: { labelFontSize: 12 } });
    expect(st().diagram.elements).toEqual(d.elements);
    st().dispatch((x) => ({ ...x, meta: { ...x.meta, title: 'T' } }));
    expect(st().diagram.elements).toEqual(d.elements);
  });
});
