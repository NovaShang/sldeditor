/**
 * The main toolbar, at the bottom in the middle of what the host's side window
 * leaves free: select | the drawing tools | library and notes | tidy | undo.
 * Every cell is as wide as the next, icon over name, its key in the corner.
 * Tools of a kind share a cell; its caret opens the others and the cell keeps
 * the one used last.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { finishDrawingOnPhone } from '../canvas/touch';
import { usePhoneShell } from '../hooks/use-phone';
import { usePanels } from '../hooks/use-panels';
import { useCoarsePointer } from '../hooks/use-media-query';
import { shortcut, useT } from '../i18n';
import { useLibT } from '../i18n/library';
import { cn } from '../lib/utils';
import { isCircuitDiagram } from '../model';
import { useEditorStore, type ToolId } from '../store';
import { Ti, UpCaret } from './shell/icons';
import { ParamStrip } from './shell/ParamStrip';
import { MenuItem, ShellMenu } from './shell/ShellMenu';
import { TidyItems, useNumberWires } from './shell/tidy';
import { isNoteTool, NOTE_TOOLS, toolFor, type NoteTool, type ToolDef } from './shell/tools';
import { SymbolThumb } from './SymbolThumb';
import { Tooltip } from './ui/tooltip';

/** Widest name a 60 px cell takes, alone and with a caret behind it, px. */
const NAME_MAX = 57;
const NAME_MAX_CARET = 43;
/** The caret and its gap, half the cell less its edge, px. */
const CARET = 15;
const HALF = 29;
/** Kept free beside the bar, both sides together, px. */
const SIDES = 28;

type Group = 'select' | 'notes' | 'tidy';

export function FloatingToolbar() {
  const t = useT();
  const libT = useLibT();
  const phone = usePhoneShell();
  const coarse = useCoarsePointer();
  const active = useEditorStore((s) => s.activeTool);
  const setTool = useEditorStore((s) => s.setActiveTool);
  const held = useEditorStore((s) =>
    s.activeTool === 'place' && s.placeKind ? s.internal.library.get(s.placeKind) : undefined,
  );
  const circuit = useEditorStore((s) => isCircuitDiagram(s.diagram));
  const canUndo = useEditorStore((s) => s.past.length > 0);
  const canRedo = useEditorStore((s) => s.future.length > 0);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const table = usePanels((s) => s.mainView === 'table');
  const covered = usePanels((s) => s.cardCoversBar);
  const [open, setOpen] = useState<Group | null>(null);
  const [lastNote, setLastNote] = useState<NoteTool>('text');
  if (isNoteTool(active) && active !== lastNote) setLastNote(active);

  const dockRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const cornerRef = useRef<HTMLSpanElement>(null);
  const hidden = table || (phone && covered);
  useBarFit(dockRef, barRef, cornerRef, phone, hidden, [t, circuit, held]);

  if (hidden) return null;

  const pick = (id: ToolId) => {
    setOpen(null);
    // The library is a tool of its own: a second press puts it away.
    if (id === 'place') {
      const away = active === 'place';
      setTool(away ? (coarse && phone ? 'pan' : 'select') : 'place', away ? undefined : { placeKind: null });
      return;
    }
    if (phone && coarse && id === 'select') return finishDrawingOnPhone();
    setTool(id);
  };
  const cell = (def: ToolDef, more: Partial<CellProps> = {}) => (
    <Cell
      key={def.icon}
      icon={<Ti name={def.icon} />}
      name={t(def.short)}
      title={t(def.name)}
      use={t(def.use)}
      keys={def.key}
      on={active === def.tool}
      phone={phone}
      onClick={() => pick(def.tool)}
      {...more}
    />
  );
  const def = (id: ToolId) => toolFor(id, circuit);
  const group = (g: Group, items: ReactNode) => ({
    open: open === g,
    onCaret: () => setOpen(open === g ? null : g),
    menu: (anchor: React.RefObject<HTMLElement | null>) => (
      <ShellMenu anchor={anchor} onClose={() => setOpen(null)}>
        {items}
      </ShellMenu>
    ),
  });
  const items = (ids: readonly ToolId[]) =>
    ids.map((id) => {
      const d = def(id);
      return (
        <MenuItem key={id} icon={d.icon} keys={d.key} on={active === id} onClick={() => pick(id)}>
          {t(d.name)}
        </MenuItem>
      );
    });

  const resting = active === 'select' || active === 'pan';
  const sel = !phone && active === 'pan' ? def('pan') : def('select');
  const holdsNote = isNoteTool(active);
  const note = def(holdsNote ? active : lastNote);
  const drawing: ToolId[] = circuit ? ['wire', 'busbar'] : phone ? ['circuit', 'wire'] : ['circuit', 'wire', 'busbar'];

  return (
    <div ref={dockRef} className={cn('ole-dock', phone && 'phone')} data-ole-unified-bar={phone ? '' : undefined}>
      <span ref={cornerRef} aria-hidden className="ole-corner" />
      <ParamStrip phone={phone} />
      <div ref={barRef} role="toolbar" data-ole-bottom-chrome="bar" className={cn('ole-glass ole-f ole-tbar', phone && 'phone')}>
        {cell(sel, {
          on: resting,
          onClick: () => pick(phone ? 'select' : sel.tool),
          ...(phone ? {} : group('select', items(['select', 'pan']))),
        })}
        <hr />
        {drawing.map((id) => cell(def(id)))}
        <hr />
        {cell(def('place'), {
          on: active === 'place',
          ...(held && {
            icon: (
              <span className="held">
                <SymbolThumb entry={held} width={28} height={20} />
              </span>
            ),
            name: libT(`${held.id}.name`, held.name),
            title: libT(`${held.id}.name`, held.name),
            keys: undefined,
            held: true,
          }),
        })}
        {cell(note, {
          name: holdsNote ? t(note.short) : t('bar.notes'),
          title: holdsNote ? t(note.name) : t('bar.notes'),
          held: holdsNote,
          ...group('notes', items(NOTE_TOOLS)),
          // A finger has no caret to hit: the cell itself opens the group.
          ...(phone && { onClick: () => setOpen(open === 'notes' ? null : 'notes') }),
        })}
        <hr />
        {!phone && (circuit ? <NumberCell /> : cell(TIDY, tidyCell(t, group('tidy', <TidyItems done={() => setOpen(null)} />))))}
        {!phone && <hr />}
        <End icon="undo" name={t('tool.undo')} keys={shortcut('mod+Z')} use={t('tool.undoHint')} disabled={!canUndo} onClick={undo} />
        <End icon="redo" name={t('tool.redo')} keys={shortcut('mod+shift+Z')} use={t('tool.redoHint')} disabled={!canRedo} onClick={redo} />
      </div>
    </div>
  );
}

const TIDY: ToolDef = { tool: 'select', icon: 'tidy', short: 'bar.tidy', name: 'bar.tidy', use: 'layout.hint' };

const tidyCell = (_t: unknown, g: Pick<CellProps, 'open' | 'onCaret' | 'menu'>): Partial<CellProps> => ({
  ...g,
  on: false,
  onClick: g.onCaret!,
});

function NumberCell() {
  const t = useT();
  const { run, disabled } = useNumberWires();
  return (
    <Cell
      icon={<Ti name="number" />}
      name={t('bar.number')}
      title={t('circuit.numberWires')}
      use={t('circuit.numberWiresHint')}
      on={false}
      disabled={disabled}
      onClick={run}
    />
  );
}

interface CellProps {
  icon: ReactNode;
  name: string;
  /** In the tip, unabridged. */
  title: string;
  use: string;
  keys?: string;
  on: boolean;
  disabled?: boolean;
  phone?: boolean;
  /** The name is of what is in hand, however long: cut it, do not make room. */
  held?: boolean;
  onClick: () => void;
  open?: boolean;
  onCaret?: () => void;
  menu?: (anchor: React.RefObject<HTMLElement | null>) => ReactNode;
}

function Cell({ icon, name, title, use, keys, on, disabled, phone, held, onClick, open, onCaret, menu }: CellProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const caret = onCaret && !phone;
  return (
    <div ref={ref} className={cn('ole-tc', on && 'on', caret && 'cvd')}>
      <Tooltip
        disabled={open}
        content={
          <div>
            <div>
              {title}
              {keys && <kbd className="pointer-coarse:hidden">{keys}</kbd>}
            </div>
            <div className="text-muted-foreground">{use}</div>
          </div>
        }
      >
        <button
          type="button"
          aria-label={title}
          aria-pressed={on}
          disabled={disabled}
          {...(phone && menu ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': open } : {})}
          onClick={onClick}
        >
          {icon}
          <span className="nm" data-held={held ? '' : undefined}>
            <span>{name}</span>
          </span>
          {keys && !phone && <kbd aria-hidden>{keys}</kbd>}
        </button>
      </Tooltip>
      {caret && (
        <button
          type="button"
          className="ar"
          aria-label={t('bar.more', { name: title })}
          aria-haspopup="menu"
          aria-expanded={!!open}
          onClick={onCaret}
        >
          <UpCaret />
        </button>
      )}
      {open && menu?.(ref)}
    </div>
  );
}

function End({ icon, name, keys, use, disabled, onClick }: { icon: string; name: string; keys: string; use: string; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip
      disabled={disabled}
      content={
        <div>
          <div>
            {name}
            <kbd dir="ltr" className="pointer-coarse:hidden">{keys}</kbd>
          </div>
          <div className="text-muted-foreground">{use}</div>
        </div>
      }
    >
      <button type="button" className="ole-ic" aria-label={name} disabled={disabled} onClick={onClick}>
        <Ti name={icon} />
      </button>
    </Tooltip>
  );
}

/**
 * Icons only once the names do not fit, a name in its cell or the bar in its
 * room; and out of the way of what the host keeps in the bottom corner
 * (`--ole-start-corner`): the bar moves aside for it, or where it cannot, the
 * dock says so (`data-ole-corner-raised`) and the host lifts its own.
 */
function useBarFit(
  dockRef: React.RefObject<HTMLDivElement | null>,
  barRef: React.RefObject<HTMLDivElement | null>,
  cornerRef: React.RefObject<HTMLSpanElement | null>,
  phone: boolean,
  hidden: boolean,
  deps: unknown[],
): void {
  useLayoutEffect(() => {
    const dock = dockRef.current;
    const bar = barRef.current;
    if (!dock || !bar) return;
    const fit = () => {
      bar.classList.remove('ico');
      let long = false;
      for (const cell of bar.querySelectorAll<HTMLElement>('.ole-tc')) {
        const nm = cell.querySelector<HTMLElement>('.nm');
        if (!nm) continue;
        const caret = cell.classList.contains('cvd');
        const max = caret ? NAME_MAX_CARET : NAME_MAX;
        const full = nm.firstElementChild?.scrollWidth ?? 0;
        if (full > max && nm.dataset.held === undefined) long = true;
        const w = Math.min(full, max);
        // Behind a longer name there is no room for the caret: both move over.
        const shift = caret ? Math.max(0, w / 2 + CARET - HALF) : 0;
        cell.style.setProperty('--nm', `${w}px`);
        cell.style.setProperty('--nm-max', `${max}px`);
        cell.style.setProperty('--nm-shift', `${shift}px`);
      }
      const room = dock.clientWidth;
      if (!phone && (long || bar.offsetWidth > room - SIDES)) bar.classList.add('ico');
      const corner = cornerRef.current?.offsetWidth ?? 0;
      const w = bar.offsetWidth;
      const inTheWay = !phone && corner > 0 && (room - w) / 2 < corner;
      const aside = inTheWay && room - corner - 14 >= w;
      dock.style.setProperty('--aside', aside ? `${corner - 14}px` : '0px');
      dock.toggleAttribute('data-ole-corner-raised', inTheWay && !aside);
    };
    fit();
    // Fonts come late and change every width.
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver === 'undefined') return;
    const sizes = new ResizeObserver(fit);
    sizes.observe(dock);
    if (cornerRef.current) sizes.observe(cornerRef.current);
    return () => sizes.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone, hidden, ...deps]);
}
