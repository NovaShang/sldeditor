/** Numbers the editor works out, as they are written in its language. What is on
 *  the drawing is left as the drawing has it. */

import { useCallback } from 'react';
import { useLocale, type Locale } from './index';

const COMMA: ReadonlySet<Locale> = new Set<Locale>(['de', 'es', 'fr', 'pt', 'ru']);

/** With `digits` behind the mark, or as many as it has. */
export function numberText(n: number, locale: Locale, digits?: number): string {
  const s = digits === undefined ? String(Number(n.toPrecision(6))) : n.toFixed(digits);
  return COMMA.has(locale) ? s.replace('.', ',') : s;
}

/** The same outside a component, of digits that are rounded already. */
export const decimalText = (digits: string): string =>
  COMMA.has(useLocale.getState().locale) ? digits.replace('.', ',') : digits;

export function useNumberText(): (n: number, digits?: number) => string {
  const locale = useLocale((s) => s.locale);
  return useCallback((n, digits) => numberText(n, locale, digits), [locale]);
}
