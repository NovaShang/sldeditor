/**
 * What a connection point is called, for the hover tag and the wire panel.
 *
 * Only pins that need telling apart have a name: the AC and DC sides of a
 * converter, PE and N, inputs and outputs. A numbered pin gives its number on
 * a circuit diagram, where that is how it is wired. For the rest — the two
 * ends of a breaker — there is nothing to say, and the answer is null.
 */

import { pinLabelOf } from '../model/diagram-type';
import type { Element, LibraryEntry } from '../model';
import type { LocaleKey } from './messages';

const BY_PIN: Record<string, LocaleKey> = {
  t_pv: 'pin.pv',
  t_bat: 'pin.battery',
  t_in: 'pin.in',
  t_out: 'pin.out',
};

export function pinName(
  t: (key: LocaleKey) => string,
  element: Element | undefined,
  entry: LibraryEntry | undefined,
  pin: string,
  circuit: boolean,
): string | null {
  const role = entry?.auxTerminals?.find((a) => a.id === pin)?.role;
  if (role) return t(role === 'pe' ? 'pin.pe' : 'pin.n');
  const own = element && circuit ? pinLabelOf(element, entry, pin)?.trim() : '';
  if (own) return own;
  const terminal = entry?.terminals.find((x) => x.id === pin);
  if (!terminal) return null;
  if (BY_PIN[pin]) return t(BY_PIN[pin]);
  // A battery or a PV module is DC at both ends: no side to tell.
  const sides = new Set(entry?.terminals.map((x) => x.current));
  return terminal.current && sides.size > 1 ? t(terminal.current === 'ac' ? 'pin.ac' : 'pin.dc') : null;
}
