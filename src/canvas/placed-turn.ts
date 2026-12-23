/**
 * Which way round a symbol goes down when it is placed by hand.
 *
 * The library draws a PV module with its pin at the bottom and a battery lying
 * down. On a single-line diagram both hang below the converter or the board
 * that they belong to, so they used to need a turn, every time. They are now
 * put down with a pin towards what they will be wired to: the bus or pin they
 * are placed on, else the nearest free pin or bus above or below. With neither,
 * a PV module keeps its pin at the bottom: arrays are drawn first, at the top.
 *
 * Only here, at the moment of placing: symbols, stored drawings and rotations
 * that somebody has asked for are not touched, and circuit diagrams keep the
 * library's way.
 */

import { transformOrientation, transformPoint } from '../compiler/transforms';
import type { InternalModel } from '../compiler/internal-model';
import type { LibraryEntry, Orientation, Placement } from '../model';

type Pt = [number, number];
export type Turn = Pick<Placement, 'rot' | 'mirror'>;

/** By which way the pin is to face. A PV module is turned over rather than
 *  round: its name stays at the right. */
const TURNS: Readonly<Record<string, Readonly<Record<Orientation, Turn>>>> = {
  pv: { s: {}, n: { rot: 180, mirror: true }, w: { rot: 90 }, e: { rot: 270 } },
  battery: { n: { rot: 90 }, s: { rot: 90 }, w: {}, e: {} },
};

/** The symbol turns to what it is placed on. */
export const turnsWhenPlaced = (lib: LibraryEntry | undefined, m: InternalModel): boolean =>
  !!lib && m.diagramType === 'sld' && Object.hasOwn(TURNS, lib.id);

export interface Turned {
  /** The symbol with its pins where they are after the turn. */
  lib: LibraryEntry;
  turn: Turn;
}

/** `lib` with a pin facing `o`; as it is when it is not one that turns. */
export function turnedTo(lib: LibraryEntry, m: InternalModel, o: Orientation): Turned {
  const turn = turnsWhenPlaced(lib, m) ? TURNS[lib.id][o] : {};
  if (!turn.rot && !turn.mirror) return { lib, turn };
  const frame = { at: [0, 0] as Pt, rot: turn.rot ?? 0, mirror: !!turn.mirror };
  const terminals = lib.terminals.map((t) => {
    const [x, y] = transformPoint([t.x, t.y], frame);
    return { ...t, x, y, orientation: transformOrientation(t.orientation, frame) };
  });
  // The pin asked for comes first: it is the one that is held and wired.
  terminals.sort((a, b) => Number(b.orientation === o) - Number(a.orientation === o));
  return { lib: { ...lib, terminals }, turn };
}

/** How far a free pin above or below is looked for, and how far to the side. */
const REACH = 240;
const ASIDE = 40;

/** The way a symbol put down free at `at` should face. */
export function facingWhenFree(m: InternalModel, at: Pt): Orientation {
  const wired = new Set([...m.nodes.values()].flatMap((n) => (n.terminals.length > 1 ? n.terminals : [])));
  let best: { far: number; o: Orientation } = { far: REACH, o: 's' };
  for (const t of m.terminals.values()) {
    if (t.role || wired.has(t.ref) || Math.abs(t.world[0] - at[0]) > ASIDE) continue;
    const down = at[1] - t.world[1];
    if (t.orientation !== (down > 0 ? 's' : 'n')) continue;
    if (Math.abs(down) < best.far) best = { far: Math.abs(down), o: down > 0 ? 'n' : 's' };
  }
  for (const { geometry: g } of m.buses.values()) {
    if (g.axis !== 'x' || Math.abs(at[0] - g.at[0]) > g.span / 2) continue;
    const down = at[1] - g.at[1];
    if (Math.abs(down) < best.far) best = { far: Math.abs(down), o: down > 0 ? 'n' : 's' };
  }
  return best.o;
}
