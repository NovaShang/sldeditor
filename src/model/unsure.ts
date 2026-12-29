/**
 * Places that could not be read for certain when a drawing was made from a
 * picture: what was drawn there, what else it could be, and where on the
 * picture it stands. Kept in the document (`DiagramMeta.unsure`), so that a
 * choice and the value it sets are one undo step and travel together.
 */

import { autoParamsOf } from '../lib/auto-params';
import type { Annotation, Bus, DiagramFile, Element, ParamValue, TextAnnotation, Wire } from './types';

export interface UnsureReading {
  value: ParamValue;
  /** Shown for it: "C16" where the value is 16. */
  text?: string;
}

export interface UnsureSpot {
  /** The number it has on the drawing, on the picture and in the list. */
  n: number;
  /** Element, busbar, wire or note. Absent: something the drawing does not hold, the
   *  value is in `value`. */
  on?: string;
  /** What of it: `name`, `label` (of a wire), `text` (of a note), `params.In`, or `rating`: trip
   *  curve and rated current of a breaker, which are read as one ("C16"). */
  prop?: string;
  /** What it is, in the user's words: "Breaker of the freezer F3". */
  what?: string;
  /** Why it is not certain. */
  why: string;
  /** What it could be. None: nothing was legible. */
  readings?: UnsureReading[];
  value?: ParamValue;
  /** The picture, by an address the host understands. */
  picture?: string;
  /** Where on it: left, top, width, height, as shares of the picture (0..1). */
  box?: [number, number, number, number];
  /** Somebody has decided. */
  done?: true;
}

type Host = Element | Bus | Wire | TextAnnotation;
const PARAM = 'params.';

/** `UnsureSpot.prop` of letter and number together. */
export const RATING = 'rating';
/** The params it stands for, in the order they are written. */
export const RATING_PARAMS = ['tripCurve', 'In'] as const;

/** "C16", "c 16 A", "16" or "C" in its halves; null when it is none of them. */
export function readRating(text: string): { tripCurve?: string; In?: number } | null {
  const m = /^\s*([a-z]?)\s*(?:(\d+(?:[.,]\d+)?)\s*A?)?\s*$/i.exec(text);
  if (!m || (!m[1] && !m[2])) return null;
  return { ...(m[1] ? { tripCurve: m[1].toUpperCase() } : {}), ...(m[2] ? { In: Number(m[2].replace(',', '.')) } : {}) };
}

/** The params `prop` stands for. */
const paramsOf = (prop: string): readonly string[] =>
  prop === RATING ? RATING_PARAMS : prop.startsWith(PARAM) ? [prop.slice(PARAM.length)] : [];

const isValue = (v: unknown): v is ParamValue => typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v));
const isBox = (b: unknown): b is UnsureSpot['box'] =>
  Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === 'number' && v >= 0 && v <= 1) && b[2] > 0 && b[3] > 0;

/** `prop` of a note. */
const TEXT = 'text';
const isNote = (a: Annotation): a is TextAnnotation => a.type === undefined || a.type === 'text';

function hostOf(d: DiagramFile, id: string, prop: string): Host | undefined {
  if (prop === TEXT) return d.annotations?.filter(isNote).find((a) => a.id === id);
  const by = (x: Host) => x.id === id;
  return d.elements.find(by) ?? d.buses?.find(by) ?? d.wires?.find(by);
}

const paramsIn = (host: Host) => (host as Element).params;

function read(host: Host, prop: string): ParamValue | undefined {
  if (prop === RATING) return RATING_PARAMS.map((p) => paramsIn(host)?.[p] ?? '').join('') || undefined;
  const v = prop.startsWith(PARAM)
    ? paramsIn(host)?.[prop.slice(PARAM.length)]
    : (host as { name?: string; label?: string; text?: string })[prop as 'name' | 'label' | 'text'];
  return v === '' || v === null ? undefined : v;
}

/** The ones that can be shown. A file may hold anything, and what a spot was
 *  about may be gone. */
export function unsureSpots(d: DiagramFile): UnsureSpot[] {
  const list: unknown = d.meta?.unsure;
  if (!Array.isArray(list)) return [];
  const seen = new Set<number>();
  return (list as (Partial<UnsureSpot> | null)[]).flatMap((s) => {
    if (!s || typeof s !== 'object' || !Number.isInteger(s.n) || seen.has(s.n!) || typeof s.why !== 'string') return [];
    if (s.on !== undefined && (typeof s.on !== 'string' || typeof s.prop !== 'string' || !hostOf(d, s.on, s.prop))) return [];
    seen.add(s.n!);
    const { box, picture, readings, what, ...rest } = s;
    const good = Array.isArray(readings) ? readings.filter((r) => isValue(r?.value)) : [];
    return [{
      ...(rest as UnsureSpot),
      ...(typeof what === 'string' ? { what } : {}),
      ...(typeof picture === 'string' ? { picture } : {}),
      ...(isBox(box) ? { box } : {}),
      ...(good.length ? { readings: good } : {}),
    }];
  });
}

/** What the drawing says there now. */
export function unsureValue(d: DiagramFile, spot: UnsureSpot): ParamValue | undefined {
  if (spot.on === undefined) return spot.value;
  const host = hostOf(d, spot.on, spot.prop!);
  return host && read(host, spot.prop!);
}

const withSpots = (d: DiagramFile, spots: UnsureSpot[]): DiagramFile => {
  const { unsure: _old, ...meta } = d.meta ?? {};
  return { ...d, meta: spots.length ? { ...meta, unsure: spots } : meta };
};

/** Spot `n` decided: it is `value`. The same value as now confirms it. */
export function withUnsureValue(d: DiagramFile, n: number, value: ParamValue): DiagramFile {
  const spot = unsureSpots(d).find((s) => s.n === n);
  if (!spot) return d;
  const same = unsureValue(d, spot) === value;
  if (same && spot.done) return d;
  const next = withSpots(
    d,
    d.meta!.unsure!.map((s) => (s?.n === n ? { ...s, ...(spot.on === undefined ? { value } : {}), done: true } : s)),
  );
  if (spot.on === undefined) return next;
  const prop = spot.prop!;
  const names = paramsOf(prop);
  const set = prop === RATING ? readRating(String(value)) : names.length ? { [names[0]]: value } : null;
  if (names.length && !set) return d;
  const put = <T extends Host>(list: T[]): T[] =>
    list.map((x) => {
      if (x.id !== spot.on) return x;
      if (!set) return same ? x : { ...x, [prop]: String(value) };
      const out: T = { ...x, params: { ...paramsIn(x), ...set } };
      // Said by somebody now, no longer worked out.
      const auto = autoParamsOf(out as Element);
      if (auto.some((p) => names.includes(p))) (out as { autoParams?: string[] }).autoParams = auto.filter((p) => !names.includes(p));
      return out;
    });
  if (prop === TEXT) return { ...next, annotations: next.annotations?.map((a) => (isNote(a) ? put([a])[0] : a)) };
  return {
    ...next,
    elements: put(next.elements),
    ...(next.buses ? { buses: put(next.buses) } : {}),
    ...(next.wires ? { wires: put(next.wires) } : {}),
  };
}

/** Everything stays as it is drawn. */
export function withUnsureKept(d: DiagramFile): DiagramFile {
  if (!unsureSpots(d).some((s) => !s.done)) return d;
  return withSpots(d, d.meta!.unsure!.map((s) => (s?.done ? s : { ...s, done: true })));
}

/** The param of `spot` was worked out by the editor. */
const isAuto = (host: Host, prop: string): boolean =>
  paramsOf(prop).some((p) => !!(host as { autoParams?: string[] }).autoParams?.includes(p));

/** One half of a rating changed says nothing about the other: decided is it
 *  with both, or with one of its readings. */
const halfDone = (was: Host, host: Host, spot: UnsureSpot): boolean =>
  spot.prop === RATING &&
  !RATING_PARAMS.every((p) => paramsIn(was)?.[p] !== paramsIn(host)?.[p]) &&
  !(Array.isArray(spot.readings) && spot.readings.some((r) => r?.value === read(host, RATING)));

/** A device without trip curves: only the current is left to ask about. */
function currentOnly(spot: UnsureSpot): UnsureSpot {
  const { readings, ...rest } = spot;
  const amps = new Set((Array.isArray(readings) ? readings : []).flatMap((r) => readRating(String(r?.value))?.In ?? []));
  return { ...rest, prop: `${PARAM}In`, ...(amps.size > 1 ? { readings: [...amps].map((value) => ({ value })) } : {}) };
}

/** Owner of a wire end: the element of a pin, or the bus or junction itself. */
const ownerOf = (end: string) => end.split('.')[0];

/** The wire that took over from `was`, which is gone: a wire gets a new id with
 *  a new end, and its cable goes along. Null when nothing took it over. */
function heirOf(was: Wire, prop: string, before: DiagramFile, after: DiagramFile): Wire | null {
  const known = new Set((before.wires ?? []).map((w) => w.id));
  let best: Wire | null = null;
  let most = 0;
  for (const w of after.wires ?? []) {
    if (known.has(w.id) || (read(w, prop) !== read(was, prop) && !(isAuto(was, prop) && isAuto(w, prop)))) continue;
    // The same pin says more than the same device, whose pins are others after
    // a change of its kind.
    const near = was.ends.reduce(
      (n, e) => n + (w.ends.includes(e) ? 3 : w.ends.some((x) => ownerOf(x) === ownerOf(e)) ? 2 : 0),
      0,
    );
    if (near > most) [best, most] = [w, near];
  }
  return best;
}

/**
 * After an edit: a spot goes with what it was about, for good (its id may be
 * given to something else), one on a wire goes on with the wire that took its
 * place, and one whose value has just been changed anywhere is decided. A value
 * the editor worked out itself decides nothing, nor does taking the value away,
 * nor an edit that brings the spot.
 *
 * `declares`: whether a kind has a param; undefined when that is not known.
 */
export function settleUnsure(
  before: DiagramFile,
  after: DiagramFile,
  declares: (kind: string, param: string) => boolean | undefined = () => undefined,
): DiagramFile {
  const list = after.meta?.unsure;
  if (!Array.isArray(list) || !list.length) return after;
  // By what they say: a host may write the whole list anew with one of them
  // changed. Marked again in other words, a spot is a new one.
  const keyOf = (s: UnsureSpot) => JSON.stringify([s?.n, s?.on, s?.prop, s?.why, s?.readings]);
  const old = new Map((Array.isArray(before.meta?.unsure) ? before.meta.unsure : []).map((s) => [keyOf(s), s]));
  let changed = false;
  const kept = list.flatMap((s) => {
    if (typeof s?.on !== 'string' || typeof s.prop !== 'string') return [s];
    let prop = s.prop;
    const was = hostOf(before, s.on, prop);
    let host = hostOf(after, s.on, prop);
    let spot = s;
    if (!host) {
      const wire = prop === TEXT ? undefined : before.wires?.find((w) => w.id === s.on);
      const heir = wire && heirOf(wire, s.prop, before, after);
      changed = true;
      if (!heir) return [];
      host = heir;
      spot = { ...s, on: heir.id };
    }
    if (!was || was === host) return [spot];
    if ('kind' in was && 'kind' in host && was.kind !== host.kind) {
      const [kind, names] = [host.kind, paramsOf(prop)];
      if (names.some((p) => declares(kind, p) === false)) {
        changed = true;
        if (prop !== RATING || declares(kind, 'In') === false) return [];
        spot = currentOnly(spot);
        prop = spot.prop!;
      }
    }
    const [then, now] = [read(was, prop), read(host, prop)];
    if (then === now) return [spot];
    if (now === undefined) {
      if (!spot.done) return [spot];
      changed = true;
      const { done: _open, ...open } = spot;
      return [open];
    }
    const brought = old.get(keyOf(s));
    if (spot.done || !brought || brought.done || isAuto(host, prop) || halfDone(was, host, spot)) return [spot];
    changed = true;
    return [{ ...spot, done: true as const }];
  });
  return changed ? withSpots(after, kept) : after;
}

/** As it is compared: "？？ｍ" is "?? m" is "?? M". */
const plain = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/** What a value may not touch where it stands inside a longer text: "16" is
 *  not in "C16", "160", "3×16" or "1.16". */
const PART = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Arabic}\p{Script=Hebrew}\p{N}×*#.,/+-]/u;
/** After it, the end of a sentence may stand. */
const ENDS = /^[.,]?(?=$|\s)/;

/** Where in `text` the value stands; null when it does not. */
function within(text: string, value: string): [number, number] | null {
  const wanted = plain(value);
  if (!wanted) return null;
  for (let from = 0; from < text.length; from++) {
    if (/\s/.test(text[from]) || (from > 0 && PART.test(text[from - 1]))) continue;
    for (let to = from + 1; to <= text.length; to++) {
      const part = plain(text.slice(from, to));
      if (part.length > wanted.length) break;
      if (part === wanted && !/\s/.test(text[to - 1]) && (ENDS.test(text.slice(to, to + 2)) || !PART.test(text[to]))) return [from, to];
    }
  }
  return null;
}

/** All that is written in a title block and the like. */
const textsIn = (x: unknown): string[] =>
  typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(textsIn) : [];

/**
 * An open spot that is about nothing on the drawing, though what it says is
 * written there once: from now on it is about that text, is numbered beside it
 * and changes it. Written in more than one place it stays as it is, as a guess
 * would send the reader to the wrong one.
 */
export function withUnsureAttached(d: DiagramFile): DiagramFile {
  const loose = unsureSpots(d).filter((s) => s.on === undefined && !s.done && s.value !== undefined);
  if (!loose.length) return d;
  type Place = { on: string; prop: string; text: string } | { text: string };
  const places: Place[] = [
    ...[...d.elements, ...(d.buses ?? []), ...(d.wires ?? [])].flatMap((x: Host): Place[] => [
      ...['name', 'label'].map((prop) => ({ on: x.id, prop, text: read(x, prop) })),
      ...Object.keys(paramsIn(x) ?? {}).map((name) => ({ on: x.id, prop: PARAM + name, text: read(x, PARAM + name) })),
    ].flatMap((p) => (typeof p.text === 'string' ? [{ ...p, text: p.text }] : []))),
    ...(d.annotations ?? []).flatMap((a): Place[] =>
      // By its id alone a number is put beside it: that has to be its own.
      isNote(a) && !hostOf(d, a.id, 'name') ? [{ on: a.id, prop: TEXT, text: a.text }] : textsIn(a).map((text) => ({ text })),
    ),
    ...textsIn([d.meta?.title, d.meta?.titleBlock, d.sheets]).map((text) => ({ text })),
  ];
  const taken = new Set(unsureSpots(d).map((s) => `${s.on} ${s.prop}`));
  const at = new Map<number, UnsureSpot>();
  for (const spot of loose) {
    const value = String(spot.value);
    const hits = places.flatMap((p) => {
      const span = within(p.text, value);
      return span ? [{ p, span }] : [];
    });
    const [{ p, span } = {} as (typeof hits)[number]] = hits;
    if (hits.length !== 1 || !('on' in p) || taken.has(`${p.on} ${p.prop}`)) continue;
    // Twice in the same text.
    if (within(p.text.slice(span[1]), value)) continue;
    taken.add(`${p.on} ${p.prop}`);
    const { value: _own, readings, ...rest } = spot;
    const put = (v: ParamValue) => p.text.slice(0, span[0]) + String(v) + p.text.slice(span[1]);
    at.set(spot.n, {
      ...rest,
      on: p.on,
      prop: p.prop,
      ...(readings
        ? { readings: readings.map((r) => ({ value: plain(String(r.value)) === plain(value) ? p.text : put(r.value), text: r.text ?? String(r.value) })) }
        : {}),
    });
  }
  return at.size ? withSpots(d, d.meta!.unsure!.map((s) => at.get(s?.n) ?? s)) : d;
}
