import type { DiagramFile, Element, Wire } from '../model';

/**
 * A reversing starter on two sheets: the main circuit on the first, the
 * control circuit on the second. Two contactors that hold themselves in, keep
 * each other out and light a lamp each. For tests and for trying things out.
 */
export function reversingStarter(): DiagramFile {
  const elements: Element[] = [
    { id: 'X0', kind: 'supply-3ph', name: '-X0' },
    { id: 'Q1', kind: 'breaker-3p', name: '-Q1' },
    { id: 'K1m', kind: 'contactor-3p', name: '-K1', params: { In: 9 } },
    { id: 'K2m', kind: 'contactor-3p', name: '-K2', params: { In: 9 } },
    { id: 'M1', kind: 'motor-3ph', name: '-M1' },
    { id: 'S0', kind: 'push-button-break', name: '-S0' },
    { id: 'S1', kind: 'push-button', name: '-S1' },
    { id: 'S2', kind: 'push-button', name: '-S2' },
    { id: 'K1', kind: 'relay-coil', name: '-K1', params: { Uc: '230 V', contacts: '3NO+1NC' } },
    { id: 'K2', kind: 'relay-coil', name: '-K2', params: { Uc: '230 V', contacts: '3NO+1NC' } },
    { id: 'K1h', kind: 'make-contact', name: '-K1' },
    { id: 'K2h', kind: 'make-contact', name: '-K2' },
    { id: 'K1i', kind: 'break-contact', name: '-K1' },
    { id: 'K2i', kind: 'break-contact', name: '-K2' },
    { id: 'K1s', kind: 'make-contact', name: '-K1', pinLabels: { t1: '33', t2: '34' } },
    { id: 'K2s', kind: 'make-contact', name: '-K2', pinLabels: { t1: '33', t2: '34' } },
    { id: 'H1', kind: 'indicator-light', name: '-H1' },
    { id: 'H2', kind: 'indicator-light', name: '-H2' },
  ];
  /** The second sheet starts here. */
  const X = 1300;
  const at = (x: number, y: number) => ({ at: [x, y] as [number, number] });
  const w = (id: string, a: string, b: string, more: Partial<Wire> = {}): Wire => ({ id, ends: [a, b], ...more });
  const phases = ['L1', 'L2', 'L3'];
  return {
    version: '1',
    meta: { title: 'Reversing starter', diagramType: 'circuit', wireHops: true, contactIndex: true },
    sheets: [
      { id: 's1', paper: 'a4', orientation: 'landscape', at: [0, 0], title: 'Main circuit' },
      { id: 's2', paper: 'a4', orientation: 'landscape', at: [1200, 0], title: 'Control circuit' },
    ],
    elements,
    buses: [
      { id: 'L', name: 'L', layout: { at: [X + 330, 70], span: 700 } },
      { id: 'N', name: 'N', layout: { at: [X + 330, 510], span: 700 } },
    ],
    junctions: [
      ...phases.flatMap((_, i) => [
        { id: `P${i}`, layout: { at: [280 + 20 * i, 230 + 10 * i] as [number, number] } },
        { id: `R${i}`, layout: { at: [280 + 20 * i, 370 + 10 * i] as [number, number] } },
      ]),
      { id: 'J1', layout: { at: [X + 40, 180] } },
      { id: 'J2', layout: { at: [X + 40, 300] } },
      { id: 'J3', layout: { at: [X + 260, 180] } },
      { id: 'J4', layout: { at: [X + 260, 300] } },
    ],
    layout: {
      X0: at(300, 80),
      Q1: at(300, 180),
      K1m: at(300, 300),
      K2m: at(480, 300),
      M1: at(300, 480),
      S0: at(X + 40, 130),
      S1: at(X + 40, 250),
      K1h: at(X + 150, 250),
      S2: at(X + 260, 250),
      K2h: at(X + 370, 250),
      K2i: at(X + 40, 350),
      K1i: at(X + 260, 350),
      K1: at(X + 40, 440),
      K2: at(X + 260, 440),
      K1s: at(X + 480, 250),
      K2s: at(X + 590, 250),
      H1: at(X + 480, 440),
      H2: at(X + 590, 440),
    },
    wires: [
      ...phases.map((l, i) => w(`m${i}`, `X0.t_l${i + 1}`, `Q1.t${2 * i + 1}`, { label: l })),
      ...phases.flatMap((_, i) => [
        w(`p${i}`, `Q1.t${2 * i + 2}`, `P${i}`),
        w(`p${i}a`, `P${i}`, `K1m.t${2 * i + 1}`),
        w(`p${i}b`, `P${i}`, `K2m.t${2 * i + 1}`, { path: [[280 + 20 * i, 230 + 10 * i], [460 + 20 * i, 230 + 10 * i], [460 + 20 * i, 280]] }),
        w(`r${i}`, `K1m.t${2 * i + 2}`, `R${i}`),
        w(`r${i}a`, `R${i}`, `M1.t_${'uvw'[i]}`),
        // The two outer phases change places.
        w(`r${i}b`, `R${i}`, `K2m.t${6 - 2 * i}`, { path: [[280 + 20 * i, 370 + 10 * i], [500 - 20 * i, 370 + 10 * i], [500 - 20 * i, 320]] }),
      ]),
      w('c1', 'L', 'S0.t1'),
      w('c2', 'S0.t2', 'J1'),
      w('c3', 'J1', 'S1.t1'),
      w('c4', 'J1', 'K1h.t1', { path: [[X + 40, 180], [X + 150, 180], [X + 150, 210]] }),
      w('c5', 'J1', 'J3'),
      w('c6', 'J3', 'S2.t1'),
      w('c7', 'J3', 'K2h.t1', { path: [[X + 260, 180], [X + 370, 180], [X + 370, 210]] }),
      w('c8', 'S1.t2', 'J2'),
      w('c9', 'K1h.t2', 'J2'),
      w('c10', 'J2', 'K2i.t1'),
      w('c11', 'K2i.t2', 'K1.t1'),
      w('c12', 'K1.t2', 'N'),
      w('c13', 'S2.t2', 'J4'),
      w('c14', 'K2h.t2', 'J4'),
      w('c15', 'J4', 'K1i.t1'),
      w('c16', 'K1i.t2', 'K2.t1'),
      w('c17', 'K2.t2', 'N'),
      w('c18', 'L', 'K1s.t1'),
      w('c19', 'K1s.t2', 'H1.t1'),
      w('c20', 'H1.t2', 'N'),
      w('c21', 'L', 'K2s.t1'),
      w('c22', 'K2s.t2', 'H2.t1'),
      w('c23', 'H2.t2', 'N'),
    ],
  };
}
