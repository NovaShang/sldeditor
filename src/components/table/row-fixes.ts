/** What puts a circuit of the table right, worked out when nothing else is
 *  going on: each takes a while, and there can be dozens. */

import { useEffect } from 'react';
import { create } from 'zustand';
import { t, useLocale } from '../../i18n';
import { numberText } from '../../i18n/number';
import type { Fix } from '../../lib/fix';
import { supplyIndex } from '../../lib/supply-graph';
import { useEditorStore } from '../../store';
import { circuitFix } from '../handin/items';
import { rowsNow } from './actions';
import type { TableRow } from './cells';

const useFound = create<{ found: Readonly<Record<string, Fix | null>> }>(() => ({ found: {} }));
const MOST = 1000;

/** The same circuit with the same figures is put right the same way. */
const keyOf = (r: TableRow): string => JSON.stringify([useLocale.getState().locale, r.circuit.ids, r.cells, r.trouble]);

const waiting = new Map<string, string>();
let running = false;

function work(): void {
  const next = waiting.entries().next();
  if (next.done) {
    running = false;
    return;
  }
  const [key, id] = next.value;
  waiting.delete(key);
  const { diagram, internal } = useEditorStore.getState();
  const { rows } = rowsNow(diagram, internal);
  const row = rows.find((r) => r.id === id);
  // Changed meanwhile: its row asks again.
  if (row && keyOf(row) === key) {
    const { locale } = useLocale.getState();
    const ix = supplyIndex(diagram, internal);
    // Its own circuits, not equal ones: they are told apart by identity.
    const circuit = ix.circuits.find((c) => c.id === id);
    const fix = circuit && circuitFix(ix, circuit, row.cells.name, t, (n, digits) => numberText(n, locale, digits));
    useFound.setState(({ found }) => ({ found: { ...(Object.keys(found).length > MOST ? {} : found), [key]: fix ?? null } }));
  }
  setTimeout(work, 0);
}

/** The fix for a row; null while it is looked for, and where there is none. */
export function useRowFix(row: TableRow, wanted: boolean): Fix | null {
  const key = wanted ? keyOf(row) : '';
  const fix = useFound((s) => s.found[key]);
  useEffect(() => {
    if (!key || useFound.getState().found[key] !== undefined) return;
    waiting.set(key, row.id);
    if (!running) {
      running = true;
      setTimeout(work, 0);
    }
  }, [key, row.id]);
  return fix ?? null;
}

export const fixOf = (row: TableRow): Fix | null => useFound.getState().found[keyOf(row)] ?? null;
