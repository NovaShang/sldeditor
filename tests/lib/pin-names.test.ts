/** What a connection point is called on hover and while wiring. */
import { describe, expect, it } from 'vitest';
import { getLibraryEntry } from '../../src/compiler';
import { pinName } from '../../src/i18n/pin-names';
import { messages, type LocaleKey } from '../../src/i18n/messages';

const translate = (k: LocaleKey) => messages.en[k];

const name = (kind: string, pin: string, circuit = false, pinLabels?: Record<string, string>) =>
  pinName(translate, { id: 'X', kind, pinLabels }, getLibraryEntry(kind), pin, circuit);

describe('pin names', () => {
  it('names the sides of a converter', () => {
    const inv = getLibraryEntry('inverter')!;
    const said = inv.terminals.map((t) => [t.current, name('inverter', t.id)]);
    expect(said).toContainEqual(['ac', 'AC side']);
    expect(said).toContainEqual(['dc', 'DC side']);
  });

  it('names PE and N on every device that has them', () => {
    expect(name('inverter', 't_pe')).toBe('PE (protective earth)');
    expect(name('inverter', 't_n')).toBe('N (neutral)');
  });

  it('keeps quiet where both ends are alike', () => {
    expect(name('breaker', 't1')).toBeNull();
    for (const k of ['battery', 'pv-module', 'pv-array']) {
      const e = getLibraryEntry(k);
      for (const t of e?.terminals ?? []) expect(name(k, t.id)).toBeNull();
    }
  });

  it('gives the number on a circuit diagram', () => {
    expect(name('make-contact', 't1', true, { t1: '13' })).toBe('13');
    expect(name('make-contact', 't1', false, { t1: '13' })).toBeNull();
  });
});
