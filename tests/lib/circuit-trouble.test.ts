import { describe, expect, it } from 'vitest';
import { useLocale, t } from '../../src/i18n';
import { troublesOf, troubleText } from '../../src/lib/circuit-trouble';
import { sizeCircuit, type SizingInput } from '../../src/lib/sizing';

const wrong = (input: Partial<SizingInput>) => troublesOf(sizeCircuit({ standard: undefined, phases: 3, volts: 400, loadKind: 'load', ...input } as SizingInput));

describe('what is wrong with a breaker or a cable', () => {
  it('too small for the load, or only short of reserve', () => {
    // 11 kW at 0.9 are 17.6 A; a motor takes 1.25 of it.
    expect(wrong({ kw: 11, fixed: { breaker: 16 } })).toEqual([{ sort: 'device-below-load' }]);
    expect(wrong({ kw: 11, fixed: { breaker: 20 } })).toEqual([]);
    const [motor] = wrong({ kw: 11, loadKind: 'async-motor', fixed: { breaker: 20 } });
    expect(motor.sort).toBe('device-reserve');
    expect(motor.needs).toBeCloseTo(22.05, 1);
    // NEC, hours at full load: 125 %.
    expect(wrong({ standard: 'ansi', volts: 208, kw: 5.4, fixed: { breaker: 20 } })[0]).toMatchObject({ sort: 'device-reserve' });
  });

  it('a cable that is too thin for the load, for the breaker, or for the reserve', () => {
    expect(wrong({ kw: 30, fixed: { breaker: 63, size: '5G2.5' } })[0].sort).toBe('cable-below-load');
    expect(wrong({ kw: 5, fixed: { breaker: 63, size: '5G2.5' } })[0].sort).toBe('cable-below-device');
  });

  it('in words, with the figure and how many more', () => {
    useLocale.setState({ locale: 'zh' });
    expect(troubleText([{ sort: 'device-reserve', needs: 22.05 }], t)).toBe('断路器余量不够，至少要 22.1 A。');
    expect(troubleText([{ sort: 'device-below-load' }, { sort: 'drop-above-limit' }, { sort: 'cable-below-device' }], t)).toBe('3 处问题：断路器比负荷电流小。');
    useLocale.setState({ locale: 'en' });
    expect(troubleText([{ sort: 'cable-reserve', needs: 40 }], t)).toBe('The cable has too little reserve: it has to carry 40 A.');
  });
});
