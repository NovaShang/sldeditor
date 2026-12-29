/**
 * The contact index under the coils: the same on canvas and in every export,
 * and only in documents that ask for it.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { CIRCUIT_DIAGRAM } from '../../src/demo/circuit-diagram';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { indexRunsOver, placeContactIndex } from '../../src/lib/contact-index';
import { buildExportDxf } from '../../src/lib/export-dxf';
import { buildExportSvg, computeContentBbox } from '../../src/lib/export-image';
import { sheetExportOptions } from '../../src/lib/export-sheets';
import type { DiagramFile, Sheet } from '../../src/model';
import { sheetFrame } from '../../src/model/sheet';
import { useEditorStore } from '../../src/store';

const of = (d: DiagramFile, coil: string) =>
  placeContactIndex(compile(d), 7).texts.filter((t) => t.of === coil).map((t) => t.text);
const svg = (d: DiagramFile) => buildExportSvg(compile(d), { title: 't', sheets: d.sheets });

describe('contact index', () => {
  it('lists NO and NC contacts by sheet and column under the coil', () => {
    expect(of(reversingStarter(), 'K1')).toEqual(['NO', 'NC', '2.2', '2.3', '2.5']);
    const one = reversingStarter();
    delete one.sheets;
    // Without sheets the whole drawing is one page.
    expect(of(one, 'K2')).toEqual(['NO', 'NC', '6', '3', '8']);
  });
  it('stands under the coil, below the drawing', () => {
    const d = reversingStarter();
    const m = compile(d);
    const i = placeContactIndex(m, 7);
    const no = i.texts.find((t) => t.of === 'K1' && t.text === 'NO')!;
    expect(Math.abs(no.x - 1340)).toBeLessThan(5);
    expect(no.y).toBeGreaterThan(510);
    // Numbers of the main circuit are printed nowhere: nothing points there.
    expect(i.boxes).toHaveLength(1);
  });
  it('is on its own page of a drawing in sheets, which is what a PDF is made of', () => {
    const d = reversingStarter();
    // Whether the first "2.3" is within the page's view.
    const shows = (n: number) => {
      const out = buildExportSvg(compile(d), { title: 't', sheets: d.sheets, ...sheetExportOptions(d.sheets![n]) });
      const [x0, y0, w, h] = /viewBox="([^"]+)"/.exec(out)![1].split(/\s+/).map(Number);
      const [, x, y] = /<text x="([^"]+)" y="([^"]+)"[^>]*>2\.3</.exec(out)!.map(Number);
      return x > x0 && x < x0 + w && y > y0 && y < y0 + h;
    };
    expect([shows(0), shows(1)]).toEqual([false, true]);
  });
  it('is in SVG and DXF, at the same places, and inside the page', () => {
    const d = reversingStarter();
    const m = compile(d);
    const i = placeContactIndex(m, 7);
    const out = svg(d);
    for (const t of i.texts) expect(out).toContain(`<text x="${t.x}" y="${t.y}" text-anchor="${t.anchor}"`);
    const dxf = buildExportDxf(m, { title: 't' });
    expect(dxf.match(/^2\.5$/gm)).toHaveLength(1);
    expect(dxf.match(/^NC$/gm)).toHaveLength(2);
    expect(computeContentBbox(m, {}).maxY).toBeGreaterThanOrEqual(i.boxes[0].maxY);
  });
  it('an older circuit diagram and a single-line one export as before', () => {
    expect(CIRCUIT_DIAGRAM.meta?.contactIndex).toBeUndefined();
    expect(placeContactIndex(compile(CIRCUIT_DIAGRAM), 7).texts).toEqual([]);
    const d = reversingStarter();
    const sld = { ...d, meta: { contactIndex: true } };
    expect(placeContactIndex(compile(sld), 7).texts).toEqual([]);
    expect(svg(sld)).toBe(svg({ ...d, meta: {} }));
  });
  it('gives no contacts to either of two coils of one name', () => {
    const d = reversingStarter();
    d.elements.find((e) => e.id === 'K2')!.name = '-K1';
    expect(placeContactIndex(compile(d), 7).texts).toEqual([]);
  });
  describe('on a sheet', () => {
    /** The control circuit's sheet with its lower edge `by` below the drawing. */
    const page = (by: number) => {
      const d = reversingStarter();
      const sheet = d.sheets![1];
      const { frame } = sheetFrame(sheet);
      const foot = placeContactIndex(compile(d), 7).boxes[0].minY;
      sheet.at = [sheet.at[0], sheet.at[1] + foot + by - (frame.y + frame.h)];
      const m = compile(d);
      return { d, m, sheet: d.sheets![1], box: placeContactIndex(m, 7).boxes[0], over: indexRunsOver(m, d.sheets![1], 7) };
    };
    const onTitle = (b: { maxX: number; maxY: number }, s: Sheet) => {
      const { title } = sheetFrame(s);
      return b.maxX > title.x && b.maxY > title.y;
    };
    it('keeps off the title block and the frame', () => {
      for (const by of [400, 200, 150, 100, 60, 20]) {
        const { box, sheet, over } = page(by);
        const { frame } = sheetFrame(sheet);
        expect([by, over, onTitle(box, sheet)]).toEqual([by, false, false]);
        expect(box.maxY).toBeLessThanOrEqual(frame.y + frame.h);
        expect(box.minY).toBeGreaterThanOrEqual(frame.y);
      }
    });
    it('without room it stays under the coils, the sheet says so, and fitting the sheet helps', () => {
      const d = reversingStarter();
      const m0 = compile(d);
      const drawing = placeContactIndex(m0, 7).boxes[0].minY;
      // A frame as high as the drawing.
      const s = d.sheets![1];
      s.scale = 0.5;
      const { frame } = sheetFrame(s);
      s.at = [s.at[0], drawing - (frame.y - s.at[1]) - frame.h];
      const S = useEditorStore.getState;
      S().setDiagram(d);
      const sheet = () => S().diagram.sheets![1];
      const box = placeContactIndex(S().internal, 7).boxes.at(-1)!;
      expect(box.minY).toBeCloseTo(drawing);
      expect(indexRunsOver(S().internal, sheet(), 7)).toBe(true);
      S().fitDrawingToSheet(sheet().id);
      expect(indexRunsOver(S().internal, sheet(), S().diagram.meta?.labelFontSize ?? 7)).toBe(false);
    });
    it('marks a contact that is on none of the sheets', () => {
      const d = reversingStarter();
      d.layout!.K1s = { at: [9000, 9000] };
      expect(of(d, 'K1').sort()).toEqual(['2.2', '2.3', '?.1', 'NC', 'NO']);
    });
  });
  it('goes below a note that stands in its way', () => {
    const d = reversingStarter();
    const top = placeContactIndex(compile(d), 7).boxes[0].minY;
    d.annotations = [{ id: 'a', at: [1400, top + 5], text: 'Note' }];
    expect(placeContactIndex(compile(d), 7).boxes[0].minY).toBeGreaterThan(top + 5);
  });
  it('follows a rename, a note and a changed sheet in the open editor', () => {
    const S = useEditorStore.getState;
    S().setDiagram(reversingStarter());
    const top = () => placeContactIndex(S().internal, 7).boxes[0].minY;
    const before = top();
    S().addAnnotation([1400, before + 5], 'Note');
    expect(top()).toBeGreaterThan(before);
    S().reorderSheet('s2', -1);
    expect(placeContactIndex(S().internal, 7).texts.map((t) => t.text)).toContain('1.5');
  });
  it('is on in a circuit diagram that is started now, not in one that is opened', () => {
    const S = useEditorStore.getState;
    S().setDiagram({ version: '1', elements: [] });
    S().setDiagramType('circuit');
    expect(S().diagram.meta?.contactIndex).toBe(true);
    S().setDiagram({ version: '1', elements: [{ id: 'K1', kind: 'relay-coil' }] });
    S().setDiagramType('circuit');
    expect(S().diagram.meta?.contactIndex).toBeUndefined();
  });
});
