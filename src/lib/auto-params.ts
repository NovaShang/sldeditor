/**
 * Which params of a device or wire the editor keeps up to date by itself
 * (`autoParams`). The values are worked out in `auto-size.ts`.
 */

import type { DiagramFile, Element, Wire } from '../model';

type Host = Element | Wire;

/** Tolerant of a file somebody else wrote. */
export const autoParamsOf = (o: Host | undefined): readonly string[] => (Array.isArray(o?.autoParams) ? o.autoParams : []);

/** `o` with this list; an empty one is not stored. */
export function setAutoParams<O extends Host>(o: O, names: readonly string[]): O {
  if (names.length === autoParamsOf(o).length && names.every((n) => autoParamsOf(o).includes(n)) && (names.length || !('autoParams' in o))) return o;
  const { autoParams: _old, ...rest } = o;
  return (names.length ? { ...rest, autoParams: [...names] } : rest) as O;
}

export function onHost(d: DiagramFile, id: string, fn: <O extends Host>(o: O) => O): DiagramFile {
  let changed = false;
  const on = <O extends Host>(o: O): O => {
    if (o.id !== id) return o;
    const next = fn(o);
    if (next !== o) changed = true;
    return next;
  };
  const elements = d.elements.map(on);
  const wires = d.elements.some((e) => e.id === id) ? d.wires : d.wires?.map(on);
  return changed ? { ...d, elements, ...(wires ? { wires } : {}) } : d;
}

/** Entered by hand: these params of a device or wire stay as they are now. */
export const withManual = (d: DiagramFile, id: string, names: readonly string[]): DiagramFile =>
  onHost(d, id, (o) => setAutoParams(o, autoParamsOf(o).filter((n) => !names.includes(n))));

/** Marked as worked out, without working anything out yet. */
export const markAuto = (d: DiagramFile, id: string, names: readonly string[]): DiagramFile =>
  onHost(d, id, (o) => setAutoParams(o, [...new Set([...autoParamsOf(o), ...names])]));
