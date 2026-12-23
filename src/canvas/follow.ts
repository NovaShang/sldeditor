/**
 * Moving things on the canvas without going through React.
 *
 * While something is dragged, all that is drawn for it moves with it in the
 * same frame: symbol, name, pins, selection box, grips, markers. Each of them
 * sits in a layer of its own, so a layer tags what belongs to an object
 * (`data-element-id`, `data-element-label`, `data-annotation-id`,
 * `data-sheet-id`, or `data-follows` / `data-follows-annotation` where the
 * node is not the object itself) and everything tagged gets the same transform
 * put in front of its own. `release` takes it away again; the commit then
 * repaints through React as for any edit.
 */

type Transforms = ReadonlyMap<string, string>;

export interface Follow {
  /** Put `transform` in front of what is drawn for these objects, and put
   *  everything else back. */
  show(objects: Transforms, annotations?: Transforms, sheets?: Transforms): void;
  release(): void;
}

interface Node {
  el: Element;
  /** Its own transform. */
  own: string | null;
}

const OBJECT = ['data-element-id', 'data-element-label', 'data-follows'];
const ANNOTATION = ['data-annotation-id', 'data-follows-annotation'];
const SHEET = ['data-sheet-id'];

export function followIn(host: Element): Follow {
  let index: Map<string, Node[]> | null = null;
  const now = new Map<string, string>();

  /** Every tagged node by what it belongs to: read once, at the first move. */
  const read = () => {
    const out = new Map<string, Node[]>();
    for (const [space, attrs] of [['o', OBJECT], ['a', ANNOTATION], ['s', SHEET]] as const) {
      for (const attr of attrs) {
        for (const el of host.querySelectorAll(`[${attr}]`)) {
          // The names of buses look for a free spot: their layer draws them.
          if (attr === 'data-element-label' && el.closest('.ole-bus-name-layer')) continue;
          const key = `${space}:${el.getAttribute(attr)}`;
          const node = { el, own: el.getAttribute('transform') };
          const list = out.get(key);
          if (list) list.push(node);
          else out.set(key, [node]);
        }
      }
    }
    return out;
  };
  const set = (key: string, transform: string | null) => {
    if (now.get(key) === (transform ?? undefined)) return;
    if (transform) now.set(key, transform);
    else now.delete(key);
    for (const { el, own } of index?.get(key) ?? []) {
      const next = [transform, own].filter(Boolean).join(' ');
      if (next) el.setAttribute('transform', next);
      else el.removeAttribute('transform');
    }
  };

  return {
    show(objects, annotations, sheets) {
      index ??= read();
      const next = new Map<string, string>();
      for (const [space, transforms] of [['o', objects], ['a', annotations], ['s', sheets]] as const) {
        for (const [id, t] of transforms ?? []) next.set(`${space}:${id}`, t);
      }
      for (const key of [...now.keys()]) if (!next.get(key)) set(key, null);
      for (const [key, t] of next) if (t) set(key, t);
    },
    release() {
      for (const key of [...now.keys()]) set(key, null);
      index = null;
    },
  };
}
