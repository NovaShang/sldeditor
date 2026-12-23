/**
 * The selection toolbar's colours behind one button: it shows the colour the
 * selection has, and opens the palette on the side away from the drawing it
 * belongs to.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Palette } from 'lucide-react';
import { boxesOverCanvas } from './canvas-cover';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import { useT } from '../i18n';
import type { LocaleKey } from '../i18n/messages';
import { COLOR_ORDER, inkClass } from '../lib/colors';
import { cn } from '../lib/utils';
import type { DiagramColor } from '../model';
import { useEditorStore } from '../store';

/** Swatch labels, spelled out rather than built by template so the keys stay
 *  greppable and type-checked against the message table. */
const COLOR_LABEL: Record<DiagramColor, LocaleKey> = {
  default: 'ctx.colorDefault',
  red: 'ctx.colorRed',
  amber: 'ctx.colorAmber',
  green: 'ctx.colorGreen',
  blue: 'ctx.colorBlue',
  gray: 'ctx.colorGray',
  violet: 'ctx.colorViolet',
  pink: 'ctx.colorPink',
  brown: 'ctx.colorBrown',
  'green-yellow': 'ctx.colorGreenYellow',
};

/**
 * The dot must show what the canvas will actually do, and the canvas themes by
 * a `.dark` CLASS, not color-scheme, so it wears the same `ole-ink-*` class the
 * renderer uses and paints from `currentColor`. Hard-coding either hex here
 * would silently disagree in one of the two themes; `default` has no class and
 * inherits theme ink, which is exactly what an uncoloured object does.
 */
function Dot({ color }: { color: DiagramColor }) {
  return (
    <span
      aria-hidden
      className={cn(
        'size-3.5 rounded-full border border-border pointer-coarse:size-5',
        color === 'green-yellow' ? 'ole-pe-swatch' : `bg-current ${inkClass(color) ?? ''}`,
      )}
    />
  );
}

/** The one colour everything selected has, or null when they differ. */
function useSelectionColor(): DiagramColor | null {
  return useEditorStore((s) => {
    const ids = new Set<string>([...s.selection, ...s.selectedAnnotations]);
    if (s.selection.length === 0 && s.selectedWire) ids.add(s.selectedWire);
    const { elements, buses = [], wires = [], annotations = [] } = s.diagram;
    let found: DiagramColor | null = null;
    for (const list of [elements, buses, wires, annotations]) {
      for (const o of list as readonly { id: string; color?: DiagramColor }[]) {
        if (!ids.has(o.id)) continue;
        const c = o.color ?? 'default';
        if (found !== null && found !== c) return null;
        found = c;
      }
    }
    return found;
  });
}

const GAP_PX = 6;
const EDGE_PX = 8;

export function ColorMenu({ selectionKey }: { selectionKey: string }) {
  const t = useT();
  const setColor = useEditorStore((s) => s.setSelectionColor);
  const current = useSelectionColor();
  // Open for one selection: another one starts with it closed.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === selectionKey;
  const close = () => setOpenFor(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const btn = btnRef.current;
    const panel = panelRef.current;
    const bar = btn?.closest<HTMLElement>('[role="toolbar"]');
    if (!open || !btn || !panel || !bar) return;
    const b = bar.getBoundingClientRect();
    const k = btn.getBoundingClientRect();
    const [w, h] = [panel.offsetWidth, panel.offsetHeight];
    const places = {
      top: [k.left + k.width / 2 - w / 2, b.top - GAP_PX - h],
      bottom: [k.left + k.width / 2 - w / 2, b.bottom + GAP_PX],
      left: [b.left - GAP_PX - w, k.top + k.height / 2 - h / 2],
      right: [b.right + GAP_PX, k.top + k.height / 2 - h / 2],
    };
    const away = (bar.dataset.side ?? 'top') as keyof typeof places;
    const upright = away === 'left' || away === 'right';
    const order = upright ? [away, 'top', 'bottom'] : [away, 'top', 'bottom', 'left', 'right'];
    const slid = (name: string): number[] => {
      const [x, y] = places[name as keyof typeof places];
      // Along the bar it may slide; across it, it would cover the buttons.
      return name === 'top' || name === 'bottom'
        ? [Math.max(EDGE_PX, Math.min(x, window.innerWidth - EDGE_PX - w)), y]
        : [x, Math.max(EDGE_PX, Math.min(y, window.innerHeight - EDGE_PX - h))];
    };
    const canvas = document.querySelector('.ole-canvas-root');
    const cover = canvas ? boxesOverCanvas(canvas, bar) : [];
    /** Px of the palette lost under panels or off the screen. */
    const lost = ([x, y]: number[]) => {
      const seen = (l: number, t: number, r: number, b: number) =>
        Math.max(0, Math.min(x + w, r) - Math.max(x, l)) *
        Math.max(0, Math.min(y + h, b) - Math.max(y, t));
      const off =
        w * h -
        seen(EDGE_PX, EDGE_PX, window.innerWidth - EDGE_PX, window.innerHeight - EDGE_PX);
      return cover.reduce((sum, c) => sum + seen(c.left, c.top, c.right, c.bottom), off);
    };
    const [x, y] = order.map(slid).reduce((a, b) => (lost(b) < lost(a) ? b : a));
    // Inside the bar's border: absolute children start at the padding edge.
    panel.style.left = `${x - b.left - bar.clientLeft}px`;
    panel.style.top = `${y - b.top - bar.clientTop}px`;
    panel.style.visibility = '';
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const at = e.target as Node;
      if (!panelRef.current?.contains(at) && !btnRef.current?.contains(at)) setOpenFor(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // This Esc closes the palette; the next one is the selection's.
      e.preventDefault();
      e.stopImmediatePropagation();
      setOpenFor(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  return (
    <>
      <Tooltip content={<span className="font-medium">{t('ctx.color')}</span>} disabled={open}>
        <Button
          ref={btnRef}
          variant="ghost"
          size="icon"
          className={cn('size-7 pointer-coarse:size-11', open && 'bg-accent')}
          onClick={() => setOpenFor(open ? null : selectionKey)}
          aria-label={t('ctx.color')}
          aria-haspopup="true"
          aria-expanded={open}
        >
          {current ? <Dot color={current} /> : <Palette />}
        </Button>
      </Tooltip>
      {open && (
        <div
          ref={panelRef}
          role="group"
          aria-label={t('ctx.color')}
          style={{ visibility: 'hidden' }}
          className="absolute grid w-max grid-cols-5 gap-0.5 rounded-xl border border-border bg-card p-1 shadow-md"
        >
          {COLOR_ORDER.map((c) => (
            <Tooltip key={c} content={t(COLOR_LABEL[c])}>
              <button
                type="button"
                onClick={() => {
                  setColor(c);
                  close();
                }}
                aria-label={t(COLOR_LABEL[c])}
                aria-pressed={c === current}
                className={cn(
                  'ole-swatch flex size-7 items-center justify-center rounded-md transition-colors hover:bg-accent pointer-coarse:size-11',
                  c === current && 'bg-accent',
                )}
              >
                <Dot color={c} />
              </button>
            </Tooltip>
          ))}
        </div>
      )}
    </>
  );
}
