/**
 * Half-transparent preview of the kind being placed, following the cursor
 * during the place tool.
 *
 * The cursor "carries" one of the new element's terminals (the tap-side
 * pin — same one `dropElement` snaps to a bus, and the same one used for
 * free-placement). Visually this means the pointer touches the pin you'd
 * expect to drop onto a wire/bus, not the element's centroid.
 *
 * In drag-from-terminal mode (`placeFromTerminal != null`) we additionally
 * draw a dashed wire from the source terminal to the pin it will connect to
 * (one per pole for a multi-pole pair) — same visual language as
 * `WirePreview`, so the user sees the connections committed on release.
 *
 * A free placement right on a conductor previews going in line: the ghost
 * sits on the wire, turned along it, and the conductor(s) it will cut are
 * highlighted with the cut points marked. Under a rail on a circuit diagram
 * the taps it will hang from are drawn as dashed conductors.
 */

import { keepWireRoutes, routesOfPlaced } from '../compiler';
import { uprightSymbolText } from '../lib/symbol-text';
import { useEditorStore } from '../store';
import { planTouchingPins } from '../store/touching-pins';
import type { WireEnd } from '../model';
import {
  freePlacement,
  planPlaceFromTerminal,
  planRailTaps,
  type PlaceLink,
} from './drop-on-bus';
import { planInsertOnWire, type InsertPlan } from './insert-on-wire';
import type { Turn } from './placed-turn';
import { InsertHighlight } from './InsertPreview';

const GHOST = '\u0000ghost';

export function PlaceGhost() {
  const tool = useEditorStore((s) => s.activeTool);
  const placeKind = useEditorStore((s) => s.placeKind);
  const cursor = useEditorStore((s) => s.cursorSvg);
  const fromRef = useEditorStore((s) => s.placeFromTerminal);
  // Through the compiled model, not the module-level lookup: the kind being
  // placed may be one this document defines.
  const internal = useEditorStore((s) => s.internal);
  const diagram = useEditorStore((s) => s.diagram);
  const library = internal.library;

  if (tool !== 'place' || !placeKind || !cursor) return null;
  const lib = library.get(placeKind);
  if (!lib) return null;

  // Same resolution as the commit, so the ghost shows exactly where the
  // element lands. Free-place: the tap-side pin on the cursor, lined up pole
  // for pole with a multi-pole device it sits under. Drag-from-terminal: the
  // pin that connects back to the source (and, for a multi-pole pair, every
  // further pole wired with it) — drawn as dashed conductors.
  let at: [number, number];
  let turn: Turn = {};
  let links: PlaceLink[] = [];
  let inLine: InsertPlan | null = null;
  if (fromRef) {
    const plan = planPlaceFromTerminal(lib, fromRef, cursor);
    if (!plan) return null;
    at = plan.placedAt;
    turn = plan.turn;
    links = plan.links;
  } else {
    // On a conductor: the symbol snaps in line and the wire(s) it would cut
    // light up. Under a rail (circuit diagrams): the taps it would get.
    inLine = planInsertOnWire(lib, cursor);
    if (inLine) {
      at = inLine.placement.at;
      turn = { rot: inLine.placement.rot };
    } else {
      ({ at, turn } = freePlacement(lib, cursor));
      links = planRailTaps(lib, at);
    }
  }

  // The conductors it gets, as the drop will route them.
  const routes = links.length > 0 && routesOfPlaced(
    keepWireRoutes(diagram, internal),
    internal,
    { id: GHOST, kind: placeKind },
    { at, rot: turn.rot ?? 0, mirror: !!turn.mirror },
    links.map((l) => ({ id: l.pin, ends: [l.from, `${GHOST}.${l.pin}`] })),
  );

  // Pins that will connect to the ones they land on: ringed, and a free
  // placement pulls the last few units onto the pin, as the drop does.
  const touch = inLine
    ? null
    : planTouchingPins(
        internal,
        {
          ...diagram,
          elements: [...diagram.elements, { id: GHOST, kind: placeKind }],
          layout: { ...(diagram.layout ?? {}), [GHOST]: { at, ...turn } },
          wires: [
            ...(diagram.wires ?? []),
            ...links.map((l) => ({ id: l.pin, ends: [l.from, `${GHOST}.${l.pin}`] as [WireEnd, WireEnd] })),
          ],
        },
        [GHOST],
        { magnet: links.length === 0 },
      );
  if (touch) at = [at[0] + touch.shift[0], at[1] + touch.shift[1]];

  return (
    <g className="ole-place-ghost-group" pointerEvents="none">
      {touch?.touches.map((t) => (
        <circle key={t.pin} cx={t.at[0]} cy={t.at[1]} r={7} className="ole-join" data-mode="preview" />
      ))}
      {inLine && <InsertHighlight plan={inLine} />}
      {links.map((l) => (
        <g key={`${l.from}>${l.pin}`}>
          <polyline
            points={((routes && routes.get(l.pin)) ||  [l.fromWorld, [l.fromWorld[0], l.pinWorld[1]], l.pinWorld])
              .map((p) => p.join())
              .join(' ')}
            className="ole-wire-preview-line"
          />
          <circle
            cx={l.fromWorld[0]}
            cy={l.fromWorld[1]}
            r={4}
            className="ole-wire-preview-anchor"
          />
        </g>
      ))}
      <g
        className="ole-place-ghost"
        transform={`translate(${at[0]} ${at[1]})${turn.rot ? ` rotate(${turn.rot})` : ''}${turn.mirror ? ' scale(-1 1)' : ''}`}
        opacity={0.5}
      >
        <g dangerouslySetInnerHTML={{ __html: uprightSymbolText(lib.svg, !!turn.mirror, turn.rot ?? 0) }} />
      </g>
    </g>
  );
}
