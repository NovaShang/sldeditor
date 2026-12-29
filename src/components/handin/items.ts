/**
 * What to look at before a drawing leaves the editor, in three parts: what is
 * wrong, what is not filled in, how it comes out on paper. Reads only.
 *
 * A false alarm costs more than one missed, so:
 *  - What is wrong comes from the drawing check (no notes, nothing the user has
 *    marked as intentional) and from the sizing tables, as in the circuit card.
 *  - A value counts as missing where the drawing gives it for others of the
 *    same sort. Where it gives none at all, that is how the drawing is made: it
 *    is listed, but does not open the card (`quiet`).
 */

import { compile } from '../../compiler';
import type { InternalModel } from '../../compiler/internal-model';
import { problemSteps, type Problem } from '../../health/problems';
import { issueText, plainKindName, targetName } from '../../health/present';
import { CURRENT_RATED_KINDS, LOAD_KINDS, SERIES_PINS } from '../../health/roles';
import type { HealthIssue } from '../../health';
import type { LocaleKey } from '../../i18n';
import { paramName } from '../../i18n/library';
import { boardSupply } from '../../lib/add-circuits';
import { sizingOf, workOut } from '../../lib/auto-size';
import { onHost, withManual } from '../../lib/auto-params';
import { isFeedingBus } from '../../lib/circuit-branches';
import { lacksPower, shownName, takesPower, type Circuit } from '../../lib/circuit-list';
import type { Fix } from '../../lib/fix';
import { cableRuns } from '../../lib/cable-list';
import { cableNames, isExisting, mainRatingOf, ratingOf, ratioOf } from '../../lib/material-list';
import { givenParam } from '../../lib/param-labels';
import { advisePrint, checkPrint, frameTrouble, labelHeight, offSheetIds, outsideFrame, overlappingLabels, printedLabels, sheetInkBox } from '../../lib/print-check';
import { troubleOf, troubleText, type TroubleSort } from '../../lib/circuit-trouble';
import { residualKey, residualOpen } from '../../lib/residual';
import type { SizingResult } from '../../lib/sizing';
import { sheetFrame } from '../../model/sheet';
import { fixesFor, mainSwitchOf, withRating, type MainSwitchProblem } from '../../lib/supply';
import { boardBehind, supplyIndex, type SupplyIndex } from '../../lib/supply-graph';
import { ampsRounded } from '../../lib/amps-text';
import {
  clampSheetScale,
  DEFAULT_LABEL_FONT,
  isCircuitDiagram,
  labelFontForPrint,
  MM_PER_UNIT,
  PAPER_LABEL,
  paperMm,
  printedSizeText,
  sheetRect,
  unsureSpots,
  type DiagramFile,
  type Element,
  type PaperId,
  type Sheet,
  type TitleBlockField,
} from '../../model';
import { createEditorStore, type EditorState } from '../../store/store';
import { factorText, overText } from '../feeder/load-said';
import type { Locale } from '../../i18n';
import { numberText } from '../../i18n/number';
import { indexRunsOver } from '../../lib/contact-index';
import { resolveLabelFontSize } from '../../lib/element-labels';
import { sentences } from '../../lib/utils';

export type HandinPart = 'fix' | 'fill' | 'page';

/** One thing of an item that stands for several. */
export interface HandinOne {
  /** Dismissed and remembered by this. */
  key: string;
  /** Dismissed by one of these as well. */
  also?: readonly string[];
  /** "P7 breaker too small": left as it is, it is still said on the card. */
  short?: string;
  /** To go to: elements, busbars, wires. */
  ids: string[];
  name: string;
  /** The field to fill in, of the element, busbar or wire `ids[0]`; 'name' is
   *  its name. `unit`: entered in this one, whatever the document stores. */
  field?: { name: string; unit?: string };
  /** More about this one, said when it is looked at. */
  detail?: string;
  /** What puts it right, worked out when it is looked at: it takes a while. */
  find?: () => Found;
  /** Sheet to go to, from 0, where there is nothing to point at. */
  sheet?: number;
  /** A cell of the title block, on these sheets. */
  cell?: { field: TitleBlockField; sheets: string[] };
}

/** The change that puts it right, or why there is none to offer. */
export interface Found {
  fix?: Fix;
  why?: string;
}

export interface HandinItem {
  id: string;
  part: HandinPart;
  title: string;
  detail?: string;
  /** What it is about, one by one; the first is what a press goes to when
   *  there is only one. */
  ones: HandinOne[];
  find?: () => Found;
  /** Sheet to go to, from 0, where nothing on it can be pointed at. */
  sheet?: number;
  /** Listed, and no reason to open the card. */
  quiet?: true;
  /** No numbers on the drawing. */
  unmarked?: true;
  /** One of the problems (`health/problems.ts`), which the checks list. */
  problem?: true;
  /** Of the drawing check, for its events. */
  issue?: HealthIssue;
}

export interface Handin {
  items: HandinItem[];
  /** The same, marked as intentional: what is left of it is above. */
  dismissed: HandinItem[];
  /** Smallest text on the sheets, where it is large enough: "2.5 mm". */
  smallest?: string;
  /** Currents or cables were looked at: by this standard. */
  standard?: string;
}

type T = (key: LocaleKey, params?: Record<string, string | number>) => string;
type LibT = (key: string, fallback?: string) => string;
/** With its title for however many of it are left. */
type Draft = Omit<HandinItem, 'title'> & { title: string | ((n: number) => string) };

/** More of a sort than this are one line that unfolds. */
const MAX_LINES = 2;

/** What an action of the store makes of a drawing, for the preview. */
const viaStore = (act: (s: EditorState) => void) => (d: DiagramFile): DiagramFile => {
  const store = createEditorStore();
  store.setState({ diagram: d, internal: compile(d) });
  act(store.getState());
  return store.getState().diagram;
};

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
/** A name or a figure in a sentence that may run the other way: in one piece. */
const whole = (s: string, t: T): string => (s && RTL.test(s + t('handin.title')) ? `\u2068${s}\u2069` : s);

type N = (n: number, digits?: number) => string;
/** Work with places to pause in: a large drawing must not hold up the page. */
type Steps<R> = Generator<undefined, R, undefined>;
/** The same rounding as in the table. */
const oneOf = (n: number) => Math.round(n * 10) / 10;

// ── what is wrong ───────────────────────────────────────────────────────

/** The least that puts a circuit right: another device, another cable, or
 *  both. None when that leaves anything to complain about. */
export function circuitFix(ix: SupplyIndex, c: Circuit, name: string, t: T, n: N): Fix | undefined {
  const { d, m } = ix;
  const device = c.device && m.elements.get(c.device.id)?.element;
  const isWire = (o: object | undefined) => !!o && 'ends' in o;
  const tries: [boolean, boolean][] = [[true, false], [false, true], [true, true]];
  for (const [other, thicker] of tries) {
    const made = workOut(ix, (x) => x === c, (o) =>
      !o ? [] : isWire(o) ? (thicker && givenParam(o.params, 'size') !== undefined ? ['size'] : []) : other ? ['In', 'tripCurve'] : []);
    const amps = other && device ? Number(made.devices.get(device.id)?.In) || undefined : undefined;
    const cables = [...made.cables].flatMap(([id, v]) => (typeof v.size === 'string' ? [{ id, size: v.size }] : []));
    if ((other && !amps) || (thicker && !cables.length)) continue;
    const frame = Number(givenParam(device?.params, 'frame'));
    if (amps && frame && amps > frame) continue;
    const apply = (doc: DiagramFile): DiagramFile => {
      let next = amps && device ? withRating(doc, device.id, amps) : doc;
      for (const { id, size } of cables) {
        next = withManual(onHost(next, id, (o) => ({ ...o, params: { ...o.params, size } })), id, ['size']);
      }
      return next;
    };
    const after = apply(d);
    const r = sizingOf(after, compile(after), c.ids[0]);
    if (r?.status !== 'sized' || troubleOf(r).length || r.warnings.length || !r.cable) continue;
    const changes: string[] = [];
    const label: string[] = [];
    if (amps && device) {
      changes.push(whole(`${String(givenParam(device.params, 'In'))} A → ${amps} A`, t));
      label.push(whole(`${amps} A`, t));
    }
    for (const size of new Set(cables.map((x) => x.size))) {
      const was = d.wires?.find((w) => w.id === cables.find((x) => x.size === size)!.id)?.params?.size;
      changes.push(whole(`${was} → ${size}`, t));
      label.push(whole(size, t));
    }
    return {
      id: `circuit:${c.id}:${label.join()}`,
      label: t('handin.changeTo', { to: label.join(t('contacts.comma')) }),
      change: `${whole(name, t)}: ${changes.join(t('contacts.comma'))}`,
      // Thicker is not yet thick enough: the rest of the length is not known.
      result: [figures(r, amps ?? Number(givenParam(device?.params, 'In')), t, n), !r.drop && r.assumptions.lengthOpen && t('tbl.lacks.part')].filter(Boolean).join(t('handin.semicolon')),
      targets: [...(amps && device ? [device.id] : []), ...cables.map((x) => x.id)],
      apply,
    };
  }
  return undefined;
}

/** "Load 20.2 A, breaker 25 A, cable carries 27 A." */
function figures(r: Extract<SizingResult, { status: 'sized' }>, amps: number, t: T, n: N, cable = true): string {
  return [
    t('handin.load', { amps: n(ampsRounded(r.amps, amps || undefined), 1) }),
    amps > 0 && t('handin.device', { amps: n(amps) }),
    cable && r.cable && t('handin.cable', { cable: r.cable.text, amps: n(r.cable.ampacity) }),
    r.drop && r.drop.percent > r.drop.limit && t(r.drop.atLeast ? 'handin.dropAtLeast' : 'handin.drop', { percent: n(oneOf(r.drop.percent)), limit: n(r.drop.limit) }),
  ].filter(Boolean).join(t('contacts.comma'));
}

/** Three of a sort and more are one line; each keeps what there is to say. */
function gathered(id: string, title: (n: number) => string, list: readonly Draft[]): Draft[] {
  if (list.length <= MAX_LINES) return [...list];
  return [{ id, part: list[0].part, title, ones: list.map((i): HandinOne => ({
    ...i.ones[0],
    ...(i.detail || typeof i.title === 'string' ? { detail: i.detail ?? (i.title as string) } : {}),
    ...(i.find ? { find: i.find } : {}),
  })) }];
}

/** What it says of itself, in one line. */
export function problemText(p: Exclude<Problem, { sort: 'issue' }>, d: DiagramFile, m: InternalModel, t: T, n: N): string {
  if (p.sort === 'twins') return t(p.ids.length > 2 ? 'handin.twinsMany' : 'handin.twins', { name: p.tag, n: p.ids.length });
  if (p.sort === 'circuit') return troubleText(p.wrong, t);
  const own = shownName(m.elements.get(p.over.switchId)!.element);
  return overText(t, n, p.over.level, p.over.switchId === mainSwitchOf(d, m, p.over.busId) ? t('main.switch', { name: own }) : own);
}

/** What the sizing tables and the names say; what the drawing check says is
 *  put into words in `issueDrafts`. */
function problemDrafts(d: DiagramFile, m: InternalModel, problems: readonly Problem[], t: T, n: N): Draft[] {
  const items: Draft[] = [];
  const others: Draft[] = [];
  const sorts = new Map<TroubleSort, Draft[]>();
  /** The numbers in these texts, in the way of the language. */
  const local: T = (key, params) => t(key, params && Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === 'number' ? n(v) : v])));
  const mainFix = (over: MainSwitchProblem) => (): Found => {
    const { fixes, say } = fixesFor(d, over.level, local);
    return { ...(fixes[0] ? { fix: fixes[0] } : {}), ...(say ? { why: say } : {}) };
  };
  for (const p of problems) {
    if (p.sort === 'issue') continue;
    const [id] = p.ids;
    const text = problemText(p, d, m, t, n);
    if (p.sort === 'twins') {
      items.push({ id: `twins:${id}`, part: 'fix', title: text, ones: [{ key: p.id, ids: p.ids, name: p.tag }] });
      continue;
    }
    if (p.sort === 'main') {
      const factors = factorText(t, n, p.over.level);
      others.push({
        id: `main:${id}`,
        part: 'fix',
        title: text,
        ...(factors ? { detail: factors } : {}),
        ones: [{ key: p.id, ids: p.ids, name: shownName(m.elements.get(id)!.element), short: t('tbl.mainOver', { name: whole(shownName(m.elements.get(id)!.element), t), rating: n(p.over.rating) }) }],
        find: mainFix(p.over),
      });
      continue;
    }
    const { circuit: c, over } = p;
    const name = [c.device?.name, c.load].filter(Boolean).join(' ');
    const amps = Number(givenParam(c.device && m.elements.get(c.device.id)?.element.params, 'In'));
    const list = sorts.get(p.wrong[0].sort) ?? [];
    sorts.set(p.wrong[0].sort, list);
    list.push({
      id: `circuit:${id}`,
      part: 'fix',
      title: `${whole(name, t)}${t('handin.colon')}${text}`,
      detail: figures(p.sized, amps, t, n, p.trouble.includes('cable-below-device')),
      ones: [{ key: p.id, ...(p.also ? { also: p.also } : {}), ids: p.ids, name, short: `${whole(c.device?.name ?? name, t)} ${p.wrong.map((w) => t(`fault.${w.sort}`)).join(t('contacts.comma'))}` }],
      find: () => {
        const fix = circuitFix(supplyIndex(d, m), c, c.device?.name ?? name, t, n);
        return fix ? { fix } : over ? mainFix(over)() : { why: t('handin.whyCircuit') };
      },
    });
  }
  items.push(...gathered('mains', (k) => t('handin.mains', { n: k }), others.map((i) => (others.length > MAX_LINES ? { ...i, detail: sentences([i.title as string, i.detail]) } : i))));
  for (const [sort, list] of sorts) {
    items.push(...gathered(`circuits:${sort}`, (k) => t('handin.times', { what: t(`warn.${sort}`).replace(/[。.]$/, ''), n: k }), list));
  }
  return items;
}

/** What the drawing check says. Dismissed ones as well: they are told apart
 *  by `split`. */
function issueDrafts(m: InternalModel, problems: readonly Problem[], t: T): Draft[] {
  const items: Draft[] = [];
  const issues = problems.flatMap((p) => (p.sort === 'issue' ? [p.issue] : []));
  const byCode = new Map<string, HealthIssue[]>();
  for (const i of issues) {
    const key = `${i.code}${i.dismissed ? '\u0000off' : ''}`;
    byCode.set(key, [...(byCode.get(key) ?? []), i]);
  }
  for (const [key, list] of byCode) {
    const { code } = list[0];
    const one = (i: HealthIssue): HandinOne => ({ key: i.id, ids: i.wire ? [i.wire.id, ...i.targets] : i.targets, name: i.targets[0] ? targetName(m, i.targets[0], t) : '' });
    // A drawing whose wires all stop short would bury everything else.
    if (list.length > MAX_LINES) {
      const routes = list.filter((i) => i.reroute === 'route' && !i.dismissed);
      items.push({
        id: `check:${key}`,
        part: 'fix',
        title: (n) => t('handin.times', { what: t(`health.label.${code}` as LocaleKey), n }),
        ones: list.map((i) => ({ ...one(i), detail: issueText(t, m, i), ...(i.dismissed ? {} : withFix(i, t)) })),
        ...(code.startsWith('wire-') && routes.length === list.length ? { find: () => ({ fix: rerouted(routes, t) }) } : {}),
      });
      continue;
    }
    for (const i of list) items.push({ id: i.id, part: 'fix', title: issueText(t, m, i), ones: [one(i)], issue: i, ...(i.dismissed ? {} : withFix(i, t)) });
  }
  return items;
}

function rerouted(issues: HealthIssue[], t: T): Fix {
  const ids = [...new Set(issues.map((i) => i.wire!.id))];
  return {
    id: `reroute:${ids.join()}`,
    label: t(issues[0].reroute === 'path' ? 'health.reroutePath' : 'health.reroute'),
    change: t('handin.rerouted'),
    targets: ids,
    apply: viaStore((s) => s.rerouteWires(ids)),
  };
}

/** What the checks panel offers for it, with a preview. */
function withFix(i: HealthIssue, t: T): { find?: () => Found } {
  if (i.reroute) return { find: () => ({ fix: rerouted([i], t) }) };
  const joins = i.data?.joins;
  if (i.code !== 'looks-joined' || typeof joins !== 'string') return {};
  const from = i.data?.from as string | undefined;
  return {
    find: () => ({ fix: {
      id: `connect:${i.id}`,
      label: t('health.connect'),
      change: t('handin.joined'),
      targets: i.wire ? [i.wire.id, ...i.targets] : i.targets,
      apply: viaStore((s) => {
        if (i.wire && from && !from.includes('.')) s.putJunctionOnWire(from, i.wire.id, i.wire.at);
        else if (i.wire) s.addJunction(i.wire.at, i.wire.id);
        else if (from?.includes('.')) s.addWire(from, joins);
        else s.mergeJunctionInto(i.targets[0], joins);
      }),
    } }),
  };
}

// ── what is not filled in ───────────────────────────────────────────────

/** Protective devices and switches whose rating is read together. */
const RATED = new Set([...CURRENT_RATED_KINDS, 'breaker-3p', 'fuse-3p', 'mcb-1pn', 'rcd-4p', 'motor-breaker-3p', 'fuse-switch-disconnector', 'load-switch', 'switch-disconnector-3p']);
const UNITS = new Set(['transformer-2w', 'transformer-3w', 'ups', 'genset', 'inverter']);

function* missing(d: DiagramFile, m: InternalModel, t: T, libT: LibT): Steps<Draft[]> {
  const items: Draft[] = [];
  const add = (id: string, title: Draft['title'], ones: HandinOne[], some: boolean) => {
    if (ones.length) items.push({ id, part: 'fill', title, ones, ...(some ? {} : { quiet: true as const }) });
  };
  const standard = d.meta?.symbolStandard;
  const spots = unsureSpots(d).filter((s) => !s.done);
  if (spots.length) {
    add('unsure', (n) => t('handin.unsure', { n }), spots.map((s) => ({ key: `unsure:${s.n}`, ids: s.on ? [s.on] : [], name: `${s.n} ${s.what ?? ''}`.trim() })), true);
  }

  // What is there already is nobody's to choose.
  const elements = [...m.elements.values()].filter((r) => !isExisting(r.element)).map((r) => ({ e: r.element, fields: r.libraryDef?.params ?? [] }));
  const single = isCircuitDiagram(d) ? null : supplyIndex(d, m);
  yield;
  // One that stands for a board on another sheet has the sum of what is there.
  // Where nothing is, that board is where to go.
  const boards = new Map(single ? elements.filter(({ e }) => single.standIns.has(e.id)).map(({ e }) => [e.id, boardBehind(single, e.id)!]) : []);
  const families: ((e: Element) => boolean)[] = [(e) => RATED.has(e.kind), (e) => UNITS.has(e.kind), (e) => LOAD_KINDS.has(e.kind)];
  for (const inFamily of families) {
    const all = elements.filter(({ e, fields }) => inFamily(e) && mainRatingOf(fields));
    const bare = all.filter(({ e, fields }) => !boards.has(e.id) && (takesPower(m, e.id) ? lacksPower(m, e.id) : ratingOf(e, fields) === undefined && !/\d\s*[-–~]\s*\d+\s*(k|M)?(A|W)\b/.test(e.name ?? '')));
    const some = bare.length < all.length;
    const byKind = new Map<string, typeof bare>();
    for (const x of bare) byKind.set(x.e.kind, [...(byKind.get(x.e.kind) ?? []), x]);
    for (const [kind, list] of byKind) {
      const field = mainRatingOf(list[0].fields)!;
      const unit = field.unit === 'MW' ? 'kW' : field.unit === 'MVA' ? 'kVA' : field.unit;
      add(
        `missing:${kind}:${field.name}`,
        (n) => t('handin.missing', { n, what: plainKindName(kind, m.library.get(kind)?.name), param: field.name === 'P' ? t('circ.power') : paramName(libT, kind, field, standard) }),
        list.map(({ e }) => ({ key: `missing:${field.name}:${e.id}`, ids: [e.id], name: shownName(e), field: { name: field.name, ...(unit ? { unit } : {}) } })),
        some,
      );
    }
  }

  const bareBoards = elements.flatMap(({ e }) => (boards.get(e.id)?.loads === 0 ? [{ e, at: boards.get(e.id)!.incomer ?? e.id }] : []));
  add(
    'missing:board',
    (n) => t('handin.noLoads', { n }),
    bareBoards.map(({ e, at }) => ({ key: `missing:board:${at}`, ids: [at], name: shownName(e) })),
    bareBoards.length < boards.size,
  );

  for (const kind of ['ct', 'pt']) {
    const all = elements.filter(({ e, fields }) => e.kind === kind && fields.some((f) => f.name === 'ratio'));
    const bare = all.filter(({ e, fields }) => !ratioOf(e, fields));
    const field = bare[0]?.fields.find((f) => f.name === 'ratio');
    if (!field) continue;
    add(
      `missing:${kind}:ratio`,
      (n) => t('handin.missing', { n, what: plainKindName(kind, m.library.get(kind)?.name), param: paramName(libT, kind, field, standard) }),
      bare.map(({ e }) => ({ key: `missing:ratio:${e.id}`, ids: [e.id], name: shownName(e), field: { name: 'ratio' } })),
      bare.length < all.length,
    );
  }

  // A switch or a load without a name prints as its id, "e12".
  if (d.meta?.labelMode !== 'off') {
    const named = elements.filter(({ e }) => (SERIES_PINS[e.kind] || LOAD_KINDS.has(e.kind)) && !e.labelHidden);
    const bare = named.filter(({ e }) => !e.name?.trim());
    add(
      'missing:name',
      (n) => t('handin.noName', { n }),
      bare.map(({ e }) => ({ key: `missing:name:${e.id}`, ids: [e.id], name: `${plainKindName(e.kind, m.library.get(e.kind)?.name)} (${e.id})`, field: { name: 'name' } })),
      bare.length < named.length,
    );
  }

  // One quiet line. UL knows no types.
  const untyped = standard === 'ansi' ? [] : elements.filter(({ e, fields }) => fields.some((f) => f.name === 'rcdType') && givenParam(e.params, 'rcdType') === undefined);
  if (untyped.length) {
    items.push({
      id: 'missing:rcdType',
      part: 'fill',
      title: (n) => t(n === 1 ? 'handin.noRcdTypeOne' : 'handin.noRcdType', { n }),
      ones: untyped.map(({ e }) => ({ key: `missing:rcdType:${e.id}`, ids: [e.id], name: shownName(e) })),
      quiet: true,
      unmarked: true,
    });
  }

  const circuit = isCircuitDiagram(d);
  yield;

  const bars = circuit ? [] : [...m.buses.values()].filter(({ bus }) => isFeedingBus(m, bus.id));
  if (bars.length && elements.some(({ e }) => LOAD_KINDS.has(e.kind))) {
    const ix = supplyIndex(d, m);
    const without = bars.filter(({ bus }) => !ix.kvAt(bus.id));
    add(
      'missing:Un',
      (n) => t('handin.noVoltage', { n }),
      without.map(({ bus }) => ({ key: `missing:Un:${bus.id}`, ids: [bus.id], name: bus.name?.trim() ? shownName(bus) : t('health.bus'), field: { name: 'Un', unit: 'kV' } })),
      without.length < bars.length,
    );
  }

  yield;
  const runs = cableRuns(d, m);
  yield;
  if (!runs.length) return items;
  const nameOf = cableNames(d, m);
  const bare = runs.filter((r) => r.meters === undefined);
  add(
    'missing:length',
    (n) => t('handin.noLength', { n }),
    bare.map((r) => ({
      key: `missing:length:${r.wires[0].id}`,
      ids: r.wires.map((w) => w.id),
      name: [nameOf(r.wires[0]), r.spec].filter(Boolean).join(' '),
      field: { name: 'length', unit: 'm' },
    })),
    bare.length < runs.length,
  );
  // Nothing to type here: "4" would take the place of the size.
  const cores = runs.filter((r) => r.coresOpen);
  add(
    'missing:cores',
    (n) => t('handin.noCores', { n }),
    cores.map((r) => ({
      key: `missing:cores:${r.wires[0].id}`,
      ids: r.wires.map((w) => w.id),
      name: [nameOf(r.wires[0]), r.spec].filter(Boolean).join(' '),
    })),
    false,
  );
  if (circuit) return items;
  // Circuits with a load whose cable says nothing, where most of them do.
  const said = new Set(runs.filter((r) => r.spec).flatMap((r) => r.wires.map((w) => w.id)));
  const wires = new Map((d.wires ?? []).map((w) => [w.id, w]));
  const loaded = supplyIndex(d, m).circuits.filter((c) => c.loadIds.length && c.wireIds.length);
  const lastOf = (c: Circuit) => [...c.wireIds].reverse().find((id) => wires.get(id)?.ends.some((end) => c.loadIds.includes(end.split('.')[0]))) ?? c.wireIds.at(-1)!;
  // Two circuits to one load over a changeover switch share the last piece.
  const empty = [...new Map(loaded.filter((c) => !c.wireIds.some((id) => said.has(id))).map((c) => [lastOf(c), c])).values()];
  add(
    'missing:size',
    (n) => t('handin.noSize', { n }),
    empty.map((c) => {
      // The one that ends at the load.
      const last = lastOf(c);
      return { key: `missing:size:${last}`, ids: [last], name: [c.device?.name, c.load].filter(Boolean).join(' '), field: { name: 'size' } };
    }),
    empty.length * 2 < loaded.length,
  );
  // Many leave it out on purpose: one line that says it, and nothing else.
  const ix = supplyIndex(d, m);
  const unsaid = residualOpen(d, m, (busId) => boardSupply(ix, busId));
  if (unsaid.length) {
    items.push({
      id: 'missing:rcd',
      part: 'fill',
      title: (n) => t(n === 1 ? 'handin.noRcdOne' : 'handin.noRcd', { n }),
      ones: unsaid.map((c) => ({ key: residualKey(c), ids: c.ids.length ? c.ids : c.wireIds, name: [c.device?.name, c.load].filter(Boolean).join(' ') })),
      quiet: true,
      unmarked: true,
    });
  }
  return items;
}

// ── on paper ────────────────────────────────────────────────────────────

const LABEL_FONT_MAX = 32;
type Rect = { x: number; y: number; w: number; h: number };
/** Not asked for: on a schematic the scale is hardly ever filled in, and the
 *  number of the sheet comes by itself. */
const CELLS = ['project', 'client', 'title', 'number', 'designer', 'checker', 'date'] as const;
const OWN: ReadonlySet<string> = new Set(['title', 'number', 'date']);

function* onPaper(d: DiagramFile, m: InternalModel, t: T, locale: string, only?: string, paper?: PaperId): Steps<{ items: Draft[]; smallest?: string }> {
  const items: Draft[] = [];
  const every = d.sheets ?? [];
  const sheets = every.filter((s) => only === undefined || s.id === only);
  const at = (s: Sheet) => every.indexOf(s);
  const where = (s: Sheet, text: string) => (every.length > 1 ? `${t('sheet.nameN', { n: at(s) + 1 })}${t('handin.colon')}${text}` : text);
  const point = (key: string, ids: string[] = [], name = ''): HandinOne[] => [{ key, ids, name }];
  const nameOf = (id: string) => (m.elements.has(id) || m.buses.has(id) ? targetName(m, id, t) : t('handin.annotation'));
  const index = (after: DiagramFile, model: InternalModel, s: Sheet) => indexRunsOver(model, s, resolveLabelFontSize(after.meta?.labelFontSize));
  /** Whether that puts these sheets right, and pushes none over another. */
  const holds = (change: Fix['apply'], which: readonly Sheet[]): boolean => {
    const after = change(d);
    const model = compile(after);
    const labels = printedLabels(after, model);
    // Bare edges of two sheets may lie on each other, not one over a frame.
    const rects = after.sheets!.map((x) => ({ id: x.id, paper: sheetRect(x), frame: sheetFrame(x).frame }));
    const clear = (a: Rect, b: Rect) => a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h;
    return which.every((s) => {
      const now = after.sheets!.find((x) => x.id === s.id)!;
      const a = rects.find((x) => x.id === s.id)!;
      const apart = rects.every((b) => b === a || (clear(a.paper, b.frame) && clear(a.frame, b.paper)));
      return apart && !labelHeight(after, model, MM_PER_UNIT / clampSheetScale(now.scale), now).small && !outsideFrame(after, model, now, labels).length && !index(after, model, now);
    }) && checkPrint(after, model, 1).overlaps.length === 0;
  };
  const change = (id: string, label: string, apply: Fix['apply'], s?: Sheet): Fix => ({ id, label, change: s ? where(s, label) : label, targets: [], apply });
  const larger = (s: Sheet): Fix | undefined => {
    const plan = advisePrint(d, m, s.paper, s);
    const label = plan && t('sheet.usePaper', { paper: PAPER_LABEL[plan.paper] });
    return label ? change(`print:${s.id}:${plan.paper}`, label, viaStore((x) => void x.applyPrintPlan(plan, s.id)), s) : undefined;
  };
  const fitted = (s: Sheet): Found => {
    const fit = change(`fit:${s.id}`, t('sheet.fit'), viaStore((x) => void x.fitDrawingToSheet(s.id)), s);
    if (holds(fit.apply, [s])) return { fix: fit };
    const paper = larger(s);
    return paper && holds(paper.apply, [s]) ? { fix: paper } : { why: t('handin.whyFit') };
  };

  const labels = printedLabels(d, m);
  yield;
  const small: { s: Sheet; mm: number }[] = [];
  const over: { s: Sheet; ids: string[]; title: boolean }[] = [];
  let least: { mm: number; sheet: Sheet } | undefined;
  for (const s of sheets) {
    yield;
    const p = labelHeight(d, m, MM_PER_UNIT / clampSheetScale(s.scale), s);
    if (p.small) small.push({ s, mm: p.labelMm });
    else if (!least || p.labelMm < least.mm) least = { mm: p.labelMm, sheet: s };
    const { out, onTitle } = frameTrouble(d, m, s, labels);
    if (out.length) over.push({ s, ids: out, title: false });
    if (onTitle.length) over.push({ s, ids: onTitle, title: true });
    if (index(d, m, s)) items.push({ id: `index:${s.id}`, part: 'page', title: where(s, t('handin.index')), ones: point(`index:${s.id}`), sheet: at(s), find: () => fitted(s) });
  }
  // Said once: the size of the labels is that of the whole drawing.
  if (small.length) {
    const worst = small.reduce((a, b) => (b.mm < a.mm ? b : a));
    const size = (x: (typeof small)[number]) => printedSizeText(x.mm, x.s.paper, locale);
    const text = t('handin.small', { size: size(worst) });
    items.push({
      id: 'print:small',
      part: 'page',
      title: small.length === 1 ? where(worst.s, text) : text,
      ones: small.map((x) => ({ key: `print:${x.s.id}:small`, ids: [], name: `${t('sheet.nameN', { n: at(x.s) + 1 })}${t('handin.colon')}${size(x)}`, sheet: at(x.s) })),
      sheet: at(worst.s),
      find: () => {
        const enlarge = change('print:enlarge', t('sheet.enlargeLabels'), viaStore((x) => x.enlargeLabelsForPrint(worst.s.id)));
        const font = Math.min(LABEL_FONT_MAX, labelFontForPrint(clampSheetScale(worst.s.scale)));
        if (font > (d.meta?.labelFontSize ?? DEFAULT_LABEL_FONT) && holds(enlarge.apply, small.map((x) => x.s))) return { fix: enlarge };
        const paper = small.length === 1 ? larger(worst.s) : undefined;
        return paper && holds(paper.apply, [worst.s]) ? { fix: paper } : { why: t('handin.whyPrint') };
      },
    });
  }
  for (const title of [false, true]) {
    const list = over.filter((x) => x.title === title);
    const key = title ? 'handin.onTitle' : 'handin.outside';
    const id = title ? 'ontitle' : 'outside';
    if (list.length > MAX_LINES) {
      items.push({
        id,
        part: 'page',
        title: (n) => t(key, { n }),
        ones: list.flatMap(({ s, ids }) => ids.map((x) => ({ key: `outside:${x}`, ids: [x], name: where(s, nameOf(x)) }))),
        find: () => ({ why: t('handin.whySheets', { n: list.length }) }),
      });
      continue;
    }
    for (const { s, ids } of list) {
      items.push({
        id: `${id}:${s.id}`,
        part: 'page',
        title: (n) => where(s, t(key, { n })),
        ones: ids.map((x) => ({ key: `outside:${x}`, ids: [x], name: nameOf(x) })),
        sheet: at(s),
        find: () => fitted(s),
      });
    }
  }
  const box = !every.length && paper && sheetInkBox(d, m, null, d.meta?.labelFontSize ?? DEFAULT_LABEL_FONT);
  if (box) {
    // As the PDF fits it: 10 mm clear all round, never enlarged.
    const [w, h] = [Math.max(1, box.maxX - box.minX), Math.max(1, box.maxY - box.minY)];
    const [pw, ph] = paperMm(paper, w >= h ? 'landscape' : 'portrait');
    const p = labelHeight(d, m, Math.min((pw - 20) / w, (ph - 20) / h, MM_PER_UNIT));
    if (p.small) {
      items.push({
        id: 'print:paper',
        part: 'page',
        title: `${PAPER_LABEL[paper]}${t('handin.colon')}${t('handin.small', { size: printedSizeText(p.labelMm, paper, locale) })}`,
        // The same on whatever paper it was seen first.
        ones: point('print:paper'),
        // A PDF asks about it by itself, and nothing else is on paper.
        quiet: true,
        find: () => {
          const plan = advisePrint(d, m, paper);
          const label = plan && t('sheet.usePaper', { paper: PAPER_LABEL[plan.paper] });
          return label ? { fix: change('print:paper', label, viaStore((x) => void x.applyPrintPlan(plan))) } : { why: t('handin.whyPrint') };
        },
      });
    }
  }
  if (only === undefined) {
    const off = offSheetIds(d, m);
    if (off.length) items.push({ id: 'offsheet', part: 'page', title: (n) => t('handin.offSheet', { n }), ones: off.map((id) => ({ key: `offsheet:${id}`, ids: [id], name: nameOf(id) })) });
  }
  yield;
  // Names on each other, and those that enlarged labels ran across a symbol.
  const pairs = [...new Map([...overlappingLabels(d, m), ...checkPrint(d, m, 1).overlaps].map((p): [string, [string, string]] => [[...p].sort().join('+'), p])).entries()];
  if (pairs.length) {
    items.push({
      id: 'labels',
      part: 'page',
      title: (n) => t('handin.labels', { n }),
      ones: pairs.map(([key, [a, b]]) => ({ key: `labels:${key}`, ids: [a, b], name: `${nameOf(a)} / ${nameOf(b)}` })),
    });
  }

  const tb = d.meta?.titleBlock;
  const cells = sheets.length ? CELLS.filter((f) => !tb?.hidden?.includes(f)) : [];
  const empty: HandinOne[] = cells.flatMap((field): HandinOne[] => {
    const caption = tb?.labels?.[field] || t(`sheet.field.${field}`);
    if (!OWN.has(field)) return tb?.[field as 'project']?.trim() ? [] : [{ key: `title:${field}`, ids: [], name: caption, cell: { field, sheets: [sheets[0].id] } }];
    const bare = sheets.filter((s) => !s[field as 'title']?.trim());
    if (!bare.length) return [];
    // The date is the same on all; a name and a number are each sheet's own.
    if (field === 'date' || every.length === 1) return [{ key: `title:${field}`, ids: [], name: caption, cell: { field, sheets: bare.map((s) => s.id) } }];
    return bare.map((s) => ({ key: `title:${field}:${s.id}`, ids: [], name: `${caption}${t('contacts.comma')}${t('sheet.nameN', { n: at(s) + 1 })}`, cell: { field, sheets: [s.id] } }));
  });
  if (empty.length) {
    const captions = [...new Set(empty.map((x) => tb?.labels?.[x.cell!.field] || t(`sheet.field.${x.cell!.field}`)))];
    const names = captions.slice(0, 3).join(t('contacts.comma').replace('，', '、'));
    items.push({
      id: 'title',
      part: 'page',
      title: t('handin.titleBlock', { names: captions.length > 3 ? t('handin.andMore', { names, n: captions.length }) : names }),
      ones: empty,
      // Many leave the client or the checker open on purpose.
      quiet: true,
      sheet: at(sheets.find((s) => s.id === empty[0].cell!.sheets[0])!),
    });
  }
  return { items, ...(least ? { smallest: printedSizeText(least.mm, least.sheet.paper, locale) } : {}) };
}

export interface LookContext {
  t: T;
  libT: LibT;
  locale: string;
  /** Only this sheet is going to be exported. */
  sheetId?: string;
  /** A drawing without sheets is going to be put on this paper. */
  paper?: PaperId;
}

/** What is the same for every sheet and paper, of the drawing last looked at. */
let kept: { of: readonly unknown[]; estimated: boolean; items: readonly Draft[] } | null = null;

const numbersOf = (locale: string): N => (n, digits) => numberText(n, locale as Locale, digits);

/** What is left of them, and what is marked as intentional. */
function split(d: DiagramFile, all: readonly Draft[]): { open: HandinItem[]; dismissed: HandinItem[] } {
  const off = new Set(d.meta?.healthDismissed ?? []);
  const part = (keep: boolean) =>
    all.flatMap((i): HandinItem[] => {
      const ones = i.ones.filter((o) => [o.key, ...(o.also ?? [])].some((k) => off.has(k)) !== keep);
      return ones.length ? [{ ...i, title: typeof i.title === 'string' ? i.title : i.title(ones.length), ones }] : [];
    });
  return { open: part(true), dismissed: part(false) };
}

/** Those of the problems that the drawing check does not have, for the checks
 *  panel: the same lines as on the card before an export. */
export const problemItems = (d: DiagramFile, m: InternalModel, problems: readonly Problem[], t: T, locale: string) => split(d, problemDrafts(d, m, problems, t, numbersOf(locale)));

/** All of it, a piece at a time. */
export function* lookSteps(d: DiagramFile, m: InternalModel, { t, libT, locale, sheetId, paper }: LookContext): Steps<Handin> {
  if (m.elements.size + m.buses.size === 0) return { items: [], dismissed: [] };
  const of = [d, m, t, libT, locale];
  let own = kept?.of.every((x, i) => x === of[i]) ? kept : null;
  if (!own) {
    const problems = yield* problemSteps(d, m);
    const bad = [...problemDrafts(d, m, problems, t, numbersOf(locale)), ...issueDrafts(m, problems, t)].map((i) => ({ ...i, problem: true as const }));
    yield;
    own = kept = { of, estimated: problems.some((p) => p.sort === 'circuit' || p.sort === 'main'), items: [...bad, ...(yield* missing(d, m, t, libT))] };
  }
  yield;
  const page = yield* onPaper(d, m, t, locale, sheetId, paper);
  const all = [...own.items, ...page.items];
  const { open, dismissed } = split(d, all);
  const order: HandinPart[] = ['fix', 'fill', 'page'];
  const items = open.sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part));
  return {
    items,
    dismissed,
    ...(page.smallest ? { smallest: page.smallest } : {}),
    ...(own.estimated ? { standard: d.meta?.symbolStandard === 'ansi' ? 'NEC' : 'IEC\u00a060364' } : {}),
  };
}

export function lookThrough(d: DiagramFile, m: InternalModel, ctx: LookContext): Handin {
  const steps = lookSteps(d, m, ctx);
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}
