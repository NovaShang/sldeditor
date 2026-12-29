/**
 * Who works whom on a circuit diagram (`lib/operators.ts`): where the contacts
 * of a device are, what they are for where the circuit leaves no doubt, how
 * many there are and which are free, and that two devices of one name are
 * never taken for one.
 */

import { describe, expect, it } from 'vitest';
import { usualChoices } from '../../src/canvas/pull-part';
import { compile } from '../../src/compiler';
import { reversingStarter } from '../../src/fixtures/reversing-starter';
import { checkHealth } from '../../src/health';
import { placeContactIndex } from '../../src/lib/contact-index';
import { deviceOf, devicesOf, drawingGrid, holdPlaces, parseContactCount } from '../../src/lib/operators';
import type { DiagramFile, Element, WireEnd } from '../../src/model';

const look = (d: DiagramFile, id: string) => deviceOf(compile(d), id, d.sheets)!;
const uses = (d: DiagramFile) =>
  Object.fromEntries(devicesOf(compile(d), d.sheets).flatMap((x) => x.contacts.map((c) => [c.id, c.use])));
const codes = (d: DiagramFile) => checkHealth(d, compile(d)).issues.map((i) => i.code);

/** Devices by "id:kind:tag", wires by "a b"; L and N are rails. */
function circuit(parts: string[], wires: string[], rails: readonly string[] = ['L', 'N']): DiagramFile {
  const elements: Element[] = parts.map((p) => {
    const [id, kind, name] = p.split(':');
    return { id, kind, name };
  });
  return {
    version: '1',
    meta: { diagramType: 'circuit' },
    elements,
    buses: rails.map((id, i) => ({ id, name: id, layout: { at: [400, i * 600] as [number, number], span: 1200 } })),
    junctions: [...new Set(wires.flatMap((w) => w.split(' ')).filter((e) => /^J\d/.test(e)))].map((id, i) => ({
      id,
      layout: { at: [40 * i, 550] as [number, number] },
    })),
    layout: Object.fromEntries(elements.map((e, i) => [e.id, { at: [i * 80, 300] as [number, number] }])),
    wires: wires.map((w, i) => ({ id: `w${i}`, ends: w.split(' ') as [WireEnd, WireEnd] })),
  };
}

describe('the reversing starter', () => {
  const d = reversingStarter();
  it('finds every contact of a coil, on both sheets, with column, numbers and use', () => {
    const k1 = look(d, 'K1');
    expect(k1.clash).toBeNull();
    expect(k1.contacts.map((c) => [c.id, c.form, c.pins, c.sheet, c.column, c.use, c.feeds])).toEqual([
      ['K1m', 'main', '1-2 3-4 5-6', 1, 1, null, undefined],
      ['K1h', 'no', '13-14', 2, 2, 'hold', undefined],
      ['K1i', 'nc', '21-22', 2, 3, 'interlock', undefined],
      ['K1s', 'no', '33-34', 2, 5, 'signal', '-H1'],
    ]);
  });
  it('says the same from any piece of it', () => {
    for (const id of ['K1h', 'K1m', 'K1s']) expect(look(d, id).operators).toEqual(['K1']);
  });
  it('knows which contact is still free, and its numbers', () => {
    expect(look(d, 'K1').free).toEqual([{ form: 'no', kind: 'make-contact', pins: { t1: '43', t2: '44' } }]);
  });
  it('has nothing for the check to say about contacts', () => {
    expect(codes(d).filter((c) => /contact|operator|name/.test(c))).toEqual([]);
  });
  it('a single-line drawing has none of it', () => {
    const sld = { ...d, meta: {} };
    expect(devicesOf(compile(sld))).toEqual([]);
    expect(deviceOf(compile(sld), 'K1')).toBeNull();
  });
});

describe('what a contact is for is not guessed', () => {
  const K1 = ['S1:push-button:-S1', 'K:relay-coil:-K1', 'c:make-contact:-K1'];

  it('holds itself in: beside the start button of its own coil', () => {
    const d = circuit(K1, ['L S1.t1', 'S1.t2 K.t1', 'K.t2 N', 'S1.t1 c.t1', 'c.t2 K.t1']);
    expect(uses(d).c).toBe('hold');
  });
  it('1. beside the start button of another coil: a contact', () => {
    const d = circuit([...K1, 'K2:relay-coil:-K2', 'S2:push-button:-S2'], [
      'L S1.t1', 'S1.t2 K2.t1', 'K2.t2 N', 'S1.t1 c.t1', 'c.t2 K2.t1', 'L S2.t1', 'S2.t2 K.t1', 'K.t2 N',
    ]);
    expect(uses(d).c).toBeNull();
  });
  it('2. in series with its own coil: a contact', () => {
    const d = circuit(K1, ['L S1.t1', 'S1.t2 c.t1', 'c.t2 K.t1', 'K.t2 N']);
    expect(uses(d).c).toBeNull();
  });
  it('3. beside a break contact, which is closed anyway: a contact', () => {
    const d = circuit([...K1, 'S0:push-button-break:-S0'], [
      'L S1.t1', 'S1.t2 K.t1', 'K.t2 N', 'S1.t1 c.t1', 'c.t2 K.t1', 'S0.t1 S1.t1', 'S0.t2 K.t1',
    ]);
    expect(uses(d).c).toBeNull();
  });
  it('4. holding only together with a selector in series: a contact', () => {
    const d = circuit([...K1, 'S3:selector-switch:-S3'], [
      'L S1.t1', 'S1.t2 K.t1', 'K.t2 N', 'S1.t1 S3.t1', 'S3.t2 c.t1', 'c.t2 K.t1',
    ]);
    expect(uses(d).c).toBeNull();
  });

  const PAIR = ['Ka:relay-coil:-K1', 'Kb:relay-coil:-K2', 'a:break-contact:-K1', 'b:break-contact:-K2'];
  it('5. one coil keeps the other out, but not the other way round: a contact', () => {
    const d = circuit(PAIR, ['L Ka.t1', 'Ka.t2 N', 'L a.t1', 'a.t2 Kb.t1', 'Kb.t2 N']);
    expect(uses(d).a).toBeNull();
    const both = circuit(PAIR, ['L b.t1', 'b.t2 Ka.t1', 'Ka.t2 N', 'L a.t1', 'a.t2 Kb.t1', 'Kb.t2 N']);
    expect(uses(both)).toMatchObject({ a: 'interlock', b: 'interlock' });
  });
  it('6. a way round the interlock: a contact', () => {
    const d = circuit([...PAIR, 'S:push-button:-S9'], [
      'L b.t1', 'b.t2 Ka.t1', 'Ka.t2 N', 'L a.t1', 'a.t2 Kb.t1', 'Kb.t2 N', 'L S.t1', 'S.t2 Kb.t1',
    ]);
    expect(uses(d).a).toBeNull();
  });
  it('7. a timer that opens later is no interlock', () => {
    const d = circuit(PAIR, ['L b.t1', 'b.t2 Ka.t1', 'Ka.t2 N', 'L a.t1', 'a.t2 Kb.t1', 'Kb.t2 N']);
    d.elements[2].kind = 'on-delay-break-contact';
    d.elements[0].kind = 'time-relay';
    expect(uses(d).a).toBeNull();
  });
  it('8. a lamp and a coil on one contact: a contact', () => {
    const lamp = ['K:relay-coil:-K1', 'c:make-contact:-K1', 'H:indicator-light:-H1'];
    const only = circuit(lamp, ['L K.t1', 'K.t2 N', 'L c.t1', 'c.t2 H.t1', 'H.t2 N']);
    expect(uses(only).c).toBe('signal');
    const both = circuit([...lamp, 'V:solenoid-valve:-V1'], ['L K.t1', 'K.t2 N', 'L c.t1', 'c.t2 H.t1', 'H.t2 N', 'c.t2 V.t1', 'V.t2 N']);
    expect(uses(both).c).toBeNull();
  });
  it('9. to an input of a PLC, or with no supply drawn: a contact', () => {
    const plc = circuit(['K:relay-coil:-K1', 'c:make-contact:-K1', 'H:indicator-light:-H1', 'P:plc-inputs-8:-A1'], [
      'L K.t1', 'K.t2 N', 'L c.t1', 'c.t2 H.t1', 'H.t2 N',
    ]);
    const pin = compile(plc).elementToTerminals.get('P')![0];
    plc.wires!.push({ id: 'p', ends: ['c.t2', pin] });
    expect(uses(plc).c).toBeNull();
    const bare = circuit(K1, ['J1 S1.t1', 'S1.t2 K.t1', 'K.t2 J2', 'J1 c.t1', 'c.t2 K.t1'], []);
    expect(uses(bare).c).toBeNull();
    // Rails drawn as wires with their names are rails.
    bare.wires![0].label = 'L1';
    expect(uses(bare).c).toBe('hold');
  });
  it('10. where the drawing stops behind it: a contact', () => {
    const lamp = ['K:relay-coil:-K1', 'c:make-contact:-K1', 'H:indicator-light:-H1'];
    const wires = ['L K.t1', 'K.t2 N', 'L c.t1', 'c.t2 H.t1', 'H.t2 N'];
    const use = (parts: string[], more: string[]) => uses(circuit([...lamp, ...parts], [...wires, ...more])).c;
    expect(use([], [])).toBe('signal');
    // A terminal with nothing on its other side.
    expect(use(['X:terminal:-X1'], ['c.t2 X.t_top'])).toBeNull();
    expect(use(['X:terminal-block:-X1'], ['c.t2 X.t1'])).toBeNull();
    expect(use(['X:terminal:-X1'], ['c.t2 X.t_top', 'X.t_bottom H.t1'])).toBe('signal');
    // A branch that ends in a contact, at once or further on, or in a wire.
    const chain = ['K2:relay-coil:-K2', 'y:make-contact:-K2', 'z:make-contact:-K2'];
    expect(use(chain, ['c.t2 y.t1'])).toBeNull();
    expect(use(chain, ['c.t2 y.t1', 'y.t2 z.t1'])).toBeNull();
    expect(use([], ['c.t2 J1'])).toBeNull();
    // One that goes to an input of a PLC behind another contact.
    const plc = circuit([...lamp, ...chain, 'P:plc-inputs-8:-A1'], [...wires, 'c.t2 y.t1']);
    plc.wires!.push({ id: 'p', ends: ['y.t2', compile(plc).elementToTerminals.get('P')![0]] });
    expect(uses(plc).c).toBeNull();
    // A lamp test button is known all the way, and so is the spare way of a changeover.
    expect(use(['T:push-button:-S9'], ['L T.t1', 'T.t2 H.t1'])).toBe('signal');
    expect(use(['W:changeover-contact:-S8'], ['L W.t2', 'W.t1 H.t1'])).toBe('signal');
  });
  it('11. a start button or an interlock with a branch left open: contacts', () => {
    const hold = ['L S1.t1', 'S1.t2 K.t1', 'K.t2 N', 'S1.t1 c.t1', 'c.t2 K.t1'];
    expect(uses(circuit([...K1, 'X:terminal:-X1'], [...hold, 'S1.t2 X.t_top'])).c).toBeNull();
    expect(uses(circuit([...K1, 'y:make-contact:-K7'], [...hold, 'S1.t2 y.t1'])).c).toBeNull();
    const lock = ['L b.t1', 'b.t2 Ka.t1', 'Ka.t2 N', 'L a.t1', 'a.t2 Kb.t1', 'Kb.t2 N'];
    expect(uses(circuit([...PAIR, 'y:make-contact:-K7'], [...lock, 'a.t2 y.t1'])).a).toBeNull();
  });
  it('12. closed anyway by two break contacts in series: a contact', () => {
    const d = circuit([...K1, 'S5:push-button-break:-S5', 'S6:push-button-break:-S6'], [
      'L S1.t1', 'S1.t2 K.t1', 'K.t2 N', 'S1.t1 c.t1', 'c.t2 K.t1', 'S1.t1 S5.t1', 'S5.t2 S6.t1', 'S6.t2 K.t1',
    ]);
    expect(uses(d).c).toBeNull();
  });
  it('13. reaching its coil only by a contact that ties two coils: a contact', () => {
    const parts = [...K1, 'S2:push-button:-S2', 'K2:relay-coil:-K2', 'K3:relay-coil:-K3', 't:make-contact:-K3'];
    const wires = ['L S1.t1', 'S1.t2 K.t1', 'K.t2 N', 'L S2.t1', 'S2.t2 K2.t1', 'K2.t2 N', 'K3.t2 N', 'K.t1 t.t1', 't.t2 K2.t1'];
    expect(uses(circuit(parts, [...wires, 'S2.t1 c.t1', 'c.t2 S2.t2'])).c).toBeNull();
    expect(uses(circuit(parts, [...wires, 'S1.t1 c.t1', 'c.t2 S1.t2'])).c).toBe('hold');
    // A release in series with both is no tie.
    const release = circuit([...K1, 'K0:relay-coil:-K0', 'r:make-contact:-K0'], [
      'L S1.t1', 'S1.t2 r.t1', 'r.t2 K.t1', 'K.t2 N', 'S1.t1 c.t1', 'c.t2 S1.t2',
    ]);
    expect(uses(release).c).toBe('hold');
  });
  it('sees through terminals', () => {
    const d = circuit([...K1, 'X:terminal:-X1'], [
      'L S1.t1', 'S1.t2 X.t_top', 'X.t_bottom K.t1', 'K.t2 N', 'S1.t1 c.t1', 'c.t2 X.t_left',
    ]);
    expect(uses(d).c).toBe('hold');
  });
  it('gives up on a net with too many ways instead of hanging', () => {
    const parts = ['K:relay-coil:-K1', 'c:make-contact:-K1'];
    const wires = ['K.t2 N', 'c.t2 K.t1', 'L c.t1'];
    for (let i = 0; i < 12; i++) {
      for (let j = i + 1; j < 12; j++) {
        parts.push(`x${i}_${j}:push-button:-S${i * 20 + j}`);
        wires.push(`J${i} x${i}_${j}.t1`, `J${j} x${i}_${j}.t2`);
      }
    }
    wires.push('J0 K.t1');
    const started = performance.now();
    expect(uses(circuit(parts, wires)).c).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('two devices of one name', () => {
  it('two coils: no contact is given to either, and the check says so', () => {
    const d = reversingStarter();
    d.elements.find((e) => e.id === 'K2')!.name = '-K1';
    const k = look(d, 'K1h');
    expect(k.clash?.sort()).toEqual(['K1', 'K2']);
    expect(k.contacts.every((c) => c.use === null)).toBe(true);
    expect([k.has, k.over, k.free]).toEqual([null, false, []]);
    expect(codes(d)).toContain('duplicate-operator');
    expect(codes(d)).not.toContain('contact-overuse');
  });
  it('a coil and a motor breaker, a button and a selector, two equal buttons', () => {
    const names = (parts: string[]) => {
      const d = circuit(parts, []);
      return { clash: !!look(d, 'a').clash, said: codes(d).includes('name-shared') };
    };
    expect(names(['a:relay-coil:-K1', 'b:motor-breaker-3p:-K1', 'c:make-contact:-K1'])).toEqual({ clash: true, said: true });
    expect(names(['a:push-button:-S1', 'b:selector-switch:-S1'])).toEqual({ clash: true, said: true });
    expect(names(['a:push-button:-S1', 'b:push-button:-S1'])).toEqual({ clash: true, said: true });
    // One button with a make and a break block; one overload relay in three poles.
    expect(names(['a:push-button:-S1', 'b:push-button-break:-S1'])).toEqual({ clash: false, said: false });
    expect(names(['a:thermal-overload:-F1', 'b:thermal-overload:-F1', 'c:thermal-overload:-F1'])).toEqual({ clash: false, said: false });
  });
  it('a space and full-width characters make no other name', () => {
    const d = circuit(['a:relay-coil:-K1', 'b:make-contact:-K 1', 'c:make-contact:－Ｋ１', 'e:break-contact:- k1 '], []);
    expect(look(d, 'a').contacts.map((c) => c.id).sort()).toEqual(['b', 'c', 'e']);
  });
  it('two contacts of a coil on the same numbers are pointed out, and stay its own', () => {
    const d = circuit(['a:relay-coil:-K1', 'b:make-contact:-K1', 'c:make-contact:-K1'], []);
    expect(look(d, 'a')).toMatchObject({ clash: null, doubled: ['b', 'c'] });
    expect(checkHealth(d, compile(d)).issues.find((i) => i.code === 'name-shared')).toMatchObject({ severity: 'warning', targets: ['b', 'c'] });
    d.elements[2].pinLabels = { t1: '23', t2: '24' };
    expect(look(d, 'a').doubled).toEqual([]);
    expect(codes(d)).not.toContain('name-shared');
  });
  it('K1 and K11 are two devices', () => {
    const d = circuit(['a:relay-coil:-K1', 'b:relay-coil:-K11', 'c:make-contact:-K11'], []);
    expect(look(d, 'a').contacts).toEqual([]);
    expect(look(d, 'b').contacts.map((c) => c.id)).toEqual(['c']);
  });
});

describe('how many contacts there are', () => {
  it('reads what people write, and nothing else', () => {
    const t = (s: string) => {
      const c = parseContactCount(s);
      return c && [c.no, c.nc, c.co];
    };
    for (const s of ['2NO+2NC', '2NO 2NC', '2no/2nc', '22', '22E', '2a2b', '2S+2Ö', '2NA+2NC', '2NO + 2NF', '2常开2常闭', '2开2闭', '2НО+2НЗ']) {
      expect(t(s), s).toEqual([2, 2, 0]);
    }
    expect(t('3NO')).toEqual([3, 0, 0]);
    expect(t('2CO')).toEqual([0, 0, 2]);
    for (const s of ['', '230 V', 'LC1D09', 'many', '2NO, spare', '5', '10A', '6A', '5S', '24W', '2NO 2NC 10A', '1NO1NC,5s', '2a', '99NO', '12NO+12NC']) expect(t(s), s).toBeNull();
  });
  it('says nothing about free or too many when it is not known', () => {
    const d = reversingStarter();
    for (const e of d.elements) delete e.params;
    expect(look(d, 'K1')).toMatchObject({ has: null, over: false, free: [] });
    expect(codes(d)).not.toContain('contact-overuse');
  });
  it('says when more are drawn than there are', () => {
    const d = reversingStarter();
    d.elements.find((e) => e.id === 'K1')!.params = { contacts: '1NO+1NC' };
    expect(look(d, 'K1')).toMatchObject({ over: true, free: [] });
    const issue = checkHealth(d, compile(d)).issues.find((i) => i.code === 'contact-overuse')!;
    expect(issue).toMatchObject({ severity: 'warning', data: { tag: '-K1', has: '1NO+1NC', drawn: '2NO+1NC' } });
    expect(issue.targets[0]).toBe('K1');
  });
  it('is known from another device of the same type', () => {
    const d = reversingStarter();
    const [k1, k2] = ['K1', 'K2'].map((id) => d.elements.find((e) => e.id === id)!);
    k1.params = { model: 'AB-09', contacts: '2NO+2NC' };
    k2.params = { model: 'ab-09' };
    expect(look(d, 'K2').has).toEqual({ no: 2, nc: 2, co: 0 });
    // 13-14 and 21-22 as they are; 33-34 is not where 2NO+2NC has its second one.
    expect(look(d, 'K2').free).toEqual([{ form: 'nc', kind: 'break-contact', pins: { t1: '41', t2: '42' } }]);
  });
  it('numbers the free ones in the order of the standard', () => {
    const d = circuit(['K:relay-coil:-K1', 'c:make-contact:-K1'], []);
    d.elements[0].params = { contacts: '2NO+2NC' };
    expect(look(d, 'K').free.map((f) => Object.values(f.pins!).join('-'))).toEqual(['21-22', '31-32', '43-44']);
  });
  it('a make and a break on one common pin are one changeover', () => {
    const d = circuit(['K:relay-coil:-K1', 'a:make-contact:-K1', 'b:break-contact:-K1'], []);
    d.elements[0].params = { contacts: '1CO' };
    d.elements[1].pinLabels = { t1: '11', t2: '14' };
    d.elements[2].pinLabels = { t1: '11', t2: '12' };
    expect(look(d, 'K')).toMatchObject({ over: false, free: [], drawn: { no: 0, nc: 0, co: 1 } });
    d.elements[2].pinLabels = { t1: '21', t2: '22' };
    expect(look(d, 'K').over).toBe(true);
  });
});

describe('columns', () => {
  it('count the current paths from the left, on each sheet', () => {
    const d = reversingStarter();
    const pages = drawingGrid(compile(d), d.sheets).pages;
    expect(pages.map((p) => [p.sheet, p.axis, p.at.length])).toEqual([[1, 'x', 2], [2, 'x', 6]]);
  });
  it('count the rungs of a ladder from the top', () => {
    const d = circuit(['K:relay-coil:-K1', 'c:make-contact:-K1'], []);
    d.layout = { K: { at: [300, 100], rot: 270 }, c: { at: [100, 200], rot: 270 } };
    expect(drawingGrid(compile(d), undefined).pages).toEqual([{ sheet: null, axis: 'y', at: [100, 200] }]);
    expect(look(d, 'K').contacts[0]).toMatchObject({ column: 2, rung: true });
  });
});

describe('circuits one above the other', () => {
  /** Rails at y and y + 300, a coil and its contact with a lamp between them. */
  const one = (n: string, y: number) => ({
    elements: [
      { id: `S${n}`, kind: 'push-button', name: `-S${n}` },
      { id: `K${n}`, kind: 'relay-coil', name: `-K${n}` },
      { id: `c${n}`, kind: 'make-contact', name: `-K${n}` },
      { id: `H${n}`, kind: 'indicator-light', name: `-H${n}` },
    ],
    buses: [0, 300].map((dy, i) => ({ id: `${n}${'LN'[i]}`, layout: { at: [200, y + dy] as [number, number], span: 400 } })),
    layout: { [`S${n}`]: { at: [100, y + 80] }, [`K${n}`]: { at: [100, y + 220] }, [`c${n}`]: { at: [300, y + 80] }, [`H${n}`]: { at: [300, y + 220] } },
    wires: [[`${n}L`, `S${n}.t1`], [`S${n}.t2`, `K${n}.t1`], [`K${n}.t2`, `${n}N`], [`${n}L`, `c${n}.t1`], [`c${n}.t2`, `H${n}.t1`], [`H${n}.t2`, `${n}N`]].map(
      (ends, i) => ({ id: `w${n}${i}`, ends }),
    ),
  });
  const both = (gap = 500) => {
    const [a, b] = [one('1', 0), one('2', gap)];
    return {
      version: '1',
      meta: { diagramType: 'circuit', contactIndex: true },
      elements: [...a.elements, ...b.elements],
      buses: [...a.buses, ...b.buses],
      layout: { ...a.layout, ...b.layout },
      wires: [...a.wires, ...b.wires],
    } as unknown as DiagramFile;
  };
  it('have their own paths, the numbers going on', () => {
    const d = both();
    expect(drawingGrid(compile(d), undefined).pages.map((p) => [p.at, p.before])).toEqual([[[100, 300], 0], [[100, 300], 2]]);
    expect(look(d, 'K1').contacts[0].column).toBe(2);
    expect(look(d, 'K2').contacts[0].column).toBe(4);
  });
  it('are one where something stands between them, or one has no coil or lamp', () => {
    const d = both();
    d.elements.push({ id: 'M', kind: 'break-contact', name: '-K1' });
    d.layout!.M = { at: [500, 400] };
    d.wires!.push({ id: 'm1', ends: ['1N', 'M.t1'] }, { id: 'm2', ends: ['M.t2', '2L'] });
    expect(drawingGrid(compile(d), undefined).pages).toHaveLength(1);
    const e = both();
    for (const x of e.elements) if (/^[KH]2/.test(x.id)) x.kind = 'fuse';
    expect(drawingGrid(compile(e), undefined).pages).toHaveLength(1);
  });
  it('get their numbers and lists each under their own rails', () => {
    const { texts, boxes } = placeContactIndex(compile(both()), 7);
    const y = (text: string) => texts.find((t) => t.strong && t.text === text)!.y;
    expect(texts.filter((t) => t.strong).map((t) => t.text)).toEqual(['1', '2', '3', '4']);
    for (const n of ['1', '2']) expect(y(n) > 300 && y(n) < 500).toBe(true);
    for (const n of ['3', '4']) expect(y(n)).toBeGreaterThan(800);
    expect(boxes).toHaveLength(2);
    expect(boxes[0].maxY).toBeLessThan(500);
  });
  it('without room between them, no list stands on the other circuit', () => {
    const { boxes } = placeContactIndex(compile(both(325)), 7);
    // Above the upper one, below the lower one.
    expect(boxes[0].maxY).toBeLessThan(0);
    expect(boxes[1].minY).toBeGreaterThan(625);
  });
});

describe('where a holding contact can go', () => {
  it('of three starters on one rail, the one whose button is pulled from', () => {
    const n = ['1', '2', '3'];
    const d = circuit(
      n.flatMap((i) => [`S${i}:push-button:-S${i}`, `K${i}:relay-coil:-K${i}`]),
      n.flatMap((i) => [`L S${i}.t1`, `S${i}.t2 K${i}.t1`, `K${i}.t2 N`]),
    );
    const m = compile(d);
    for (const i of n) expect(holdPlaces(m, `S${i}.t1`).map((p) => p.device.tag)).toEqual([`-K${i}`]);
    // From the rail nobody can tell which: all of them.
    expect(holdPlaces(m, 'L').map((p) => p.device.tag)).toEqual(['-K1', '-K2', '-K3']);
    // From the wire to one of them, that one first.
    expect(holdPlaces(m, { wire: 'w3' })[0].device.tag).toBe('-K2');
    expect(usualChoices(m, d, { end: 'S2.t1' }).filter((c) => c.hold).map((c) => c.device!.tag)).toEqual(['-K2']);
    expect(usualChoices(m, d, { end: 'S2.t1' })[0].hold).toBeTruthy();
  });

  it('beside the start button of the coil, once', () => {
    const d = circuit(['S1:push-button:-S1', 'K:relay-coil:-K1'], ['L S1.t1', 'S1.t2 K.t1', 'K.t2 N']);
    const from = (end: WireEnd) => holdPlaces(compile(d), end).map((p) => [p.device.tag, p.button, p.near, p.far]);
    expect(from('S1.t2')).toEqual([['-K1', 'S1', 'S1.t2', 'S1.t1']]);
    expect(from('S1.t1')).toEqual([['-K1', 'S1', 'S1.t1', 'S1.t2']]);
    expect(from('N')).toEqual([]);
    d.elements.push({ id: 'c', kind: 'make-contact', name: '-K1' });
    d.wires!.push({ id: 'x', ends: ['S1.t1', 'c.t1'] }, { id: 'y', ends: ['S1.t2', 'c.t2'] });
    expect(from('S1.t2')).toEqual([]);
  });
});
