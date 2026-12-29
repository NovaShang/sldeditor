/**
 * What is wrong with the breaker and the cable of a circuit, by the sizing
 * tables. Read by `health/problems.ts`, which everything that shows it goes by.
 */

import type { SizingResult, SizingWarning } from './sizing';

const TROUBLE: readonly SizingWarning[] = ['device-below-load', 'device-above-limit', 'cable-below-device', 'drop-above-limit'];

export const troubleOf = (r: SizingResult | null): SizingWarning[] => (r?.status === 'sized' ? r.warnings.filter((w) => TROUBLE.includes(w)) : []);

/** What of it is wrong. A device or a cable that carries the load and is short
 *  only of what the rules add to it (125 %, what a motor loses) is short of
 *  reserve, which is not the same as too small. */
export type TroubleSort = 'device-below-load' | 'device-reserve' | 'device-above-limit' | 'cable-below-load' | 'cable-below-device' | 'cable-reserve' | 'drop-above-limit';
export interface Trouble {
  sort: TroubleSort;
  /** Amps it has to have. */
  needs?: number;
}

export function troublesOf(r: SizingResult | null): Trouble[] {
  if (r?.status !== 'sized') return [];
  return troubleOf(r).map((w): Trouble => {
    const { amps, breaker, cable, needs } = r;
    if (w === 'device-below-load') return breaker.amps >= amps * 0.999 ? { sort: 'device-reserve', needs: needs.device } : { sort: w };
    if (w !== 'cable-below-device' || !cable) return { sort: w as TroubleSort };
    if (cable.ampacity < amps * 0.999) return { sort: 'cable-below-load' };
    // The breaker of an American motor may be larger than its cable carries.
    if (cable.ampacity < breaker.amps * 0.999 && !r.assumptions.shortCircuitOnly) return { sort: w };
    return { sort: 'cable-reserve', needs: needs.cable };
  });
}

type T = (key: `warn.${TroubleSort | 'device-reserveOf' | 'cable-reserveOf' | 'several'}`, params?: Record<string, string | number>) => string;
/** The first of them in words, and how many there are. */
export function troubleText(all: readonly Trouble[], t: T): string {
  const [first] = all;
  if (!first) return '';
  const { sort, needs } = first;
  const text = needs !== undefined && (sort === 'device-reserve' || sort === 'cable-reserve') ? t(`warn.${sort}Of`, { a: String(Math.ceil(needs * 10 - 0.001) / 10) }) : t(`warn.${sort}`);
  // In front: a narrow column cuts off the end.
  return all.length > 1 ? t('warn.several', { n: all.length, text }) : text;
}

/** Dismissed and remembered by this. `id`: its device, else its first member. */
export const troubleKey = (id: string, trouble: readonly SizingWarning[]): string => `circuit:${id}:${trouble.join('+')}`;
