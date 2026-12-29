/**
 * Circuit diagrams: a wire pulled into empty space asks what goes there. What
 * there is to choose from, and the drawing with the choice placed and wired,
 * as a pure step: the preview and the change are the same call.
 *
 * A contact that holds its coil in goes beside the start button and gets both
 * of its ends wired, whichever side the wire was pulled from.
 */

import { create } from 'zustand';
import { compile, type InternalModel } from '../compiler';
import { transformOrientation, transformPoint } from '../compiler/transforms';
import { pinLabelsWith, nextContactPins } from '../lib/contact-numbers';
import { deviceOf, devicesOf, drawingGrid, formOf, holdPlaces, type Device, type HoldPlace } from '../lib/operators';
import type { DiagramFile, Element, ElementId, Orientation, Placement, TerminalRef } from '../model';
import { sheetIndexAt } from '../model/sheet';
import { withNewWire, type WireEndSpec } from '../store/connect-wire';
import { emitGesture } from '../store/gesture-events';
import { newPlacedElement } from '../store/id-allocator';
import { useEditorStore } from '../store';

type Pt = [number, number];

export interface PartChoice {
  id: string;
  kind: string;
  /** The device it is a contact of. */
  device?: Device;
  /** Beside this start button. */
  hold?: HoldPlace;
}

export interface Pull {
  from: WireEndSpec;
  fromWorld: Pt;
  at: Pt;
  screen: Pt;
  /** The route of the wire alone, out of a supply rail. */
  path?: Pt[];
  rail?: boolean;
}

interface PullState {
  pull: Pull | null;
  /** What the preview shows; null is the wire alone. */
  choice: PartChoice | null;
}

export const usePull = create<PullState>(() => ({ pull: null, choice: null }));

export const closePull = (): void => usePull.setState({ pull: null, choice: null });

/** Not a pull, but a slip of the pointer. */
const MIN_PULL = 20;

/**
 * Ask what goes at the end of a wire that was let go in the open. False when
 * that is not the case here, and the wire is to be drawn as it is.
 */
export function askForPart(
  from: { spec: WireEndSpec; world: readonly [number, number] },
  to: { spec: WireEndSpec; world: readonly [number, number] },
  e: { clientX: number; clientY: number },
  more: Pick<Pull, 'path' | 'rail'> = {},
): boolean {
  const { internal } = useEditorStore.getState();
  if (internal.diagramType !== 'circuit' || !('junctionAt' in to.spec) || 'junctionAt' in from.spec) return false;
  if (Math.hypot(to.world[0] - from.world[0], to.world[1] - from.world[1]) < MIN_PULL) return false;
  usePull.setState({
    pull: { from: from.spec, fromWorld: [...from.world], at: [...to.world], screen: [e.clientX, e.clientY], ...more },
    choice: null,
  });
  return true;
}

/** Offered before anything is typed, after the contacts of the coils there are. */
const USUAL = ['push-button', 'push-button-break', 'relay-coil', 'indicator-light', 'terminal'];
/** With more coils than this the list is not read any more; typing finds them. */
const MAX_COILS = 3;

/** Contacts of what is on the drawing, those that would hold a coil in first. */
export function contactChoices(m: InternalModel, d: DiagramFile, from: WireEndSpec): PartChoice[] {
  const holds = 'junctionAt' in from ? [] : holdPlaces(m, 'end' in from ? from.end : { wire: from.onWire }, d.sheets);
  const out: PartChoice[] = holds.map((hold) => ({ id: `hold:${hold.device.key}:${hold.button}`, kind: 'make-contact', device: hold.device, hold }));
  for (const device of devicesOf(m, d.sheets)) {
    if (device.clash || device.family !== 'coil') continue;
    const timer = m.elements.get(device.operators[0])?.element.kind === 'time-relay' ? 'on-delay-' : '';
    for (const form of ['make', 'break']) {
      const kind = `${timer}${form}-contact`;
      out.push({ id: `${kind}:${device.key}`, kind, device });
    }
  }
  return out;
}

export function usualChoices(m: InternalModel, d: DiagramFile, from: WireEndSpec): PartChoice[] {
  const contacts = contactChoices(m, d, from);
  const holds = contacts.filter((c) => c.hold);
  // The make contact that holds its coil in is offered as that; as any other
  // contact it is found by typing.
  const holding = new Set(holds.map((c) => c.device!.key));
  const others = contacts
    .filter((c) => !c.hold && !(formOf(c.kind) === 'no' && holding.has(c.device!.key)))
    .slice(0, 2 * MAX_COILS);
  return [...holds, ...others, ...USUAL.map((kind) => ({ id: kind, kind }))];
}

const BACK: Record<Orientation, (dx: number, dy: number) => boolean> = {
  n: (dx, dy) => dy > 0 && dy >= Math.abs(dx),
  s: (dx, dy) => dy < 0 && -dy >= Math.abs(dx),
  w: (dx, dy) => dx > 0 && dx >= Math.abs(dy),
  e: (dx, dy) => dx < 0 && -dx >= Math.abs(dy),
};
/** Room for the corner between a wire that comes from the side and the pin. */
const CORNER = 20;
/** A holding contact stands at least this far from its button. */
const BESIDE = 60;

/** Where a symbol goes at the end of the pulled wire, and on which pin. */
function placeAtEnd(m: InternalModel, d: DiagramFile, kind: string, p: Pull): { place: Placement; pin: string } | null {
  const pins = m.library.get(kind)?.terminals ?? [];
  if (pins.length === 0) return null;
  const page = sheetIndexAt(d.sheets, p.at);
  const ladder = drawingGrid(m, d.sheets).pages.find((g) => g.sheet === (page < 0 ? null : page + 1))?.axis === 'y';
  // On a ladder the current runs across: the upper pin is then the left one.
  const lying = ladder && pins.every((t) => t.orientation === 'n' || t.orientation === 's');
  const frame = { at: [0, 0] as Pt, rot: lying ? (270 as const) : (0 as const), mirror: false };
  const turned = pins.map((t) => ({ id: t.id, at: transformPoint([t.x, t.y], frame), o: transformOrientation(t.orientation, frame) }));
  const [dx, dy] = [p.at[0] - p.fromWorld[0], p.at[1] - p.fromWorld[1]];
  const straight = turned.find((t) => BACK[t.o](dx, dy));
  const pin = straight ?? turned.find((t) => t.o === (lying ? 'w' : 'n')) ?? turned[0];
  const [cx, cy] = straight ? [0, 0] : lying ? [CORNER, 0] : [0, CORNER];
  const at: Pt = [p.at[0] + cx - pin.at[0], p.at[1] + cy - pin.at[1]];
  return { place: { at, ...(lying ? { rot: 270 as const } : {}) }, pin: pin.id };
}

/** On the wire that leaves a pin straight on, a little way off it, where a
 *  tap reads better than on the pin; else the pin. */
function beside(m: InternalModel, d: DiagramFile, pin: TerminalRef): WireEndSpec {
  const t = m.terminals.get(pin);
  if (!t) return { end: pin };
  const out = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] }[t.orientation];
  for (const w of d.wires ?? []) {
    if (!w.ends.includes(pin)) continue;
    const path = m.wireRenders.get(w.id)?.path ?? [];
    const [a, b] = w.ends[0] === pin ? path : [...path].reverse();
    if (!a || !b) continue;
    const far = (b[0] - a[0]) * out[0] + (b[1] - a[1]) * out[1];
    if (far >= 2 * CORNER) return { onWire: w.id, at: [a[0] + out[0] * CORNER, a[1] + out[1] * CORNER] };
  }
  return { end: pin };
}

/** The drawing with the choice placed and wired; null when it cannot be. */
export function withPart(
  d: DiagramFile,
  m: InternalModel,
  p: Pull,
  choice: PartChoice,
): { diagram: DiagramFile; id: ElementId } | null {
  const { hold, device, kind } = choice;
  let place: Placement;
  let pin: string;
  if (hold) {
    const button = m.layout.get(hold.button);
    if (!button) return null;
    const k = button.rot % 180 === 0 ? 0 : 1;
    const by = p.at[k] - button.at[k];
    const at: Pt = [...button.at];
    at[k] += Math.abs(by) < BESIDE ? (by < 0 ? -BESIDE : BESIDE) : by;
    const { rot, mirror } = button;
    place = { at, ...(rot ? { rot } : {}), ...(mirror ? { mirror } : {}) };
    pin = hold.near.slice(hold.near.indexOf('.') + 1);
  } else {
    const end = placeAtEnd(m, d, kind, p);
    if (!end) return null;
    ({ place, pin } = end);
  }
  const { id, ...given } = newPlacedElement(d, kind);
  const element: Element = { id, kind, ...given };
  if (device) {
    element.name = device.tag;
    // The one that is still free, where that is known; else the next number.
    const free = device.free.find((f) => f.kind === kind)?.pins;
    const pins = free ?? nextContactPins(d, device.tag, kind, id, m.library);
    const labels = pins && pinLabelsWith(element, pins, m.library);
    if (labels) element.pinLabels = labels;
  }
  let next: DiagramFile = {
    ...d,
    elements: [...d.elements, element],
    layout: { ...(d.layout ?? {}), [id]: place },
  };
  let model = compile(next);
  const wire = (from: WireEndSpec, to: string) => {
    next = withNewWire(next, from, { end: `${id}.${to}` as TerminalRef }, { model }).diagram;
    model = compile(next);
  };
  const onPin = hold && 'end' in p.from && p.from.end === hold.near;
  wire(onPin ? beside(model, next, hold.near) : p.from, pin);
  if (hold) wire(beside(model, next, hold.far), hold.far.slice(hold.far.indexOf('.') + 1));
  return { diagram: next, id };
}

/** Do it: one undo step. */
export function placePart(p: Pull, choice: PartChoice): void {
  const s = useEditorStore.getState();
  // What it was a contact of may have been changed since the list was made.
  const device = choice.device && deviceOf(s.internal, choice.device.operators[0], s.diagram.sheets);
  let made: ElementId | null = null;
  s.dispatch((d) => {
    const r = withPart(d, s.internal, p, device ? { ...choice, device } : choice);
    made = r?.id ?? null;
    return r?.diagram ?? d;
  });
  closePull();
  if (made) s.setSelection([made]);
  emitGesture(choice.device ? 'add_contact' : 'quick_insert');
}

/** The wire alone, to a loose end, as it was pulled. */
export function placeWireOnly(p: Pull): void {
  closePull();
  const before = useEditorStore.getState().diagram;
  useEditorStore.getState().connectWire(p.from, { junctionAt: p.at }, { path: p.path });
  if (p.rail && useEditorStore.getState().diagram !== before) emitGesture('rail_branch');
}
