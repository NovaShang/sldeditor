import { messages } from '../../src/i18n/messages';
import { afterEach, describe, expect, it } from 'vitest';
import { t, useLocale, type Locale } from '../../src/i18n';
import { libText, setNamesFor } from '../../src/i18n/library';
import { entrySearchTexts } from '../../src/lib/library-search';
import { libraryById } from '../../src/element-library';
import { kindAndName } from '../../src/lib/part-name';

afterEach(() => {
  setNamesFor(undefined);
  useLocale.getState().setLocale('en');
});

describe('a part in words', () => {
  it('says each thing once', () => {
    expect(kindAndName('断路器 (QF)', 'F4')).toBe('断路器 F4');
    expect(kindAndName('EV 充电桩', '充电桩')).toBe('充电桩');
    expect(kindAndName('插座 / 连接器', '插座')).toBe('插座');
    expect(kindAndName('插座 / 连接器', '后厨')).toBe('插座 后厨');
    expect(kindAndName('コンセント／コネクタ', 'コンセント 3')).toBe('コンセント 3');
    expect(kindAndName('EV-Ladestation', 'Ladestation 2')).toBe('Ladestation 2');
    expect(kindAndName('EV-Ladestation', 'Ladestation')).toBe('Ladestation');
    expect(kindAndName('Load', 'Load 3')).toBe('Load 3');
    expect(kindAndName('Load', 'Loading bay')).toBe('Load Loading bay');
    expect(kindAndName('EV charger', 'EV')).toBe('EV charger EV');
    expect(kindAndName('EV charger', undefined)).toBe('EV charger');
    expect(kindAndName('FI/LS-Schalter (RCBO)', 'F7')).toBe('FI/LS-Schalter F7');
  });
});

describe('the breaker with residual current', () => {
  it('is no GFCI on an IEC drawing, in no language, and stays one on an ANSI drawing', () => {
    for (const l of Object.keys(messages) as Locale[]) {
      useLocale.getState().setLocale(l);
      setNamesFor('iec');
      const iec = libText('gfci-breaker.name');
      expect(iec, l).not.toMatch(/GFCI/);
      expect(iec, l).toContain('RCBO');
      setNamesFor('ansi');
      if (['en', 'zh', 'de', 'ar', 'fa', 'he'].includes(l)) expect(libText('gfci-breaker.name'), l).toMatch(/GFCI/);
    }
  });
  it('is found by both names', () => {
    const { names } = entrySearchTexts(libraryById['gfci-breaker'], 'zh');
    expect(names).toEqual(expect.arrayContaining(['漏电断路器 (RCBO)', 'GFCI 断路器 (RCBO)']));
  });
});

describe('Chinese beside letters', () => {
  it('has a space where the name begins or ends with them', () => {
    useLocale.getState().setLocale('zh');
    expect(t('circ.deleted', { name: 'F4 烤箱 这一路' })).toBe('删掉了 F4 烤箱 这一路');
    expect(t('circ.deleted', { name: '断路器 F4' })).toBe('删掉了断路器 F4');
    expect(t('ctx.rotateIt', { what: 'Wallbox' })).toBe('旋转 Wallbox 90°');
    expect(t('handin.missing', { n: 2, what: 'SPD', param: '电压' })).toBe('2 个 SPD 没有电压');
    useLocale.getState().setLocale('en');
    expect(t('circ.deleted', { name: 'F4' })).toBe('Deleted: F4');
  });
});
