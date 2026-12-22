/** Signs the built-in PDF fonts lack never turn a page into a picture. */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import { libraryEntries } from '../../src/element-library';
import { buildExportSvg } from '../../src/lib/export-image';
import { outlinePdfText } from '../../src/lib/text-outlines';
import type { DiagramFile } from '../../src/model';

const HIGH = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const texts = (svg: string) => [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
const unprintable = (svg: string) =>
  texts(svg).filter((t) => [...t].some((c) => c.codePointAt(0)! > 0xff && !HIGH.includes(c)));

const drawing = (extra: Partial<DiagramFile>): DiagramFile => ({ version: '1', elements: [], layout: {}, ...extra });
const svgOf = (d: DiagramFile, pdfText?: boolean) =>
  buildExportSvg(compile(d), { annotations: d.annotations, pdfText });

describe('PDF text', () => {
  it('every shipped symbol is printable as it is', () => {
    const d = drawing({
      elements: libraryEntries.map((e, i) => ({ id: `E${i}`, kind: e.id })),
      layout: Object.fromEntries(libraryEntries.map((_e, i) => [`E${i}`, { at: [i * 200, 0] as [number, number], rot: i % 2 ? 90 : 0 }])),
    });
    expect(unprintable(buildExportSvg(compile(d), { labelMode: 'off', pdfText: true }))).toEqual([]);
  });

  it('units and typed signs are printable with pdfText, and whole without', () => {
    const d = drawing({
      elements: [
        { id: 'R1', kind: 'resistor', params: { R: 10 } },
        { id: 'C1', kind: 'capacitor', params: { C: 5 } },
        { id: 'T1', kind: 'transformer-2w', name: 'Δ/Y ≥ 10 ⌀ 5 ≤ 3 √3' },
      ],
      layout: { R1: { at: [0, 0] }, C1: { at: [200, 0] }, T1: { at: [400, 0] } },
      annotations: [{ id: 'N1', at: [0, 200], text: 'IΔn = 30 mA → trip' }],
    });
    expect(unprintable(svgOf(d, true))).toEqual([]);
    expect(texts(svgOf(d, true))).toEqual(expect.arrayContaining(['10', 'n = 30 mA', 'trip']));
    expect(texts(svgOf(d))).toContain('IΔn = 30 mA → trip');
  });

  it('leaves text that needs a font alone', () => {
    const line = '<text x="0" y="0">主变 Δ</text>';
    expect(outlinePdfText(line)).toBe(line);
  });

  it('puts the pieces where the font would, for every anchor', () => {
    const at = (anchor: string) =>
      Number(outlinePdfText(`<g font-size="10"><text x="100" y="0" text-anchor="${anchor}">10 Ω</text></g>`).match(/<text x="([\d.]+)"/)![1]);
    // "10 " = 2 x 556 + 278, omega = 748 thousandths.
    const w = 21.38;
    expect(at('start')).toBe(100);
    expect(at('middle')).toBeCloseTo(100 - w / 2, 1);
    expect(at('end')).toBeCloseTo(100 - w, 1);
  });

  it('keeps a turned symbol text in one piece and its colour', () => {
    const out = outlinePdfText('<text x="1" y="2" font-size="6" transform="rotate(90 1 2)" fill="red">IΔ</text>');
    expect(out.match(/transform="rotate\(90 1 2\)"/g)).toHaveLength(2);
    expect(out.match(/fill="red"/g)).toHaveLength(2);
  });
});
