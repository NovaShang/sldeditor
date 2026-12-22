/**
 * Palette search: every word matches in any order, the words people actually
 * type find the symbol they mean (keywords), a name hit outranks a passing
 * mention in a description, the drawing type's filter applies, and search in
 * the other UI languages keeps working.
 */

import { describe, expect, it } from 'vitest';
import { libraryEntries } from '../../src/element-library';
import { entryFitsDiagramType } from '../../src/model/diagram-type';
import type { DiagramType } from '../../src/model';
import type { Locale } from '../../src/i18n';
import { SYNONYM_TABLE } from '../../src/i18n/search-synonyms';
import { searchEntries, searchOtherType, searchScore, searchTokens } from '../../src/lib/library-search';

/** Ids found for `query` in a drawing type's palette, best first. */
function find(query: string, type: DiagramType = 'circuit', locale: Locale = 'en'): string[] {
  const palette = libraryEntries.filter(
    (e) => e.id !== 'busbar' && entryFitsDiagramType(e, type),
  );
  return searchEntries(palette, query, locale).map((r) => r.entry.id);
}

describe('library search', () => {
  it('matches every word, in any order, across separators', () => {
    expect(find('push button')[0]).toBe('push-button');
    expect(find('button push')[0]).toBe('push-button');
    expect(find('pushbutton')).toContain('push-button');
    expect(find('stop button')[0]).toBe('push-button-break');
    expect(find('banana')).toEqual([]);
  });

  it('finds what people call things', () => {
    expect(find('lamp')[0]).toBe('indicator-light');
    expect(find('pilot light')[0]).toBe('indicator-light');
    expect(find('timer')[0]).toBe('time-relay');
    expect(find('coil')[0]).toBe('relay-coil');
    expect(find('contactor coil')[0]).toBe('relay-coil');
    expect(find('e-stop')[0]).toBe('emergency-stop');
    expect(find('emergency')[0]).toBe('emergency-stop');
    expect(find('overload')).toEqual(expect.arrayContaining(['overload-relay-3p', 'thermal-overload']));
    expect(find('mcb')).toContain('mcb-1pn');
    expect(find('breaker')).toEqual(expect.arrayContaining(['breaker-3p', 'mcb-1pn', 'motor-breaker-3p']));
    expect(find('terminal')).toEqual(expect.arrayContaining(['terminal-block', 'terminal']));
  });

  it('ranks a name hit above a description that only mentions the word', () => {
    const hits = find('lamp');
    expect(hits.indexOf('indicator-light')).toBeLessThan(hits.indexOf('overload-contact-make'));
    // Nothing whose words merely contain the letters (cLAMP, sCOIL) leads.
    expect(find('coil')[0]).toBe('relay-coil');
    expect(hits.slice(0, 2)).not.toContain('terminal-block');
  });

  it('applies the same drawing-type filter as browsing', () => {
    expect(find('busduct', 'circuit')).toEqual([]);
    expect(find('distance', 'circuit')).not.toContain('distance-relay');
    expect(find('busduct', 'sld')).toContain('busduct');
    expect(find('breaker', 'sld')).not.toContain('breaker-3p');
  });

  it('searches in the UI language, and in English from any of them', () => {
    expect(find('按钮', 'circuit', 'zh')).toContain('push-button');
    expect(find('指示灯', 'circuit', 'zh')[0]).toBe('indicator-light');
    expect(find('лампа', 'circuit', 'ru')[0]).toBe('indicator-light');
    expect(find('реле времени', 'circuit', 'ru')[0]).toBe('time-relay');
    expect(find('pulsador', 'circuit', 'es')).toContain('push-button');
    // Accents optional.
    expect(find('lampara', 'circuit', 'es')[0]).toBe('indicator-light');
    expect(find('Zeitrelais', 'circuit', 'de')[0]).toBe('time-relay');
    expect(find('timer', 'circuit', 'de')[0]).toBe('time-relay');
  });

  it('scores nothing for an empty query', () => {
    expect(searchTokens('   ')).toEqual([]);
    expect(searchScore({ names: ['x'], keywords: [], id: 'x', descriptions: [] }, [])).toBe(0);
  });

  describe('everyday trade words', () => {
    // [locale, query, symbol that has to come up in a single-line diagram]
    const words: [Locale, string, string][] = [
      ['en', 'solar panel', 'pv'],
      ['en', 'solar', 'pv'],
      ['en', 'plug', 'socket-outlet'],
      ['en', 'capacitor bank', 'shunt-capacitor'],
      ['en', 'utility', 'grid-source'],
      ['en', 'main switch', 'load-switch'],
      ['en', 'ground', 'earth'],
      ['en', 'float', 'limit-switch'],
      ['en', 'two-way switch', 'changeover-contact'],
      ['es', 'magnetotérmico', 'breaker'],
      ['es', 'diferencial', 'rcd'],
      ['es', 'contador', 'energy-meter'],
      ['es', 'enchufe', 'socket-outlet'],
      ['es', 'panel solar', 'pv'],
      ['es', 'trafo', 'transformer-2w'],
      ['es', 'pararrayos', 'arrester'],
      ['es', 'boya', 'limit-switch'],
      ['es', 'flotador', 'limit-switch'],
      ['es', 'nivel', 'limit-switch'],
      ['es', 'marcha', 'push-button'],
      ['es', 'motor monofásico', 'async-motor'],
      ['es', 'conmutada', 'changeover-contact'],
      ['pt', 'IDR', 'rcd'],
      ['pt', 'DPS', 'arrester'],
      ['pt', 'tomada', 'socket-outlet'],
      ['fr', 'différentiel', 'rcd'],
      ['fr', 'va et vient', 'changeover-contact'],
      ['de', 'FI-Schalter', 'rcd'],
      ['de', 'LS-Schalter', 'breaker'],
      ['ru', 'УЗО', 'rcd'],
      ['ru', 'УЗИП', 'arrester'],
      ['ru', 'счетчик', 'energy-meter'],
      ['ja', 'ブレーカー', 'breaker'],
      ['ja', 'トランス', 'transformer-2w'],
      ['ja', 'アース', 'earth'],
      ['zh', '空气开关', 'breaker'],
      ['zh', '浪涌', 'arrester'],
      ['zh', '双电源', 'transfer-switch'],
      ['zh', '浮球', 'limit-switch'],
      ['zh', '双控', 'changeover-contact'],
      ['ar', 'لوح شمسي', 'pv'],
      ['fa', 'محافظ جان', 'rcd'],
      // Arabic keyboard letters for the Persian word.
      ['fa', 'كنتور', 'energy-meter'],
      ['he', 'מא״ז', 'breaker'],
    ];
    it.each(words)('%s: %s', (locale, query, id) => {
      // First or second: "main switch" has two equally good answers.
      expect(find(query, 'sld', locale).slice(0, 2)).toContain(id);
    });

    it('names only symbols that exist, in every language', () => {
      const ids = new Set(libraryEntries.map((e) => e.id));
      for (const kinds of Object.values(SYNONYM_TABLE.kinds)) {
        for (const kind of kinds) expect(ids).toContain(kind);
      }
      for (const words of Object.values(SYNONYM_TABLE.words)) {
        expect(Object.keys(words).length).toBeGreaterThan(25);
      }
    });

    it('a word that means something else in another language stays put', () => {
      expect(find('断路器', 'sld', 'zh')[0]).toBe('breaker');
      expect(find('断路器', 'sld', 'ja')[0]).toBe('disconnector');
    });
  });

  it('lists partial matches of a longer query below the full ones', () => {
    const palette = libraryEntries.filter((e) => entryFitsDiagramType(e, 'sld'));
    expect(find('motor starter 5 kW', 'sld')[0]).toBe('motor-starter');
    expect(find('transformer 3 phase', 'sld')[0]).toBe('transformer-2w');
    const hits = searchEntries(palette, 'main switch', 'en');
    const firstPartial = hits.findIndex((h) => !h.full);
    expect(firstPartial).toBeGreaterThan(0);
    expect(hits.slice(firstPartial).every((h) => !h.full)).toBe(true);
    // Small words are no match.
    expect(find('xyz de la', 'sld', 'es')).toEqual([]);
  });

  it('points to the other drawing type when only that one has the symbol', () => {
    const sld = libraryEntries.filter((e) => entryFitsDiagramType(e, 'sld'));
    const others = libraryEntries.filter((e) => !entryFitsDiagramType(e, 'sld'));
    const other = (q: string, locale: Locale = 'es') =>
      searchOtherType(searchEntries(sld, q, locale), others, q, locale)?.map((e) => e.id) ?? null;
    expect(other('guardamotor')).toEqual(['motor-breaker-3p']);
    expect(other('contador')).toBeNull();
    expect(other('xyzzy')).toBeNull();
  });
});
