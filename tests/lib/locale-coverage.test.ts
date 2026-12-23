/**
 * Every built-in symbol reads in every language: name, description, ratings
 * and states. A missing entry falls back to English (or to the Chinese source
 * string), which is how two busduct entries stood untranslated at the top of
 * the library in nine languages. Same for the interface text.
 */

import { describe, expect, it } from 'vitest';
import { LIBRARY } from '../../src/compiler';
import { wireParams } from '../../src/model';
import { EXTRA_LOCALES } from '../../src/i18n/locales';
import { messages, type UiTable } from '../../src/i18n/messages';

const keys = [...LIBRARY.values()].flatMap((e) => [
  `${e.id}.name`,
  ...(e.description ? [`${e.id}.desc`] : []),
  ...(e.state ?? []).map((s) => `${e.id}.state.${s.name}`),
]);
/** A rating has a name of the device's own or the common one. */
const ratings = [
  ...[...LIBRARY.values()].flatMap((e) => (e.params ?? []).map((p) => [e.id, p.name])),
  ...wireParams(undefined).map((p) => ['wire', p.name]),
];

describe('translations are complete', () => {
  for (const [locale, { library }] of Object.entries(EXTRA_LOCALES)) {
    it(`${locale}: library`, () => {
      expect(keys.filter((k) => !library[k])).toEqual([]);
      expect(ratings.filter(([id, p]) => !library[`${id}.param.${p}`] && !library[`param.${p}`])).toEqual([]);
      const ansi = Object.keys(EXTRA_LOCALES.es.library).filter((k) => k.endsWith('.ansi'));
      expect(ansi.length).toBeGreaterThan(10);
      expect(ansi.filter((k) => !library[k])).toEqual([]);
    });
    it(`${locale}: interface`, () => {
      const table = messages[locale as keyof typeof messages] as UiTable;
      expect(Object.keys(messages.en).filter((k) => !table[k as keyof UiTable])).toEqual([]);
    });
  }
});
