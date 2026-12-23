/**
 * What is known about each net, and whether two of them may become one by
 * moving things about. Whoever draws a wire between L1 and L2 has said so;
 * whoever pushes a device a little further has not. So a move does not join
 * two potentials that conflict: two phases, a phase and neutral or earth, N and
 * PE (they part for good after the PEN), a numbered phase and DC, plus and minus, two voltages, and on circuit diagrams conductors whose colours
 * stand for different ones. Everything else joins: an earth symbol on a neutral is
 * normal, and a text that names no potential says nothing.
 */

import type { InternalModel } from '../compiler/internal-model';
import { isContinuation } from '../lib/kind-families';
import { roleOfPin, type DiagramColor, type DiagramFile, type WireEnd } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { isWireNumber } from '../model/wire-numbers';

const NEUTRAL = /^\d*(n|neutral|neutralleiter|neutre|neutro|nulo)\d*$|^(零线|中性线)$/;
const EARTH = /^\d*(pe|e|gnd|earth|ground|erde|terre|tierra|terra|met)\d*$|^(接地|接地线|保护地|地线)$/;
const PEN = /^\d*pen\d*$/;
const PHASE = /^\d*(l[123]?)$/;
const PLUS = /^(\d*l|dc)?\+$/;
const MINUS = /^(\d*l|dc)?-$/;
const VOLTS = /^(dc|ac)?([+-]?)(\d+(?:[.,]\d+)?)v(dc|ac|=|~)?([+-]?)$/;
const SYSTEM = /^(dc|ac|=|~)$/;

/**
 * The potentials a name stands for: `l`, `l1`…, `n`, `pe`, `pen`, `+`, `-`, `24v`,
 * and `24v=` where it says DC. Every word of it has to be one: "Main feeder",
 * "3x2.5" and "L1/L2/L3" name none.
 */
export function potentialsOf(name: string): string[] {
  const words = name
    .trim()
    .toLowerCase()
    .replace(/[−–]/g, '-')
    .replace(/(\d)\s+(?=v)/g, '$1')
    .split(/[\s,;/|()]+/)
    .filter(Boolean);
  const out = new Set<string>();
  const volts: { v: number; system?: string }[] = [];
  let system: string | undefined;
  for (const w of words) {
    const phase = PHASE.exec(w)?.[1];
    const u = VOLTS.exec(w);
    if (phase) out.add(phase);
    else if (NEUTRAL.test(w)) out.add('n');
    else if (PEN.test(w)) out.add('pen');
    else if (EARTH.test(w)) out.add('pe');
    else if (PLUS.test(w)) out.add('+');
    else if (MINUS.test(w)) out.add('-');
    else if (/^\d*m$/.test(w)) {
      out.add('-');
      volts.push({ v: 0, system: '=' });
    } else if (SYSTEM.test(w)) system = w;
    else if (u) {
      const v = Number(u[3].replace(',', '.'));
      const sign = u[2] || u[5];
      if (sign || v === 0) out.add(sign === '+' ? '+' : '-');
      // "24V-" is the minus of a 24 V supply, "-24V" a voltage below zero.
      if (u[5] !== '-') volts.push({ v: u[2] === '-' ? -v : v, system: u[1] ?? u[4] ?? (sign ? '=' : undefined) });
    } else return [];
  }
  for (const { v, system: own } of volts) {
    out.add(`${v}v`);
    if (/dc|=/.test(own ?? system ?? '') || (!own && !system && out.has('+'))) out.add(`${v}v=`);
  }
  const all = [...out];
  return all.some((a) => all.some((b) => clash(a, b))) ? [] : all;
}

/** What a colour says about a conductor of a circuit diagram. */
const COLOR: Partial<Record<DiagramColor, string>> = { blue: 'blue', brown: 'line', gray: 'line', 'green-yellow': 'green-yellow' };

/** Whether two known things cannot be one net. */
function clash(a: string, b: string): boolean {
  if (a === b) return false;
  const [x, y] = [a, b].map((s) => /^(-?[\d.]+)v(=?)$/.exec(s));
  if (x && y) {
    // 230 V and 400 V are one supply; 24 V and 110 V are not, nor two DC ones.
    return x[1] !== y[1] && (!!(x[2] || y[2]) || Math.min(Number(x[1]), Number(y[1])) < 100);
  }
  const numbered = /^l\d$/;
  if (x || y) return !!(x ?? y)![2] && numbered.test(x ? b : a);
  const either = (p: (s: string) => boolean, q: (s: string) => boolean) => (p(a) && q(b)) || (p(b) && q(a));
  const is = (...of: string[]) => (s: string) => of.includes(s);
  const phase = is('l', 'l1', 'l2', 'l3');
  if (phase(a) && phase(b)) return a !== 'l' && b !== 'l';
  return (
    either(phase, is('n', 'pe', 'pen', 'earth')) ||
    either(is('n'), is('pe')) ||
    either((s) => numbered.test(s), is('+', '-')) ||
    either(is('+'), is('-')) ||
    either(is('blue'), is('line')) ||
    either(is('green-yellow'), is('blue', 'line', 'coloured'))
  );
}

/** Which ends are one conductor: the compiled nets plus wires added since. */
export class Nets {
  private parent = new Map<string, string>();
  private known = new Map<string, Set<string>>();

  constructor(m: InternalModel, d: DiagramFile) {
    for (const [end, node] of m.terminalToNode) this.join(end, `node:${node}`);
    for (const w of d.wires ?? []) this.join(w.ends[0], w.ends[1]);
    const circuit = isCircuitDiagram(d);
    const name = (end: string, given: string | undefined) => {
      for (const p of potentialsOf(given ?? '')) this.of(end).add(p);
    };
    const color = (end: string, c: DiagramColor | undefined) => {
      if (circuit && c && c !== 'default') this.of(end).add(COLOR[c] ?? 'coloured');
    };
    for (const b of d.buses ?? []) {
      // On a single-line diagram that is the name of a board or a bar.
      if (circuit) name(b.id, b.name);
      color(b.id, b.color);
    }
    for (const w of d.wires ?? []) {
      color(w.ends[0], w.color);
      // On a single-line diagram the text on a wire is its cable.
      if (circuit && w.label && !isWireNumber(w.label)) name(w.ends[0], w.label);
    }
    for (const el of d.elements) {
      const lib = m.library.get(el.kind);
      for (const t of [...(lib?.terminals ?? []), ...(lib?.auxTerminals ?? [])]) {
        const ref = `${el.id}.${t.id}`;
        if (circuit && isContinuation(el.kind)) name(ref, el.name);
        const role = roleOfPin(lib, t.id);
        const c = el.kind === 'earth' ? 'earth' : el.kind === 'supply-3ph' ? potentialsOf(t.id.replace(/^t_/, ''))[0] : role === 'pe' || role === 'n' ? role : null;
        if (c) this.of(ref).add(c);
      }
    }
  }

  private root(x: string): string {
    let r = x;
    for (let p = this.parent.get(r); p !== undefined; p = this.parent.get(r)) r = p;
    return r;
  }

  private of(end: string): Set<string> {
    const r = this.root(end);
    let k = this.known.get(r);
    if (!k) this.known.set(r, (k = new Set()));
    return k;
  }

  same(a: string, b: string): boolean {
    return this.root(a) === this.root(b);
  }

  join(a: string, b: string): void {
    const ra = this.root(a);
    const rb = this.root(b);
    if (ra === rb) return;
    this.parent.set(ra, rb);
    const was = this.known.get(ra);
    if (!was) return;
    this.known.delete(ra);
    const k = this.of(rb);
    for (const v of was) k.add(v);
  }

  /** Whether nothing known speaks against the two being one net. What was put
   *  together on purpose already is no news. */
  agree(a: WireEnd, b: WireEnd): boolean {
    if (this.same(a, b)) return true;
    const [x, y] = [this.of(a), this.of(b)];
    return ![...x].some((p) => [...y].some((q) => clash(p, q) && !x.has(q) && !y.has(p)));
  }
}
