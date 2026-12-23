/**
 * The drawing never says "connected" where the model does not.
 *
 * Random edits, then the picture is read back from what is drawn (lines as the
 * exports and the canvas draw them, dots, line ends) and compared with the
 * nets. What cannot be drawn apart has to be named by the check. And no move
 * ever makes one net of a phase and another phase, neutral or earth.
 *
 * `PICTURE_SEEDS=2000 npx vitest run tests/property` looks further.
 *
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      get length() {
        return mem.size;
      },
      key: (i: number) => [...mem.keys()][i] ?? null,
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    } as Storage,
  });
});

import { dropElement } from '../../src/canvas/drop-on-bus';
import { dropMoved } from '../../src/canvas/join-feedback';
import { checkHealth } from '../../src/health/check';
import { connectionDots, loneDots, wireLines } from '../../src/lib/connection-dots';
import type { DiagramFile } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
type Pt = readonly [number, number];
const DOT_INK = 3.3;

function random(seed: number) {
  let a = seed * 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    of: (n: number) => Math.floor(next() * n),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}

const off = (a: Pt, b: Pt, p: Pt) => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
  return Math.hypot(a[0] + t * dx - p[0], a[1] + t * dy - p[1]);
};
const touches = (line: readonly Pt[], p: Pt, d: number) => line.some((q, i) => i > 0 && off(line[i - 1], q, p) <= d);

/** What the picture says that is neither true nor named by the check. */
function lies(): string[] {
  const { internal: m, diagram } = S();
  const issues = checkHealth(diagram, m).issues;
  const node = (e: string) => m.terminalToNode.get(e);
  const named = (...refs: (string | undefined)[]) =>
    issues.some((i) => {
      if (i.code !== 'looks-joined' && i.code !== 'wire-crosses' && !i.data?.touching) return false;
      const about = [...i.targets, i.wire?.id, i.data?.joins, i.data?.from, i.data?.touching].map(String);
      return refs.every((r) => r === undefined || about.some((a) => a === r || a === r.split('.')[0]));
    });
  const out: string[] = [];
  const buses = [...m.buses].map(([id, { geometry: g }]) => {
    const h = g.span / 2;
    return { id, line: (g.axis === 'x' ? [[g.at[0] - h, g.at[1]], [g.at[0] + h, g.at[1]]] : [[g.at[0], g.at[1] - h], [g.at[0], g.at[1] + h]]) as Pt[] };
  });
  /** What the dot or the line end at `at`, of net `net`, seems to be joined to. */
  const read = (what: string, ref: string | undefined, at: Pt, net: string | undefined, lines: ReturnType<typeof wireLines>, reach: number) => {
    for (const [id, parts] of lines) {
      if (m.wireNodes.get(id) === net || !parts.some((l) => touches(l, at, reach))) continue;
      const path = m.wireRenders.get(id)!.path;
      // It ends there itself: then its end is what is asked about.
      const ends = diagram.wires!.find((w) => w.id === id)!.ends;
      if (ref && [path[0], path[path.length - 1]].some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) <= reach + 4)) {
        if (Math.hypot(path[0][0] - at[0], path[0][1] - at[1]) > 0.5 && Math.hypot(path[path.length - 1][0] - at[0], path[path.length - 1][1] - at[1]) > 0.5) continue;
        // Of several things on one spot the check names one after the other.
        if (ends.some((e) => named(e)) || named(ref)) continue;
      }
      if (!named(ref, id)) out.push(`${what} ${ref ?? ''} at ${at}: wire ${id}`);
    }
    for (const b of buses) if (node(b.id) !== net && touches(b.line, at, 0.01) && !(ref && named(ref)) && !named(b.id)) out.push(`${what} ${ref ?? ''} at ${at}: bus ${b.id}`);
  };
  // One that runs through the symbol of the pin is named as such.
  for (const { id, at } of connectionDots(m)) {
    const pin = [...m.terminals.values()].find((t) => node(t.ref) && Math.hypot(t.world[0] - at[0], t.world[1] - at[1]) < 0.01);
    const net = id ? node(id) : pin && diagram.wires!.some((w) => w.ends.includes(pin.ref)) ? node(pin.ref) : node(buses.find((b) => touches(b.line, at, 0.01))?.id ?? '');
    read('dot', id ?? pin?.ref, at, net, wireLines(m), DOT_INK);
  }
  for (const id of loneDots(m)) read('lone dot', id, m.junctions.get(id)!.world, 'none', wireLines(m, true), DOT_INK);
  // Where a line ends on another one. A hop that touches it is no T.
  const plain: ReturnType<typeof wireLines> = new Map([...m.wireRenders].map(([id, r]) => [id, [r.path]]));
  for (const [id, j] of m.junctions) if (j.degree === 1) read('loose end', id, j.world, node(id), plain, 0.4);
  for (const t of m.terminals.values()) if (node(t.ref)) read('pin', t.ref, t.world, node(t.ref), plain, 0.4);
  return out;
}

const KINDS = { circuit: ['make-contact', 'relay-coil', 'fuse', 'lamp', 'breaker'], sld: ['breaker', 'load', 'fuse', 'transformer-2w', 'energy-meter'] };
const RAILS = ['L1', 'L2', 'N', 'PE'];

function step(r: ReturnType<typeof random>, type: 'circuit' | 'sld'): { what: string; moves: boolean } {
  const s = S();
  const at = (): [number, number] => [r.of(24) * 10, r.of(24) * 10];
  const by = (): [number, number] => [(r.of(9) - 4) * 10, (r.of(9) - 4) * 10];
  const { internal: m, diagram: d } = s;
  const things = [...m.elements.keys(), ...m.buses.keys(), ...m.junctions.keys()];
  const spot = () => {
    const wire = d.wires?.length ? r.pick(d.wires) : undefined;
    const ends = [...m.terminals.keys(), ...m.buses.keys(), ...m.junctions.keys()];
    const k = r.of(4);
    if (k === 0 || !ends.length) return { junctionAt: at() };
    const path = wire && m.wireRenders.get(wire.id)?.path;
    if (k === 1 && path) {
      const i = r.of(path.length - 1);
      const [a, b] = [path[i], path[i + 1]];
      const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10);
      const t = n > 1 ? (1 + r.of(n - 1)) / n : 0.5;
      return { onWire: wire.id, at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] as [number, number] };
    }
    return { end: r.pick(ends) };
  };
  const k = r.of(15);
  if (k < 3 || !things.length) return { what: `place ${dropElement(r.pick(KINDS[type]), at()).newElementId}`, moves: true };
  if (k < 7) {
    const [a, b] = [spot(), spot()];
    s.connectWire(a, b);
    return { what: `wire ${JSON.stringify([a, b])}`, moves: false };
  }
  if (k === 7) {
    const p = at();
    s.addJunction(p);
    return { what: `junction ${p}`, moves: false };
  }
  if (k === 8 && m.buses.size < 4) {
    const id = s.addBus(at(), 40 + r.of(8) * 20, r.pick([0, 0, 90] as const));
    if (r.of(2)) s.renameBus(id, RAILS[m.buses.size]);
    return { what: `bus ${id}`, moves: false };
  }
  if (k === 9 && m.buses.size) {
    const id = r.pick([...m.buses.keys()]);
    const g = m.buses.get(id)!.geometry;
    const more = r.of(6) * 20;
    s.previewBus(id, { span: g.span + more, at: g.axis === 'x' ? [g.at[0] + more / 2, g.at[1]] : [g.at[0], g.at[1] + more / 2] });
    S().endGesture(true);
    return { what: `stretch ${id} ${more}`, moves: true };
  }
  const ids = r.of(3) ? [r.pick(things)] : [r.pick(things), r.pick(things)];
  if (k === 10) {
    s.setSelection([...new Set(ids)]);
    if (r.of(3) === 0) S().rotateSelection(90);
    else S().deleteSelection();
    return { what: `delete or turn ${ids}`, moves: true };
  }
  if (k === 11) {
    s.setSelection([...new Set(ids)]);
    s.copySelection();
    S().pasteClipboard({ at: at() });
    return { what: `paste ${ids}`, moves: true };
  }
  const [dx, dy] = by();
  if (k < 13) {
    s.setSelection([...new Set(ids)]);
    S().nudgeSelection(dx, dy);
    return { what: `nudge ${ids} ${dx},${dy}`, moves: true };
  }
  dropMoved(new Map(ids.map((id) => [id, [dx, dy]])));
  // The loose end of a wire that is dragged is drawn onto what it meets.
  const drawn = new Set(ids).size === 1 && m.junctions.get(ids[0])?.degree === 1;
  return { what: `drag ${ids} ${dx},${dy}`, moves: !drawn };
}

/** Pairs of rails that conflict (circuit diagrams: elsewhere the name of a bar
 *  is a name) and are one net. */
function mixed(): string[] {
  const { internal: m } = S();
  const rails = [...m.buses].filter(([id, b]) => b.bus.name && m.terminalToNode.get(id));
  return rails.flatMap(([a, x], i) =>
    rails.slice(i + 1).filter(([b, y]) => m.diagramType === 'circuit' && x.bus.name !== y.bus.name && ![x, y].every((r) => /^(N|PE)$/.test(r.bus.name!)) && m.terminalToNode.get(a) === m.terminalToNode.get(b)).map(([b]) => [a, b].sort().join('+')),
  );
}

const SEEDS = Number(process.env.PICTURE_SEEDS ?? 60);

describe.each(['circuit', 'sld'] as const)('%s', (type) => {
  it.each([true, false])('hops %s: the picture is the netlist', (wireHops) => {
    const wrong: string[] = [];
    for (let seed = 1; seed <= SEEDS && wrong.length < 12; seed++) {
      const r = random(seed);
      S().setDiagram({ version: '1', meta: { ...(type === 'circuit' ? { diagramType: 'circuit' } : {}), wireHops }, elements: [] } as DiagramFile);
      const log: string[] = [];
      for (let i = 0; i < 25; i++) {
        const before = new Set(mixed());
        const { what, moves } = step(r, type);
        log.push(what);
        const now = mixed().filter((p) => !before.has(p));
        const found = [...lies(), ...(moves && now.length ? [`joined ${now}`] : [])];
        if (found.length) {
          if (process.env.PICTURE_DUMP) console.log(seed, JSON.stringify({ d: S().diagram, r: [...S().internal.wireRenders.values()].map((x) => [x.wireId, S().internal.wireNodes.get(x.wireId), x.path]), h: checkHealth(S().diagram, S().internal).issues.filter((x) => /joined|crosses/.test(x.code)) }));
          wrong.push(`seed ${seed} step ${i} ${what}\n   ${found.slice(0, 3).join('\n   ')}`);
          break;
        }
      }
    }
    expect(wrong.join('\n')).toBe('');
  });
});
