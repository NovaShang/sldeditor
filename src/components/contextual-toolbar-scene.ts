/**
 * What the selection toolbar has to know about the drawing: the box it stands
 * next to and the things it should not cover, in screen px. Everything comes
 * from the compiled model and the view, so following the selection costs no
 * layout work.
 */

import type { InternalModel } from '../compiler';
import { targetBox } from '../health/present';
import { annotationBBox } from '../lib/annotation-geom';
import { elementLabelBoxes } from '../lib/element-labels';
import type { DiagramFile, WireId } from '../model';
import { wiresOfNode } from '../store';
import { WEIGHT, type Obstacle, type ScreenBox } from './contextual-toolbar-place';

export interface ToolbarTarget {
  elements: readonly string[];
  wire: WireId | null;
  node: string | null;
  /** The wires of a whole circuit, marked as one band: the bar stands at its
   *  end, across the busbar if need be. */
  band?: readonly WireId[];
}

/** Drawing units to screen px: the view plus the canvas's place on the page. */
export interface ToScreen {
  x: number;
  y: number;
  scale: number;
}

type Pt = readonly [number, number];

/** Kept clear around a pin, and the length of the wire that starts there. */
const PIN_PX = 14;
const PIN_WAY_PX = 56;
/** Half the width of the smallest click target. */
const SYMBOL_PX = 12;
/** Room a line needs. */
const WIRE_PX = 4;

const intersects = (a: ScreenBox, b: ScreenBox) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

function clip(b: ScreenBox, area: ScreenBox): ScreenBox {
  return {
    left: Math.max(b.left, area.left),
    right: Math.min(b.right, area.right),
    top: Math.max(b.top, area.top),
    bottom: Math.min(b.bottom, area.bottom),
  };
}

function project(minX: number, minY: number, maxX: number, maxY: number, v: ToScreen): ScreenBox {
  return {
    left: v.x + minX * v.scale,
    right: v.x + maxX * v.scale,
    top: v.y + minY * v.scale,
    bottom: v.y + maxY * v.scale,
  };
}

const segment = (a: Pt, b: Pt, v: ToScreen): ScreenBox =>
  project(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), v);

function grow(b: ScreenBox, px: number): ScreenBox {
  return { left: b.left - px, right: b.right + px, top: b.top - px, bottom: b.bottom + px };
}

function selectedWires(d: DiagramFile, m: InternalModel, target: ToolbarTarget): WireId[] {
  if (target.elements.length > 0) return [];
  if (target.wire) return [target.wire];
  return target.node ? wiresOfNode(d, m, target.node).map((w) => w.id) : [];
}

/**
 * The visible part of what is selected. For wires the longest visible run: the
 * middle of an L's bounding box can be far from the wire. Null when nothing of
 * it is on screen.
 */
export function toolbarAnchor(
  d: DiagramFile,
  m: InternalModel,
  target: ToolbarTarget,
  v: ToScreen,
  area: ScreenBox,
): ScreenBox | null {
  if (target.elements.length > 0) {
    let u: ScreenBox | null = null;
    for (const id of target.elements) {
      const b = targetBox(m, id);
      if (!b) continue;
      const s = project(b.minX, b.minY, b.maxX, b.maxY, v);
      u = u
        ? {
            left: Math.min(u.left, s.left),
            right: Math.max(u.right, s.right),
            top: Math.min(u.top, s.top),
            bottom: Math.max(u.bottom, s.bottom),
          }
        : s;
    }
    if (!u) return null;
    for (const id of target.band ?? []) {
      for (const [x, y] of m.wireRenders.get(id)?.path ?? []) {
        const s = project(x, y, x, y, v);
        u.left = Math.min(u.left, s.left);
        u.right = Math.max(u.right, s.right);
        u.top = Math.min(u.top, s.top);
        u.bottom = Math.max(u.bottom, s.bottom);
      }
    }
    // A joint has no size of its own.
    u = grow(u, Math.max(0, 4 - (u.right - u.left) / 2));
    return intersects(u, area) ? clip(u, area) : null;
  }
  let best: ScreenBox | null = null;
  let longest = -1;
  for (const id of selectedWires(d, m, target)) {
    const path = m.wireRenders.get(id)?.path ?? [];
    for (let i = 1; i < path.length; i++) {
      const s = grow(segment(path[i - 1], path[i], v), 1);
      if (!intersects(s, area)) continue;
      const c = clip(s, area);
      const len = Math.max(c.right - c.left, c.bottom - c.top);
      if (len > longest) {
        longest = len;
        best = c;
      }
    }
  }
  return best;
}

/** Everything of the drawing within `reach` that the bar should not cover. */
export function toolbarObstacles(
  d: DiagramFile,
  m: InternalModel,
  target: ToolbarTarget,
  v: ToScreen,
  reach: ScreenBox,
): Obstacle[] {
  const out: Obstacle[] = [];
  const add = (b: ScreenBox, weight: number) => {
    if (intersects(b, reach)) out.push({ ...b, weight });
  };
  if (target.band) {
    // Beside a tall band the bar would stand among the next circuits.
    const b = toolbarAnchor(d, m, target, v, reach);
    if (b) add({ ...b, left: reach.left, right: reach.right }, WEIGHT.ownPin);
    return out;
  }
  const own = new Set(target.elements);
  const ownWires = new Set(selectedWires(d, m, target));

  for (const id of [...m.elements.keys(), ...m.buses.keys(), ...m.junctions.keys()]) {
    const b = targetBox(m, id);
    if (!b) continue;
    const s = project(b.minX, b.minY, b.maxX, b.maxY, v);
    // Thin symbols are wider to click than to look at.
    add(grow(s, Math.max(4, SYMBOL_PX - Math.min(s.right - s.left, s.bottom - s.top) / 2)), WEIGHT.symbol);
  }
  const labels = elementLabelBoxes(m, {
    labelMode: d.meta?.labelMode,
    labelFontSize: d.meta?.labelFontSize,
    sheets: d.sheets,
  });
  for (const l of labels.values()) {
    add(grow(project(l.x1, l.y1, l.x2, l.y2, v), 4), WEIGHT.label);
  }
  for (const a of d.annotations ?? []) {
    if (a.type !== undefined && a.type !== 'text' && a.type !== 'table') continue;
    const b = annotationBBox(a);
    add(project(b.minX, b.minY, b.maxX, b.maxY, v), WEIGHT.label);
  }

  for (const t of m.terminals.values()) {
    if (!own.has(t.elementId)) continue;
    const [x, y] = [v.x + t.world[0] * v.scale, v.y + t.world[1] * v.scale];
    const way = { left: x - PIN_PX, right: x + PIN_PX, top: y - PIN_PX, bottom: y + PIN_PX };
    if (t.orientation === 'n') way.top -= PIN_WAY_PX;
    else if (t.orientation === 's') way.bottom += PIN_WAY_PX;
    else if (t.orientation === 'w') way.left -= PIN_WAY_PX;
    else way.right += PIN_WAY_PX;
    add(way, WEIGHT.ownPin);
  }

  for (const w of d.wires ?? []) {
    const path = m.wireRenders.get(w.id)?.path;
    if (!path) continue;
    const attached =
      ownWires.has(w.id) || w.ends.some((e) => own.has(e) || own.has(e.split('.')[0]));
    for (let i = 1; i < path.length; i++) {
      add(
        grow(segment(path[i - 1], path[i], v), attached ? WIRE_PX * 2 : WIRE_PX),
        attached ? WEIGHT.ownWire : WEIGHT.wire,
      );
    }
    if (!ownWires.has(w.id)) continue;
    for (const p of [path[0], path[path.length - 1]]) {
      add(grow(segment(p, p, v), PIN_PX), WEIGHT.ownPin);
    }
  }
  return out;
}
