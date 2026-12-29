/**
 * What to connect: picked from a list, or typed in one line ("EV charger 11 kW
 * 25 m") that is read on the user's machine. Beside it the drawing shows what
 * would come of it, sized; picking it is the one step that changes anything.
 */

import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keptForEdit } from '../../compiler';
import { transformPoint } from '../../compiler/transforms';
import { comeCloser, freeHeight, revealBox } from '../../canvas/reveal';
import { getViewportApi } from '../../canvas/viewport-bus';
import { withLabels } from '../../canvas/lit';
import { libraryById } from '../../element-library';
import { usePhoneShell } from '../../hooks/use-phone';
import { useT, useLocale, type LocaleKey } from '../../i18n';
import { useLibT } from '../../i18n/library';
import { useNumberText } from '../../i18n/number';
import { rowOfText, type CircuitRow } from '../../lib/add-circuits';
import { sizingOf } from '../../lib/auto-size';
import { branchesOf } from '../../lib/circuit-branches';
import { shownName } from '../../lib/circuit-list';
import { connect, offerAt, presetsFor, roomFor, spotsOf, withoutLoad, type LoadPreset, type Offer, type Pick } from '../../lib/feeder-plan';
import { normalizeSearch } from '../../lib/library-search';
import { sentences } from '../../lib/utils';
import { readLoadText } from '../../lib/load-text';
import { useEditorStore } from '../../store';
import { useCircuitDraft } from '../../store/circuit-draft';
import { useFixPreview } from '../../store/fix-preview';
import { Beside } from '../BesideElement';
import { connectNow, stopAdding } from '../shell/add-circuit';
import { Sm } from '../shell/icons';
import { RoomWays } from './RoomWays';
import { gapText, roomLabel } from './room-said';
import { SymbolThumb } from '../SymbolThumb';
import { busTarget, setParams } from '../param-edit';

const OWNER = 'feeder';

interface Item {
  key: string;
  kind: string;
  label: string;
  /** At the end of the row: the power, or what it is copied from. */
  side?: string;
  pick: Pick;
}

export function FeederPicker() {
  const { spot, pulling } = useCircuitDraft();
  if (!spot) return <NoBus />;
  return <Picker spot={spot} pulling={pulling} />;
}

/** Nothing to hang a circuit on. */
function NoBus() {
  const t = useT();
  return (
    <div className="ole-beside docked top">
      <div className="ole-glass ole-f ole-add" role="status">
        <div className="ft">
          <p>{t('circ.noBus')}</p>
          <span className="vs">
            <button type="button" className="ole-b" onClick={() => useEditorStore.getState().setActiveTool('busbar')}>
              {t('tool.bus')}
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

/** The rows of the list, for what is typed so far. */
function useItems(offer: Offer, text: string): { items: Item[]; odd: string[]; row: CircuitRow | null } {
  const t = useT();
  const libT = useLibT();
  const locale = useLocale((s) => s.locale);
  const n = useNumberText();
  const ansi = useEditorStore((s) => s.diagram.meta?.symbolStandard === 'ansi');
  return useMemo(() => {
    const kwText = (kw: number) => `${n(Number(kw.toPrecision(4)))}\u00a0kW`;
    const nameOf = (kind: string) => libT(`${kind}.name`, libraryById[kind]?.name ?? kind);
    const find = normalizeSearch(text).trim();
    const has = (label: string) => !find || normalizeSearch(label).includes(find);
    if (offer.mode !== 'load') {
      const items = offer.picks.map((pick, i): Item => {
        const like = offer.like[i];
        if (pick.type === 'dc') {
          return { key: pick.source, kind: pick.source, label: t(`feed.dc.${pick.source}` as LocaleKey), pick };
        }
        const end = pick.type === 'panel' ? pick.end : null;
        return end === null
          ? { key: '-', kind: 'breaker', label: t('feed.emptyPanel'), side: t('feed.onlySwitch'), pick }
          : { key: end, kind: end, label: nameOf(end), ...(like ? { side: t('feed.like', { name: like }) } : {}), pick };
      });
      return { items: items.filter((x) => has(x.label)), odd: [], row: null };
    }
    const label = (p: LoadPreset) => t(`feed.load.${p.id}` as LocaleKey);
    const presets = presetsFor(ansi);
    const item = (p: LoadPreset, more: CircuitRow = {}): Item => ({
      key: p.id,
      kind: p.kind,
      label: more.name ?? label(p),
      ...(p.kw ? { side: kwText(p.kw) } : {}),
      pick: { type: 'load', row: { ...more, kind: p.kind, name: more.name ?? label(p), ...(p.kw ? { kw: p.kw } : {}) } },
    });
    if (!text.trim()) return { items: presets.map((p) => item(p)), odd: [], row: null };

    const read = readLoadText(text, locale);
    const said = normalizeSearch(read.name).trim();
    const same = said
      ? presets.filter((p) => {
          const l = normalizeSearch(label(p));
          return l.includes(said) || said.includes(l);
        })
      : [];
    const meant = same.length ? same : read.kind ? presets.filter((p) => p.kind === read.kind) : [];
    const row = rowOfText(read);
    const kind = read.kind ?? same[0]?.kind ?? 'load';
    const typed: Item = {
      key: 'typed',
      kind,
      label: read.name || (same[0] ? label(same[0]) : nameOf(kind)),
      side: read.hp !== undefined ? `${n(read.hp)}\u00a0hp` : read.kw !== undefined ? kwText(read.kw) : kind === 'panelboard' ? undefined : t('feed.noPowerShort'),
      pick: { type: 'load', row: { ...row, kind, name: read.name || (same[0] ? label(same[0]) : nameOf(kind)) } },
    };
    // Without a power the usual ones are on offer, each with its own beside it.
    // Not while there is a number that may be the power, or part of the name.
    const digits = /\p{N}/u.test(read.name + read.notUnderstood.join(''));
    const { kw: _kw, hp: _hp, name: _name, kind: _kind, ...rest } = row;
    const usual = read.kw === undefined && !digits ? meant.filter((p) => p.kw).map((p) => item(p, normalizeSearch(label(p)).includes(said) ? rest : { ...rest, name: read.name })) : [];
    return { items: [...usual, typed], odd: read.notUnderstood, row };
  }, [offer, text, ansi, locale, t, n, libT]);
}

function Picker({ spot, pulling }: { spot: string; pulling: boolean }) {
  const t = useT();
  const phone = usePhoneShell();
  const { text, at } = useCircuitDraft();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const offer = useMemo(() => offerAt(diagram, internal, spot), [diagram, internal, spot]);
  const { items, odd, row } = useItems(offer, text);
  const index = Math.min(at, items.length - 1);
  const item = items[index];
  const pickKey = JSON.stringify(item?.pick ?? null);
  const plan = useMemo(() => {
    const pick = JSON.parse(pickKey) as Pick | null;
    // From what an edit starts from: the preview is then the edit itself.
    return pick && connect(keptForEdit(diagram, internal), internal, spot, pick);
  }, [diagram, internal, spot, pickKey]);
  const made = plan && !('error' in plan) ? plan : null;

  // The drawing as it would be: drawn by the same layers, in no way changed.
  const preview = useFixPreview((s) => (s.preview?.owner === OWNER ? s.preview : null));
  useEffect(() => {
    const show = useFixPreview.getState();
    if (!made) return show.clear(OWNER);
    const load = made.circuit && diagram.elements.length < made.diagram.elements.length ? made.circuit.loadId : undefined;
    let shown = made;
    if (pulling && load) {
      const wire = made.diagram.wires?.find((w) => w.ends.some((e) => e.startsWith(`${load}.`)));
      const pin = wire?.ends.find((e) => e.startsWith(`${load}.`))?.slice(load.length + 1);
      const place = made.diagram.layout?.[load];
      const lib = internal.library.get(made.diagram.elements.find((e) => e.id === load)!.kind);
      const p = lib?.terminals.find((x) => x.id === pin);
      if (place && p) shown = withoutLoad(made, load, transformPoint([p.x, p.y], { at: [...place.at] as [number, number], rot: place.rot ?? 0, mirror: !!place.mirror }));
    }
    const had = new Set(diagram.wires?.map((w) => w.id));
    const targets = [...shown.ids, ...(shown.diagram.wires ?? []).flatMap((w) => (had.has(w.id) ? [] : w.id))];
    show.show(OWNER, { targets, apply: () => shown.diagram }, pulling ? 'pull' : 'ghost');
  }, [made, pulling, diagram, internal]);
  useEffect(() => () => useFixPreview.getState().clear(OWNER), []);

  const box = useMemo(() => {
    const { diagram: d, internal: m } = preview?.store.getState() ?? { diagram, internal };
    const of = withLabels(m, d);
    const boxes = (preview?.targets ?? []).flatMap((id) => of(id) ?? []);
    // Nothing to show: beside the place it was asked for.
    const at = spotsOf(diagram, internal).find((s) => s.id === spot)?.at;
    if (!boxes.length) return at ? { minX: at[0], minY: at[1], maxX: at[0] + 20, maxY: at[1] + 20 } : null;
    return {
      minX: Math.min(...boxes.map((b) => b.minX)),
      minY: Math.min(...boxes.map((b) => b.minY)),
      // The size of the cable stands beside its wire.
      maxX: Math.max(...boxes.map((b) => b.maxX)) + 20,
      maxY: Math.max(...boxes.map((b) => b.maxY)),
    };
  }, [preview, diagram, internal, spot]);

  // The view goes along once, to where the circuit and the question both fit.
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    if (pulling || !box || (made && !preview) || seen === spot || !ref.current) return;
    setSeen(spot);
    const { scale } = getViewportApi()?.getViewport() ?? { scale: 1 };
    const wide = phone ? 0 : (ref.current.offsetWidth + 24) / scale;
    if (phone) {
      // The question stands over the drawing there: what it is about shows
      // below it, near enough to be read.
      comeCloser(box, freeHeight());
      revealBox(box, { except: null });
    } else revealBox({ ...box, maxX: box.maxX + wide }, { nearest: true, except: ref.current.closest('.ole-beside') });
  }, [pulling, box, seen, spot, phone, made, preview]);

  if (pulling) return null;
  // As it is shown, where it is the one that is shown.
  const go = (i: number) => items[i] && connectNow(spot, items[i].pick, i === index ? made : null);
  const body = (
    <div ref={ref} className="ole-glass ole-f ole-add" role="dialog" aria-label={t('feed.what')}>
      <div className="q">
        <input
          autoFocus={!phone}
          dir="auto"
          value={text}
          aria-label={t('feed.what')}
          aria-controls="ole-add-list"
          aria-activedescendant={item ? `ole-add-${index}` : undefined}
          role="combobox"
          aria-expanded
          placeholder={t(offer.mode === 'load' ? 'feed.example' : 'feed.what')}
          autoComplete="off"
          enterKeyHint="done"
          onChange={(e) => useCircuitDraft.setState({ text: e.target.value, at: 0 })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (!step && e.key !== 'Enter' && e.key !== 'Escape') return void e.stopPropagation();
            e.preventDefault();
            e.stopPropagation();
            if (step) useCircuitDraft.setState({ at: Math.max(0, Math.min(items.length - 1, index + step)) });
            else if (e.key === 'Escape') stopAdding();
            else if (made) go(index);
          }}
        />
        {phone && (
          <button type="button" className="x" aria-label={t('common.close')} onClick={stopAdding}>
            <Sm name="close" />
          </button>
        )}
      </div>
      {!phone && <OnBus spot={spot} />}
      {/* What it would become shows below it on a phone, where room is short. */}
      <div className="ls">
        <ul id="ole-add-list" role="listbox" aria-label={t('feed.what')}>
          {items.map((x, i) => (
            <li
              key={x.key}
              id={`ole-add-${i}`}
              role="option"
              aria-selected={i === index}
              onPointerMove={(e) => e.pointerType === 'mouse' && i !== index && useCircuitDraft.setState({ at: i })}
              onClick={() => {
                // Nothing happens without a place for it: the foot says why.
                if (i !== index) useCircuitDraft.setState({ at: i });
                go(i);
              }}
            >
              <Thumb kind={x.kind} />
              <span className="nm" dir="auto">
                {x.label}
              </span>
              {x.side && <bdi className="sd">{x.side}</bdi>}
            </li>
          ))}
        </ul>
        {phone && <OnBus spot={spot} />}
      </div>
      <Foot offer={offer} item={item} odd={odd} asked={row?.phases === 3 || !!row?.phase} copied={!!made?.copied} error={plan && 'error' in plan ? plan.error : null} before={made?.circuit?.before} pick={item?.pick} device={made?.circuit?.deviceId} phase={made?.circuit?.phase} preview={preview} spot={spot} />
    </div>
  );
  return phone ? <div className="ole-beside docked top">{body}</div> : <Beside box={box}>{body}</Beside>;
}

function Thumb({ kind }: { kind: string }) {
  const entry = useEditorStore((s) => s.internal.library.get(kind));
  return <span className="th">{entry && <SymbolThumb entry={entry} width={26} height={22} />}</span>;
}

/** Which busbar, where there are several to choose from. */
function OnBus({ spot }: { spot: string }) {
  const t = useT();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const buses = useMemo(() => [...branchesOf(diagram, internal).keys()], [diagram, internal]);
  if (buses.length < 2 || !buses.includes(spot)) return null;
  return (
    <label className="on">
      {t('feed.on')}
      <select className="ole-fi" value={spot} onChange={(e) => useCircuitDraft.setState({ spot: e.target.value })}>
        {buses.map((id) => (
          <option key={id} value={id}>
            {shownName(internal.buses.get(id)!.bus)}
          </option>
        ))}
      </select>
    </label>
  );
}

const VOLTS = { iec: [400, 230], ansi: [208, 240, 480] };

function Foot({ offer, item, odd, asked, copied, error, before, pick, device, phase, preview, spot }: {
  offer: Offer;
  item: Item | undefined;
  odd: string[];
  /** Three phases, or a certain one, were typed. */
  asked: boolean;
  copied: boolean;
  error: string | null;
  /** The device it would stand before, as the end is full. */
  before: string | undefined;
  pick: Pick | undefined;
  device: string | undefined;
  phase: string | undefined;
  preview: ReturnType<typeof useFixPreview.getState>['preview'];
  spot: string;
}) {
  const t = useT();
  const n = useNumberText();
  const standard = useEditorStore((s) => s.diagram.meta?.symbolStandard) ?? 'iec';
  const sheets = useEditorStore((s) => !!s.diagram.sheets?.length);
  const sized = useMemo(() => {
    const s = preview?.store.getState();
    return s && device ? sizingOf(s.diagram, s.internal, device) : null;
  }, [preview, device]);
  const upright = useEditorStore((s) => s.internal.buses.get(spot)?.geometry.axis === 'y');
  // Tried out on the whole drawing, so not while one types.
  const wanted = useDeferredValue(error === 'no-room' ? JSON.stringify(pick ?? null) : 'null');
  const rooms = useMemo(() => {
    const { diagram, internal } = useEditorStore.getState();
    const what = JSON.parse(wanted) as Pick | null;
    return what ? roomFor(keptForEdit(diagram, internal), internal, spot, what) : [];
  }, [wanted, spot]);
  const lines: ReactNode[] = [];
  // Something was typed that is not on this list.
  if (!item && offer.mode !== 'load') lines.push(<p key="not" className="warn">{t(offer.supply.dc ? 'feed.notOnDc' : 'feed.notOnHigh')}</p>);
  if (odd.length) lines.push(<p key="odd" className="warn">{t('feed.notRead', { list: odd.join(t('feed.sep')) })}</p>);
  if (asked && offer.supply.phases === 1) lines.push(<p key="one" className="warn">{t('feed.onePhaseBoard')}</p>);
  if (before) lines.push(<p key="gap">{gapText(t, [before], upright)}</p>);
  if (error === 'no-room' && rooms.length) {
    lines.push(<p key="no" className="warn">{t('room.full')}</p>);
    lines.push(<RoomWays key="ways" acts={rooms.map((r) => ({ label: roomLabel(t, [r]), take: () => pick && connectNow(spot, pick, r.done) }))} />);
  } else if (error) lines.push(<p key="no" className="warn">{t(error === 'no-room' ? (sheets ? 'feed.noRoom' : 'feed.noRoomBus') : 'circ.noBus')}</p>);
  else if (copied) lines.push(<p key="like">{t('feed.dcCopy')}</p>);
  else if (offer.mode === 'dc') lines.push(<p key="dc">{t('feed.dcNote')}</p>);
  else if (offer.mode === 'panel') lines.push(<p key="hv">{t(offer.supply.dc ? 'feed.dcNote' : 'feed.highNote')}</p>);
  else if (sized?.status === 'sized') {
    const { breaker, cable, amps, assumptions, drop } = sized;
    const poles = preview?.store.getState().diagram.elements.find((e) => e.id === device)?.params?.poles;
    const pole = Number(String(poles)[0]);
    const parts = [
      breaker.curve ? `${breaker.curve}${breaker.amps}` : `${breaker.amps}\u00a0A`,
      cable?.text.replace(/\s*mm²$/, ''),
      phase ?? t(pole >= 3 ? 'feed.three' : pole === 2 && standard === 'ansi' ? 'feed.twoLines' : 'feed.single'),
      `${n(amps, 1)}\u00a0A`,
      drop && t('feed.dropIs', { percent: n(drop.percent, 1) }),
    ];
    lines.push(<p key="is" className="is">
        {parts.filter(Boolean).map((x, i) => (
          <Fragment key={i}>
            {i > 0 && t('feed.sep')}
            <bdi>{x}</bdi>
          </Fragment>
        ))}
      </p>);
    lines.push(<p key="by">{sentences([t('feed.estimate', { standard: assumptions.standard }), !drop && t('feed.noLength')])}</p>);
  } else if (sized?.status === 'outOfRange') {
    lines.push(<p key="big" className="warn">{t('feed.tooBig', { amps: Math.ceil(sized.designAmps) })}</p>);
  } else if (item) {
    const missing = sized?.status === 'missing' ? sized.missing : [];
    if (item.kind === 'panelboard') lines.push(<p key="board">{t('feed.boardNote')}</p>);
    else if (missing.includes('power')) lines.push(<p key="kw">{t('feed.noPower')}</p>);
    if (!offer.supply.kv) {
      lines.push(
        <p key="v">
          {t('feed.noVoltage')}
          <span className="vs">
            {VOLTS[standard].map((v) => (
              <button
                key={v}
                type="button"
                className="ole-b"
                onClick={() => {
                  const { diagram, internal } = useEditorStore.getState();
                  const bus = diagram.buses?.find((b) => b.id === spot);
                  const target = bus && busTarget(bus, internal.library, false);
                  if (target) setParams([target], target.fields, { Un: v / 1000 });
                }}
              >
                {`${v}\u00a0V`}
              </button>
            ))}
          </span>
        </p>,
      );
    } else if (missing.includes('phases') && !missing.includes('power')) lines.push(<p key="ph">{t('feed.noPhases')}</p>);
  }
  return lines.length ? <div className="ft">{lines}</div> : null;
}
