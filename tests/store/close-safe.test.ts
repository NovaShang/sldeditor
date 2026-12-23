/**
 * Delete closes a wire only where that is harmless. Checked on the cases that
 * went wrong, and on generated circuits: whatever is deleted, no device that
 * stays gets two of its terminals joined, and no two rails, busbars or
 * sources become one.
 */
import { describe, expect, it } from 'vitest';
import { compile } from '../../src/compiler';
import type { DiagramFile, Element, Wire } from '../../src/model';
import { useEditorStore } from '../../src/store';

const S = () => useEditorStore.getState();
type Spec = { type?: 'circuit'; buses?: [string, string?][]; parts: (string | Partial<Element>)[]; wires: string[] };
/** `parts`: 'id:kind'; `wires`: 'end-end'. */
function doc({ type, buses, parts, wires }: Spec): DiagramFile {
  const elements = parts.map((p) => (typeof p === 'string' ? { id: p.split(':')[0], kind: p.split(':')[1] } : p)) as Element[];
  const ends = wires.map((w) => w.split('-') as [string, string]);
  const joints = [...new Set(ends.flat().filter((e) => /^J/.test(e) && !e.includes('.')))];
  return {
    version: '1',
    ...(type ? { meta: { diagramType: type } } : {}),
    elements,
    ...(buses ? { buses: buses.map(([id, name], i) => ({ id, ...(name ? { name } : {}), layout: { at: [300, i * 900], span: 900 } })) } : {}),
    ...(joints.length ? { junctions: joints.map((id, i) => ({ id, layout: { at: [900 + i * 50, 450] } })) } : {}),
    layout: Object.fromEntries(elements.map((e, i) => [e.id, { at: [(i % 6) * 130, 200 + Math.floor(i / 6) * 160] }])),
    wires: ends.map((e, i) => ({ id: `w${i}`, ends: e })) as Wire[],
  } as DiagramFile;
}
const remove = (d: DiagramFile, ...ids: string[]) => {
  S().setDiagram(d);
  S().setSelection(ids);
  const leftOpen = S().deleteSelection();
  return { leftOpen, wires: (S().diagram.wires ?? []).map((w) => [...w.ends].sort().join('-')) };
};

/** What must not have become one: pairs that were apart and are not now. */
function joinedWrongly(before: DiagramFile, after: DiagramFile): string[] {
  const [a, b] = [compile(before), compile(after)];
  const out: string[] = [];
  const check = (ends: string[], what: string) =>
    ends.forEach((p, i) =>
      ends.slice(i + 1).forEach((q) => {
        const [x, y] = [b.terminalToNode.get(p as never), b.terminalToNode.get(q as never)];
        if (x && x === y && a.terminalToNode.get(p as never) !== a.terminalToNode.get(q as never)) out.push(`${what}: ${p} = ${q}`);
      }),
    );
  for (const [id, refs] of b.elementToTerminals) check(refs as string[], id);
  check((after.buses ?? []).map((x) => x.id), 'buses');
  const sources = after.elements.filter((e) => ['grid-source', 'generator', 'genset', 'pv'].includes(e.kind));
  check(sources.flatMap((e) => (b.elementToTerminals.get(e.id) as string[]).filter((r) => !/_(pe|n)$/.test(r))), 'sources');
  return out;
}

describe('a wire stays open', () => {

  it('beside a soft starter whose bypass goes, and the other way round', () => {
    const d = doc({
      buses: [['B1']],
      parts: ['G:grid-source', 'Q:breaker', 'SS:soft-starter', 'KM:contactor', 'M:load'],
      wires: ['G.t_bottom-B1', 'B1-Q.t1', 'Q.t2-J1', 'J1-SS.t_in', 'SS.t_out-J2', 'J1-KM.t1', 'KM.t2-J2', 'J2-M.t_top'],
    });
    const a = remove(d, 'KM');
    expect(a.leftOpen).toBe(true);
    expect(a.wires).toHaveLength(6);
    expect(remove(d, 'SS').leftOpen).toBe(true);
    // Taking the breaker out of the same feeder is fine.
    const q = remove(d, 'Q');
    expect(q.leftOpen).toBe(false);
    expect(q.wires).toContain('B1-J1');
  });

  it('past a UPS with a breaker of its own, whose bypass goes', () => {
    const d = doc({
      buses: [['B1'], ['B2']],
      parts: ['G:grid-source', 'QI:breaker', 'U:ups', 'QB:breaker', 'L:load', 'QL:breaker'],
      wires: ['G.t_bottom-B1', 'B1-QI.t1', 'QI.t2-U.t_in', 'U.t_out-B2', 'B1-QB.t1', 'QB.t2-B2', 'B2-QL.t1', 'QL.t2-L.t_top'],
    });
    expect(remove(d, 'QB').leftOpen).toBe(true);
    expect(remove(d, 'QL')).toMatchObject({ leftOpen: false });
  });

  it('between a feeder and earth, also through another switch', () => {
    const d = doc({
      buses: [['B1']],
      parts: ['G:grid-source', 'Q:breaker', 'L:load', 'QE:disconnector', 'CT:ct', 'E:earth'],
      wires: ['G.t_bottom-B1', 'B1-Q.t1', 'Q.t2-J1', 'J1-L.t_top', 'J1-QE.t1', 'QE.t2-CT.t1', 'CT.t2-E.t1'],
    });
    const r = remove(d, 'QE');
    expect(r.leftOpen).toBe(true);
    expect(joinedWrongly(d, S().diagram)).toEqual([]);
    expect(r.wires).not.toContain('CT.t1-J1');
  });

  it('but a busbar with an earth on it is not earth', () => {
    const d = doc({
      buses: [['B1']],
      parts: ['G:grid-source', 'Q:breaker', 'E:earth', 'Q1:breaker', 'L:load'],
      wires: ['G.t_bottom-Q.t1', 'Q.t2-B1', 'B1-E.t1', 'B1-Q1.t1', 'Q1.t2-L.t_top'],
    });
    expect(remove(d, 'Q')).toMatchObject({ leftOpen: false });
    expect(remove(d, 'Q1')).toMatchObject({ leftOpen: false });
  });

  const reversing = (feed: string) =>
    doc({
      type: 'circuit',
      parts: ['Q:breaker-3p', 'KM1:contactor-3p', 'KM2:contactor-3p', 'M:motor-3ph', ...(feed ? [feed] : [])],
      wires: [
        'Q.t2-KM1.t1', 'Q.t4-KM1.t3', 'Q.t6-KM1.t5',
        'Q.t2-KM2.t1', 'Q.t4-KM2.t3', 'Q.t6-KM2.t5',
        'KM1.t2-M.t_u', 'KM1.t4-M.t_v', 'KM1.t6-M.t_w',
        'KM2.t2-M.t_w', 'KM2.t4-M.t_v', 'KM2.t6-M.t_u',
      ],
    });
  it('but both poles of a way close when nothing hangs on them yet', () => {
    const d = doc({
      type: 'circuit',
      buses: [['BL', 'L1'], ['BN', 'N']],
      parts: ['F:mcb-1pn', 'XL:terminal-block', 'XN:terminal-block'],
      wires: ['F.t1-BL', 'F.t_n1-BN', 'F.t2-XL.t1', 'F.t_n2-XN.t1'],
    });
    expect(remove(d, 'F')).toEqual({ leftOpen: false, wires: ['BL-XL.t1', 'BN-XN.t1'] });
  });

  it('across the phases of a reversing starter', () => {
    for (const id of ['KM1', 'KM2']) {
      const r = remove(reversing(''), id);
      expect(joinedWrongly(reversing(''), S().diagram)).toEqual([]);
      expect(r.leftOpen).toBe(true);
      expect(r.wires).toHaveLength(6);
    }
  });

  it('across a contact with its seal-in contact beside it, or a lamp', () => {
    for (const [other, pins] of [['make-contact', ['t1', 't2']], ['indicator-light', ['t1', 't2']]] as const) {
      const d = doc({
        type: 'circuit',
        buses: [['BL', 'L'], ['BN', 'N']],
        parts: ['S:push-button', `K:${other}`, 'C:relay-coil'],
        wires: ['BL-S.t1', 'S.t2-J1', 'J1-C.t1', 'C.t2-BN', `BL-K.${pins[0]}`, `K.${pins[1]}-J1`],
      });
      expect(remove(d, 'S').leftOpen).toBe(true);
      expect(remove(d, 'C').wires).not.toContain('BN-J1');
    }
  });

  it('for a switch that is open, a tie, two supplies', () => {
    const line = (state?: Element['state']) =>
      doc({ parts: ['G:grid-source', { id: 'Q', kind: 'breaker', state }, 'L:load'], wires: ['G.t_bottom-Q.t1', 'Q.t2-L.t_top'] });
    expect(remove(line({ open: true }), 'Q')).toEqual({ leftOpen: true, wires: [] });
    expect(remove(line(), 'Q')).toEqual({ leftOpen: false, wires: ['G.t_bottom-L.t_top'] });
    const two = doc({
      buses: [['B1'], ['B2']],
      parts: ['G1:grid-source', 'G2:genset', 'Q1:breaker', 'Q2:breaker', 'S1:disconnector', 'T:breaker', 'S2:disconnector'],
      wires: ['G1.t_bottom-Q1.t1', 'Q1.t2-B1', 'G2.t_out-Q2.t1', 'Q2.t2-B2', 'B1-S1.t1', 'S1.t2-T.t1', 'T.t2-S2.t1', 'S2.t2-B2'],
    });
    expect(remove(two, 'T').leftOpen).toBe(true);
    expect(remove(two, 'S1', 'T', 'S2').leftOpen).toBe(true);
  });

  it('says nothing when a whole feeder goes', () => {
    const d = doc({ buses: [['B1']], parts: ['G:grid-source', 'Q:breaker', 'L:load'], wires: ['G.t_bottom-B1', 'B1-Q.t1', 'Q.t2-L.t_top'] });
    expect(remove(d, 'Q', 'L')).toEqual({ leftOpen: false, wires: ['B1-G.t_bottom'] });
  });
});

describe('a double-ended substation', () => {
  /** Two supplies, two transformers, ties closed at both levels. */
  const station = (more: { parts?: string[]; wires?: string[] } = {}) =>
    doc({
      buses: [['MA'], ['MB'], ['LA'], ['LB']],
      parts: [
        'G1:grid-source', 'G2:grid-source', 'Q1:breaker', 'Q2:breaker', 'TM:breaker', 'TL:breaker',
        'QA:breaker', 'CA:ct', 'TA:transformer-2w', 'QC:breaker',
        'QB:breaker', 'TB:transformer-2w', 'QD:breaker', ...(more.parts ?? []),
      ],
      wires: [
        'G1.t_bottom-Q1.t1', 'Q1.t2-MA', 'G2.t_bottom-Q2.t1', 'Q2.t2-MB',
        'MA-TM.t1', 'TM.t2-MB', 'LA-TL.t1', 'TL.t2-LB',
        'MA-QA.t1', 'QA.t2-CA.t1', 'CA.t2-TA.t1', 'TA.t2-QC.t1', 'QC.t2-LA',
        'MB-QB.t1', 'QB.t2-TB.t1', 'TB.t2-QD.t1', 'QD.t2-LB', ...(more.wires ?? []),
      ],
    });
  const opens = (d: DiagramFile, ids: string[]) =>
    ids.filter((id) => {
      const { leftOpen } = remove(d, id);
      expect(joinedWrongly(d, S().diagram)).toEqual([]);
      return leftOpen;
    });

  it('closes the feeders of the transformers, not the ties', () => {
    expect(opens(station(), ['QA', 'CA', 'QC', 'QB', 'QD', 'TM', 'TL'])).toEqual(['TM', 'TL']);
    const all = remove(station(), 'QA', 'QC', 'QB', 'QD');
    expect(all.leftOpen).toBe(false);
    expect(joinedWrongly(station(), S().diagram)).toEqual([]);
  });

  it('nor a breaker with another beside it, nor the way round a UPS through a transformer', () => {
    expect(opens(station({ parts: ['QP:breaker'], wires: ['MA-QP.t1', 'QP.t2-CA.t1'] }), ['QA', 'QP'])).toEqual(['QA', 'QP']);
    const ups = doc({
      buses: [['BI'], ['BO']],
      parts: ['G:grid-source', 'Q:breaker', 'U:ups', 'QB:breaker', 'TB:transformer-2w', 'QO:breaker'],
      wires: ['G.t_bottom-BI', 'BI-Q.t1', 'Q.t2-U.t_in', 'U.t_out-BO', 'BI-QB.t1', 'QB.t2-TB.t1', 'TB.t2-QO.t1', 'QO.t2-BO'],
    });
    expect(opens(ups, ['QB', 'QO'])).toEqual(['QB', 'QO']);
  });

  it('an open breaker stays open', () => {
    const d = station();
    d.elements.find((e) => e.id === 'QA')!.state = { open: true };
    expect(opens(d, ['QA'])).toEqual(['QA']);
  });

  it('a CT between two supplies closes, one to earth does not', () => {
    const d = doc({
      buses: [['B1'], ['B2']],
      parts: ['G1:grid-source', 'G2:genset', 'Q:breaker', 'C:ct', 'T:transformer-2w', 'CE:ct', 'E:earth', 'L:load'],
      wires: ['G1.t_bottom-B1', 'B1-Q.t1', 'Q.t2-C.t1', 'C.t2-T.t1', 'T.t2-B2', 'B2-G2.t_out', 'B2-J1', 'J1-L.t_top', 'J1-CE.t1', 'CE.t2-E.t1'],
    });
    expect(opens(d, ['Q', 'C', 'CE'])).toEqual(['Q', 'CE']);
  });
});

describe('generated circuits', () => {
  const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

  /** Series, parallel and ring arrangements between a few rails. */
  function generate(seed: number): DiagramFile {
    const r = rng(seed);
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
    const circuit = seed % 2 === 1;
    const two = circuit
      ? ['breaker', 'fuse', 'make-contact', 'break-contact', 'terminal-block', 'relay-coil', 'indicator-light', 'contactor-3p', 'breaker-3p', 'overload-relay-3p', 'fuse-3p', 'motor-3ph', 'transformer-2w', 'mcb-1pn']
      : ['breaker', 'fuse', 'disconnector', 'ct', 'energy-meter', 'soft-starter', 'contactor', 'transformer-2w', 'ups', 'series-reactor', 'inverter', 'load', 'earth', 'arrester', 'grid-source', 'genset', 'pv'];
    const names = circuit ? ['L1', 'L2', 'L3', 'N', 'PE'] : ['LV A', 'LV B', 'PE'];
    const buses = names.slice(0, 2 + Math.floor(r() * (names.length - 1))).map((n, i) => [`B${i}`, n] as [string, string]);
    const parts: string[] = [];
    const points: string[] = [...buses.map(([id]) => id), 'J0', 'J1', 'J2', 'J3'];
    const lib = S().internal.library;
    const wires: string[] = [];
    const n = 5 + Math.floor(r() * 8);
    for (let i = 0; i < n; i++) {
      const kind = pick(two);
      parts.push(`X${i}:${kind}`);
      const pins = lib.get(kind)!.terminals.map((t) => `X${i}.${t.id}`);
      for (const p of pins) {
        const k = r();
        if (k < 0.12) continue;
        if (k < 0.45 && points.length) wires.push(`${p}-${pick(points)}`);
        else {
          const open = parts.slice(0, -1).flatMap((q) => lib.get(q.split(':')[1])!.terminals.map((t) => `${q.split(':')[0]}.${t.id}`));
          const free = open.filter((o) => !wires.some((w) => w.split('-').includes(o)));
          wires.push(`${p}-${pick(free.length ? free : points)}`);
        }
      }
    }
    return doc({ ...(circuit ? { type: 'circuit' as const } : {}), buses, parts, wires });
  }

  it('never joins what was apart', () => {
    S().setDiagram({ version: '1', elements: [] } as DiagramFile);
    let closed = 0;
    let open = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const d = generate(seed);
      const r = rng(seed * 7919);
      const sets = [...d.elements.map((e) => [e.id]), ...[0, 1, 2].map(() => d.elements.filter(() => r() < 0.3).map((e) => e.id))];
      for (const ids of sets) {
        if (!ids.length) continue;
        const { leftOpen } = remove(d, ...ids);
        const plain = (d.wires ?? []).filter((w) => !w.ends.some((e) => ids.includes(e.split('.')[0]))).length;
        if ((S().diagram.wires?.length ?? 0) > plain) closed++;
        if (leftOpen) open++;
        const bad = joinedWrongly(d, S().diagram);
        if (bad.length) throw new Error(`seed ${seed}, without ${ids}: ${bad.join('; ')}`);
      }
    }
    // Both happen, or the test shows nothing.
    expect(closed).toBeGreaterThan(200);
    expect(open).toBeGreaterThan(200);
  });
});
