/**
 * US papers: exact sizes, margins and title-block sizes, and when they are
 * offered first. A page that is a millimetre off is scaled by the plot shop.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  defaultPaperSeries, largerPapers, PAPER_ORDER, paperMm, paperSeriesOrder, paperSizeText, printedSizeText,
  sheetContentArea, sheetRect, titleBlockLogo, titleBlockSize, UNITS_PER_MM, usesLetterPaper,
  type PaperId, type Sheet,
} from '../../src/model/sheet';
import { sheetPrimitives } from '../../src/model/sheet-render';
import { layoutCellText, textEms } from '../../src/model/title-text';
import type { DiagramFile } from '../../src/model';

const INCHES: Partial<Record<PaperId, [number, number]>> = {
  letter: [11, 8.5], legal: [14, 8.5], tabloid: [17, 11], 'ansi-c': [22, 17], 'ansi-d': [34, 22], 'ansi-e': [44, 34],
  'arch-b': [18, 12], 'arch-c': [24, 18], 'arch-d': [36, 24], 'arch-e1': [42, 30], 'arch-e': [48, 36],
};
const LABELS = {
  project: 'Project', client: 'Client', designer: 'Drawn', checker: 'Checked', title: 'Title', number: 'No.', date: 'Date',
  scaleText: 'Scale', sheetNo: 'Sheet',
};
const sheet = (over: Partial<Sheet> = {}): Sheet => ({ id: 'S1', paper: 'letter', orientation: 'landscape', at: [0, 0], ...over });
const doc = (over: Partial<DiagramFile> = {}): DiagramFile => ({ version: '1', elements: [], ...over });
afterEach(() => vi.unstubAllGlobals());

describe('sizes', () => {
  it.each(Object.entries(INCHES) as [PaperId, [number, number]][])('%s', (paper, [w, h]) => {
    expect(paperMm(paper, 'landscape')).toEqual([w * 25.4, h * 25.4]);
    expect(paperMm(paper, 'portrait')).toEqual([h * 25.4, w * 25.4]);
    // Half an inch of border on every side (ASME Y14.1).
    const r = sheetRect(sheet({ paper }));
    const a = sheetContentArea(sheet({ paper }));
    expect((a.x - r.x) / UNITS_PER_MM).toBeCloseTo(12.7, 6);
    expect((a.y - r.y) / UNITS_PER_MM).toBeCloseTo(12.7, 6);
  });

  it('gives the title block the size of the standard', () => {
    const size = (p: PaperId) => {
      const { cols, row } = titleBlockSize(p);
      return [cols.reduce((a, b) => a + b, 0) / 25.4, (row * 5) / 25.4].map((v) => Math.round(v * 100) / 100);
    };
    expect(size('letter')).toEqual([6.25, 2]);
    expect(size('ansi-c')).toEqual([6.25, 2]);
    expect(size('ansi-d')).toEqual([7.62, 2.5]);
    expect(size('arch-d')).toEqual([7.62, 2.5]);
    expect(size('a3')).toEqual([Math.round((180 / 25.4) * 100) / 100, Math.round((35 / 25.4) * 100) / 100]);
  });

  it('keeps the title block inside the frame of every paper', () => {
    for (const paper of PAPER_ORDER) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        const sh = sheet({ paper, orientation });
        const p = sheetPrimitives(sh, { company: 'ACME' }, LABELS, '1 / 1');
        const a = sheetContentArea(sh);
        const r = sheetRect(sh);
        for (const c of p.cells) {
          expect(c.x, `${paper} ${orientation} ${c.field}`).toBeGreaterThanOrEqual(a.x - 1e-6);
          expect(c.x + c.w).toBeLessThanOrEqual(a.x + a.w + 1e-6);
          expect(c.y + c.h).toBeLessThanOrEqual(r.y + r.h);
        }
      }
    }
  });
});

describe('which paper comes first', () => {
  it('needs the region and the clock to agree', () => {
    expect(usesLetterPaper(['en-US'], 'America/Chicago')).toBe(true);
    expect(usesLetterPaper(['es-MX', 'es'], 'America/Mexico_City')).toBe(true);
    // Browsers all over the world say en-US.
    expect(usesLetterPaper(['en-US'], 'Asia/Kolkata')).toBe(false);
    expect(usesLetterPaper(['pt-BR', 'en-US'], 'America/Sao_Paulo')).toBe(false);
    expect(usesLetterPaper(['zh'], 'America/New_York')).toBe(false);
  });

  it('follows the sheets there are, then the symbols, then the region', () => {
    vi.stubGlobal('navigator', { languages: ['de-DE'] });
    expect(defaultPaperSeries(doc())).toBe('iso');
    expect(defaultPaperSeries(doc({ meta: { symbolStandard: 'ansi' } }))).toBe('ansi');
    expect(defaultPaperSeries(doc({ meta: { symbolStandard: 'ansi' }, sheets: [sheet({ paper: 'a3' })] }))).toBe('iso');
    expect(paperSeriesOrder(doc({ sheets: [sheet({ paper: 'arch-d' })] }))[0]).toBe('arch');
  });

  it('goes up within one series, and never to a paper that is not higher', () => {
    expect(largerPapers('letter')).toEqual(['letter', 'tabloid', 'ansi-c', 'ansi-d', 'ansi-e']);
    expect(largerPapers('a3')).toEqual(['a3', 'a2', 'a1']);
    expect(largerPapers('arch-d')).toEqual(['arch-d', 'arch-e1', 'arch-e']);
  });

  it('names sizes in the unit of the paper', () => {
    expect(paperSizeText('tabloid')).toMatch(/11 × 17 in/);
    expect(paperSizeText('a3')).toMatch(/297 × 420 mm/);
    expect(printedSizeText(1.02, 'letter', 'en')).toMatch(/^0\.04 in \(1(\.0)? mm\)$/);
    expect(printedSizeText(1.02, 'a4', 'en')).toMatch(/^1(\.0)? mm$/);
  });
});

describe('title block content', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  it('draws company and logo only when they are given', () => {
    const none = sheetPrimitives(sheet(), {}, LABELS, '1 / 1');
    expect(none.images).toEqual([]);
    expect(none.cells.map((c) => c.field)).not.toContain('company');
    const p = sheetPrimitives(sheet(), { company: 'ACME', logo: { src: PNG, w: 200, h: 100 } }, LABELS, '1 / 1');
    expect(p.images).toHaveLength(1);
    expect(p.images[0].w / p.images[0].h).toBeCloseTo(2, 5);
    expect(p.texts.map((t) => t.text)).toContain('ACME');
  });

  it('draws no logo that points elsewhere or is too large', () => {
    for (const src of ['https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'javascript:0', `data:image/png;base64,${'A'.repeat(70_000)}`]) {
      expect(titleBlockLogo({ logo: { src, w: 10, h: 10 } })).toBeUndefined();
    }
    expect(titleBlockLogo({ logo: { src: PNG, w: 10, h: 10 } })).toBeDefined();
  });

  it('writes the sheet number that was typed, else the count', () => {
    const text = (sh: Sheet) => sheetPrimitives(sh, {}, LABELS, '2 / 3').texts.map((t) => t.text);
    expect(text(sheet())).toContain('2 / 3');
    expect(text(sheet({ sheetNo: 'E-101' }))).toContain('E-101');
    expect(text(sheet({ sheetNo: 'E-101' }))).not.toContain('2 / 3');
  });

  it('sets long text smaller, then on two lines, within the cell', () => {
    expect(layoutCellText('Short', 60, 7, 3)).toEqual([{ text: 'Short', size: 3 }]);
    const long = 'Medium-voltage distribution of the northern pumping station';
    const lines = layoutCellText(long, 60, 10.16, 3);
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(textEms(l.text) * l.size).toBeLessThanOrEqual(60 + 1e-6);
    // Never below what still prints.
    for (const l of layoutCellText(long.repeat(4), 60, 7, 3)) expect(l.size).toBeGreaterThanOrEqual(1.8 - 1e-9);
    // Chinese breaks between any two signs.
    expect(layoutCellText('北部泵站中压配电系统单线图及继电保护配置图第一部分', 40, 10.16, 3)).toHaveLength(2);
  });

  it.each([
    ['a sentence', '10 kV Distribution Substation with a really very long name that will not go on one line, because some people like long titles for drawings a lot'],
    ['one word', 'Mittelspannungsschaltanlagenhauptverteilungsuebersichtsplan'.repeat(4)],
    ['Chinese', '北部泵站中压配电系统单线图及继电保护配置图'.repeat(8)],
    ['wide letters', 'W'.repeat(140)],
    ['short', 'Main board'],
  ])('never leaves its cell: %s', (_name, title) => {
    for (const paper of PAPER_ORDER) {
      for (const orientation of ['landscape', 'portrait'] as const) {
        const p = sheetPrimitives(sheet({ paper, orientation, title }), { fit: true, company: title, labels: { title } }, LABELS, '1 / 1');
        const { value } = titleBlockSize(paper);
        for (const c of p.cells.filter((x) => x.field === 'title' || x.field === 'company')) {
          const inside = p.texts.filter((t) => t.role === 'value' && t.x >= c.x && t.x < c.x + c.w && t.y > c.y && t.y < c.y + c.h);
          expect(inside.length, `${paper} ${c.field}`).toBeGreaterThan(0);
          for (const t of inside) {
            const w = textEms(t.text) * t.size;
            const left = t.anchor === 'middle' ? t.x - w / 2 : t.x;
            expect(left).toBeGreaterThanOrEqual(c.x);
            expect(left + w).toBeLessThanOrEqual(c.x + c.w);
            expect(t.y - 0.75 * t.size).toBeGreaterThanOrEqual(c.y);
            expect(t.y + 0.22 * t.size).toBeLessThanOrEqual(c.y + c.h);
            expect(t.size / UNITS_PER_MM).toBeGreaterThanOrEqual(0.6 * value - 1e-6);
          }
          const drawn = inside.map((t) => t.text).join('').replace(/\s/g, '');
          const all = title.replace(/\s/g, '');
          expect(drawn === all || (drawn.endsWith('…') && all.startsWith(drawn.slice(0, -1)))).toBe(true);
        }
      }
    }
  });

  it('leaves the text of a title block nobody has touched as it was', () => {
    const long = 'Medium-voltage distribution of the northern pumping station, second part';
    const values = (tb: object) => sheetPrimitives(sheet({ paper: 'a4', title: long }), tb, LABELS, '1 / 1').texts.filter((t) => long.startsWith(t.text));
    expect(values({})).toMatchObject([{ text: long }]);
    expect(values({ fit: true })[0].text).not.toBe(long);
  });
});
