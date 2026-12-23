/**
 * Which params of a drawing are printed, kept up to date by its edits.
 *
 * Params declared with `showOnCanvas: 'listed'` print only where the object
 * lists them (`labelParams`). A file from before their declaration may hold a
 * value under such a name that was never on the drawing, and opening it must
 * not put it there. An edit that fills one in does, whoever makes it: the
 * property panel, an assistant, a host.
 */

import type { Bus, DiagramFile, Element, LibraryEntry, LibraryParamField, Wire } from '../model';
import { wireParams } from '../model/wire-params';
import { withSizeUnit } from '../model/wire-params';
import { givenParam, isParamPrinted, isPrintedAnew, unlistedParams, type ParamHost } from '../lib/param-labels';
import { libraryById } from '../element-library';

type Host = ParamHost & { id: string; kind?: string };

function fieldsOf(d: DiagramFile): (o: Host) => readonly LibraryParamField[] {
  const custom = new Map<string, LibraryEntry>((d.customKinds ?? []).map((k) => [k.id, k]));
  return (o) => (o.kind ? (libraryById[o.kind] ?? custom.get(o.kind))?.params ?? [] : []);
}
const busFields = () => libraryById.busbar?.params ?? [];
const wireFields = () => wireParams(undefined);

/** `list` with `fn` applied; the same array when nothing changed. */
function mapped<T>(list: T[] | undefined, fn: (o: T) => T): T[] | undefined {
  let changed = false;
  const out = list?.map((o) => {
    const next = fn(o);
    if (next !== o) changed = true;
    return next;
  });
  return changed ? out : list;
}

function mapHosts(
  d: DiagramFile,
  fn: <T extends Host>(o: T, fields: readonly LibraryParamField[]) => T,
): DiagramFile {
  const of = fieldsOf(d);
  const elements = mapped<Element>(d.elements, (e) => (e.params ? fn(e, of(e)) : e))!;
  const buses = mapped<Bus>(d.buses, (b) => (b.params ? fn(b, busFields()) : b));
  const wires = mapped<Wire>(d.wires, (w) => (w.params ? fn(w, wireFields()) : w));
  if (elements === d.elements && buses === d.buses && wires === d.wires) return d;
  return { ...d, elements, ...(buses ? { buses } : {}), ...(wires ? { wires } : {}) };
}

/** The same drawing with every value that is not printed marked so. For copying
 *  its parts or putting it in place of another through `dispatch` (`copying`),
 *  so is every value that would print otherwise if it were entered today. */
export function keepLabelParams(d: DiagramFile, copying = false): DiagramFile {
  return mapHosts(d, (o, fields) =>
    o.labelParams === undefined &&
    (unlistedParams(fields, o).length > 0 || (copying && fields.some((f) => isPrintedAnew(f, givenParam(o.params, f.name)))))
      ? { ...o, labelParams: [] }
      : o,
  );
}

/** `after`, an edit of `before`, with the params it filled in listed, and with
 *  the unit written to every cross-section it entered. An object whose list
 *  the edit wrote itself is left as it is. */
export function settleLabelParams(before: DiagramFile, after: DiagramFile): DiagramFile {
  const [std, stdWas] = [after.meta?.symbolStandard, before.meta?.symbolStandard];
  if (after.elements === before.elements && after.buses === before.buses && after.wires === before.wires && std === stdWas) return after;
  const was = new Map<string, Host>();
  for (const list of [before.elements, before.buses ?? [], before.wires ?? []]) {
    for (const o of list as Host[]) was.set(o.id, o);
  }
  const of = fieldsOf(before);
  return mapHosts(after, (o, fields) => {
    const prev = was.get(o.id);
    const changed = (name: string) => !prev || givenParam(prev.params, name) !== givenParam(o.params, name);
    /** A size printed without a unit had that of the drawing it was on. */
    const withUnit = <W extends Host>(w: W): W => {
      const size = fields.some((f) => f.conductor) && w.labelParams?.includes('size') ? givenParam(w.params, 'size') : undefined;
      const text = size === undefined ? undefined : withSizeUnit(String(size), changed('size') ? std : stdWas);
      return text === undefined || text === size || !(changed('size') || std !== stdWas) ? w : { ...w, params: { ...w.params, size: text } };
    };
    if (prev === o || o.labelParams !== prev?.labelParams) return withUnit(o);
    const listed = o.labelParams ?? [];
    const add = unlistedParams(fields, o).filter((f) => {
      if (!prev || givenParam(prev.params, f.name) !== o.params![f.name]) return true;
      // Turned into another device: what the drawing showed stays on it.
      const then = prev.kind !== o.kind && of(prev).find((p) => p.name === f.name);
      return !!then && isParamPrinted(then, prev);
    });
    for (const f of fields) {
      if (!listed.includes(f.name) && changed(f.name) && isPrintedAnew(f, givenParam(o.params, f.name))) add.push(f);
    }
    return withUnit(add.length ? { ...o, labelParams: [...listed, ...add.map((f) => f.name)] } : o);
  });
}
