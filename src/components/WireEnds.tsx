/**
 * What a wire is joined to, in the words of the drawing: the name printed
 * beside the device and which of its pins. Ids and pin keys (`w_QF1.t2…`) are
 * the file's business and never shown.
 */

import { revealSoon } from '../canvas/reveal';
import { useT } from '../i18n';
import { termKey } from '../i18n/circuit-terms';
import { useLibT } from '../i18n/library';
import { pinName } from '../i18n/pin-names';
import { nameLines } from '../lib/element-labels';
import type { Orientation, TerminalRef } from '../model';
import { useEditorStore } from '../store';
import { showOwn } from '../store/own-card';

const SIDE = { n: 'pin.top', s: 'pin.bottom', w: 'pin.left', e: 'pin.right' } as const satisfies Record<Orientation, string>;

export interface WireEndText {
  /** What to select: an element, busbar or junction. */
  id: string;
  name: string;
  /** The kind of thing, unless that is all there is to say. */
  kind?: string;
  /** The pin's own name, else the side it is on. */
  pin?: string;
}

export function useDescribeEnd(): (end: string) => WireEndText {
  const t = useT();
  const libT = useLibT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const circuit = internal.diagramType === 'circuit';
  return (end) => {
    const dot = end.indexOf('.');
    const id = dot < 0 ? end : end.slice(0, dot);
    const el = dot < 0 ? undefined : diagram.elements.find((e) => e.id === id);
    if (!el) {
      const bus = diagram.buses?.find((b) => b.id === id);
      const kind = t(bus ? termKey('props.bus', circuit) : 'props.junction');
      const name = (bus ?? diagram.junctions?.find((j) => j.id === id))?.name?.trim();
      return name ? { id, name, kind } : { id, name: kind };
    }
    const lib = internal.library.get(el.kind);
    const pin = end.slice(dot + 1);
    const side = internal.terminals.get(end as TerminalRef)?.orientation;
    const kind = lib ? libT(`${lib.id}.name`, lib.name) : el.kind;
    return {
      id,
      // A device without a name is printed under its id ("QF3").
      name: nameLines(el.name, el.id).join(' '),
      kind,
      pin: pinName(t, el, lib, pin, circuit) ?? (side && (lib?.terminals.length ?? 0) > 1 ? t(SIDE[side]) : undefined),
    };
  };
}

/** One thing a wire is joined to; a click selects it and brings it into view. */
export function WireEndRow({ end, pins }: { end: WireEndText; pins?: string }) {
  const t = useT();
  return (
    <li>
      <button
        type="button"
        className="flex min-h-7 w-full items-center gap-2 rounded-md px-1.5 py-1 text-start pointer-coarse:min-h-11 hover:bg-accent"
        title={t('props.showEnd', { label: end.name })}
        onClick={() => {
          showOwn(end.id);
          revealSoon([end.id], { flash: true });
        }}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium">{end.name}</span>
          {end.kind && <span className="block truncate text-[11px] text-muted-foreground">{end.kind}</span>}
        </span>
        {(pins ?? end.pin) && (
          <span className="max-w-[45%] shrink-0 truncate text-[11px] text-muted-foreground">{pins ?? end.pin}</span>
        )}
      </button>
    </li>
  );
}
