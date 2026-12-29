/**
 * Everything that is wrong with the drawing, in one list. The checks and their
 * number, the red dots, the marks on the drawing, the table of circuits and
 * the card before an export read this one, so that none of them says "fine"
 * where another asks for a change.
 *
 * It has what the drawing check finds, breakers and cables by the sizing
 * tables, main switches below their load, and one name on different devices.
 * The same fault by two rules is in it once. Not what is only noted, not
 * filled in or a matter of paper.
 */

import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import type { InternalModel } from '../compiler/internal-model';
import { boardSupply } from '../lib/add-circuits';
import { sizingOf } from '../lib/auto-size';
import { isFeedingBus } from '../lib/circuit-branches';
import type { Circuit } from '../lib/circuit-list';
import { troubleKey, troubleOf, troublesOf, type Trouble } from '../lib/circuit-trouble';
import { sameTagTwice } from '../lib/material-list';
import type { SizingResult, SizingWarning } from '../lib/sizing';
import { overloadAbove, type MainSwitchProblem } from '../lib/supply';
import { supplyIndex } from '../lib/supply-graph';
import { isCircuitDiagram, type DiagramFile } from '../model';
import { useEditorStore } from '../store';
import type { HealthIssue } from './check';
import { useTimelyHealth } from './pace';
import { healthFor } from './use-health';

interface Base {
  /** Dismissed and remembered by this (`meta.healthDismissed`). */
  id: string;
  /** Dismissed by one of these as well: what another rule called it. */
  also?: readonly string[];
  /** What it is about; the first is where its mark goes. */
  ids: string[];
  dismissed: boolean;
}
export interface CircuitProblem extends Base {
  sort: 'circuit';
  circuit: Circuit;
  sized: Extract<SizingResult, { status: 'sized' }>;
  trouble: readonly SizingWarning[];
  /** The same, told apart. */
  wrong: readonly Trouble[];
  /** Its breaker is a main switch below its load as well. */
  over?: MainSwitchProblem;
}
export type Problem =
  | CircuitProblem
  | (Base & { sort: 'main'; over: MainSwitchProblem })
  | (Base & { sort: 'twins'; tag: string })
  | (Base & { sort: 'issue'; issue: HealthIssue });

type Found = Omit<CircuitProblem, 'dismissed' | 'over'>;
/** What is worked out over the supply of the whole drawing. */
interface Sized {
  circuits: ReadonlyMap<string, Found>;
  mains: readonly MainSwitchProblem[];
}
interface Kept {
  d: DiagramFile;
  circuits?: Sized['circuits'];
  sized?: Sized;
  all?: { sized: Sized; list: readonly Problem[] };
}
const cache = new WeakMap<InternalModel, Kept>();
function keptFor(d: DiagramFile, m: InternalModel): Kept {
  let kept = cache.get(m);
  if (kept?.d !== d) cache.set(m, (kept = { d }));
  return kept;
}

const singleLine = (d: DiagramFile, m: InternalModel) => !isCircuitDiagram(d) && m.buses.size > 0;

/** Work with places to pause in: over a large drawing it takes a while. */
type Steps<R> = Generator<undefined, R, undefined>;
function run<R>(steps: Steps<R>): R {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** By the breaker of the circuit, else its first member. */
function* circuitSteps(d: DiagramFile, m: InternalModel): Steps<ReadonlyMap<string, Found>> {
  const kept = keptFor(d, m);
  if (kept.circuits) return kept.circuits;
  const found = new Map<string, Found>();
  const seen = new Set<string>();
  if (singleLine(d, m)) {
    const ix = supplyIndex(d, m);
    for (const c of ix.circuits) {
      yield;
      const id = c.device?.id ?? c.ids[0];
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const sized = sizingOf(d, m, c.ids[0]);
      const trouble = troubleOf(sized);
      if (sized?.status !== 'sized' || !trouble.length) continue;
      const { high, dc } = boardSupply(ix, c.busId);
      if (high || dc) continue;
      const only = trouble.length === 1 && trouble[0] === 'device-below-load';
      found.set(id, { sort: 'circuit', id: troubleKey(id, trouble), ...(only ? { also: [`rating-below-load:${id}`] } : {}), ids: [id], circuit: c, sized, trouble, wrong: troublesOf(sized) });
    }
  }
  return (kept.circuits = found);
}

function* sizedSteps(d: DiagramFile, m: InternalModel): Steps<Sized> {
  const kept = keptFor(d, m);
  if (kept.sized) return kept.sized;
  const circuits = yield* circuitSteps(d, m);
  const found = new Map<string, MainSwitchProblem>();
  for (const busId of singleLine(d, m) ? m.buses.keys() : []) {
    if (!isFeedingBus(m, busId)) continue;
    yield;
    const over = overloadAbove(d, m, busId);
    if (over && !found.has(over.switchId)) found.set(over.switchId, over);
  }
  return (kept.sized = { circuits, mains: [...found.values()] });
}

function joined(d: DiagramFile, m: InternalModel, sized: Sized): readonly Problem[] {
  const kept = keptFor(d, m);
  if (kept.all?.sized === sized) return kept.all.list;
  const off = new Set(d.meta?.healthDismissed ?? []);
  const say = <P extends Omit<Base, 'dismissed'>>(p: P) => ({ ...p, dismissed: off.has(p.id) || !!p.also?.some((k) => off.has(k)) });
  const { circuits, mains } = sized;
  const over = new Map(mains.map((x) => [x.switchId, x]));
  const list: Problem[] = sameTagTwice(d, m).map(({ tag, ids }) => say({ sort: 'twins' as const, id: `twins:${[...ids].sort().join('+')}`, ids, tag }));
  // A switch that is the breaker of a circuit is said there.
  for (const x of mains) {
    if (!circuits.get(x.switchId)?.trouble.includes('device-below-load')) list.push(say({ sort: 'main' as const, id: `main:${x.switchId}:${x.rating}`, ids: [x.switchId], over: x }));
  }
  for (const [id, c] of circuits) list.push(say({ ...c, ...(over.has(id) ? { over: over.get(id)! } : {}) }));
  for (const issue of healthFor(d, m).issues) {
    const [at] = issue.targets;
    if (issue.severity === 'info' || (issue.code === 'rating-below-load' && (circuits.get(at)?.trouble.includes('device-below-load') || over.has(at)))) continue;
    list.push({ sort: 'issue', id: issue.id, ids: issue.targets, issue, dismissed: !!issue.dismissed });
  }
  kept.all = { sized, list };
  return list;
}

/** What is wrong with the breaker and the cable of a circuit, by its breaker,
 *  else its first member. */
export function circuitProblem(d: DiagramFile, m: InternalModel, id: string | undefined): { trouble: readonly SizingWarning[]; wrong: readonly Trouble[]; dismissed: boolean } | undefined {
  const c = id === undefined ? undefined : run(circuitSteps(d, m)).get(id);
  const off = d.meta?.healthDismissed;
  return c && { trouble: c.trouble, wrong: c.wrong, dismissed: !!off && [c.id, ...(c.also ?? [])].some((k) => off.includes(k)) };
}

/** All of them, a piece at a time. */
export function* problemSteps(d: DiagramFile, m: InternalModel): Steps<readonly Problem[]> {
  healthFor(d, m);
  yield;
  return joined(d, m, yield* sizedSteps(d, m));
}

export const problemsFor = (d: DiagramFile, m: InternalModel): readonly Problem[] => run(problemSteps(d, m));

/** Work at a time, in ms: the page answers in between. */
const SLICE = 8;
/** After an edit, ms: the next one may follow at once. */
const WAIT = 120;

/** That of the drawing looked at last. */
const useSized = create<{ sized: Sized }>(() => ({ sized: { circuits: new Map(), mains: [] } }));
let timer = 0;
let working: InternalModel | null = null;

function workOut(d: DiagramFile, m: InternalModel): void {
  if (working === m && cache.get(m)?.d === d) return;
  window.clearTimeout(timer);
  working = m;
  const steps = sizedSteps(d, m);
  const go = () => {
    // Changed meanwhile: the new one asks for itself.
    if (useEditorStore.getState().diagram !== d) return void (working = null);
    const until = performance.now() + SLICE;
    do {
      const { done, value } = steps.next();
      if (!done) continue;
      working = null;
      return useSized.setState({ sized: value });
    } while (performance.now() < until);
    timer = window.setTimeout(go, 0);
  };
  timer = window.setTimeout(go, WAIT);
}

/** What of it is still on the drawing. */
function still(m: InternalModel, { circuits, mains }: Sized): Sized {
  return { circuits: new Map([...circuits].filter(([id]) => m.elements.has(id))), mains: mains.filter((x) => m.elements.has(x.switchId)) };
}

/** All of them, of the live drawing. After an edit what the drawing check finds
 *  is there at once, breakers, cables and main switches follow a moment later:
 *  until then they are those from before. */
export function useProblems(): readonly Problem[] {
  const d = useEditorStore((s) => s.diagram);
  const m = useEditorStore((s) => s.internal);
  const before = useSized((s) => s.sized);
  useEffect(() => {
    const { sized } = keptFor(d, m);
    if (!sized) workOut(d, m);
    else if (useSized.getState().sized !== sized) useSized.setState({ sized });
  }, [d, m]);
  return useMemo(() => {
    return joined(d, m, keptFor(d, m).sized ?? still(m, before));
  }, [d, m, before]);
}

/** Those nobody has marked as intentional, and of the unfinished ones only what
 *  may be shown already (`pace.ts`). */
export function useOpenList(): readonly Problem[] {
  const all = useProblems();
  const { issues } = useTimelyHealth();
  return useMemo(() => {
    const there = new Set(issues.map((i) => i.id));
    return all.filter((p) => !p.dismissed && (p.sort !== 'issue' || there.has(p.id)));
  }, [all, issues]);
}
