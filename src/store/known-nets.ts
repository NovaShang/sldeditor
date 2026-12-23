/**
 * What is known about each net, and whether two of them may become one by
 * moving things about. Whoever draws a wire between L1 and L2 has said so;
 * whoever pushes a device a little further has not. So a move joins nothing
 * that is known to be two things: different phases, neutral, earth or poles,
 * differently named rails, conductors of different colours.
 */

import type { InternalModel } from '../compiler/internal-model';
import { isContinuation } from '../lib/kind-families';
import { roleOfPin, type DiagramFile, type WireEnd } from '../model';
import { isCircuitDiagram } from '../model/diagram-type';
import { isWireNumber } from '../model/wire-numbers';
import { classOf, clash } from './close-safe';

interface Known {
  classes: Set<string>;
  names: Set<string>;
  colors: Set<string>;
}

const blank = (): Known => ({ classes: new Set(), names: new Set(), colors: new Set() });

/** Which ends are one conductor: the compiled nets plus wires added since. */
export class Nets {
  private parent = new Map<string, string>();
  private known = new Map<string, Known>();

  constructor(m: InternalModel, d: DiagramFile) {
    for (const [end, node] of m.terminalToNode) this.join(end, `node:${node}`);
    for (const w of d.wires ?? []) this.join(w.ends[0], w.ends[1]);
    const circuit = isCircuitDiagram(d);
    const name = (end: string, given: string | undefined) => {
      const n = given?.trim().toLowerCase();
      if (!n) return;
      const k = this.of(end);
      k.names.add(n);
      const c = classOf(n);
      if (c) k.classes.add(c);
    };
    const color = (end: string, c: string | undefined) => {
      if (c && c !== 'default') this.of(end).colors.add(c);
    };
    for (const b of d.buses ?? []) {
      name(b.id, b.name);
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
        const c = el.kind === 'earth' ? 'pe' : el.kind === 'supply-3ph' ? classOf(t.id.replace(/^t_/, '')) : role === 'pe' || role === 'n' ? role : null;
        if (c) this.of(ref).classes.add(c);
      }
    }
  }

  private root(x: string): string {
    let r = x;
    for (let p = this.parent.get(r); p !== undefined; p = this.parent.get(r)) r = p;
    return r;
  }

  private of(end: string): Known {
    const r = this.root(end);
    let k = this.known.get(r);
    if (!k) this.known.set(r, (k = blank()));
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
    for (const of of ['classes', 'names', 'colors'] as const) for (const v of was[of]) k[of].add(v);
  }

  /** Whether nothing known speaks against the two being one net. */
  agree(a: WireEnd, b: WireEnd): boolean {
    if (this.same(a, b)) return true;
    const [x, y] = [this.of(a), this.of(b)];
    if ([...x.classes].some((p) => [...y.classes].some((q) => clash(p, q)))) return false;
    const apart = (p: Set<string>, q: Set<string>) => p.size > 0 && q.size > 0 && ![...p].some((v) => q.has(v));
    return !apart(x.names, y.names) && !apart(x.colors, y.colors);
  }
}
