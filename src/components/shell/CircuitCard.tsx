/** The card of a whole circuit: load, breaker and cable in one place, wherever
 *  on the drawing each of them is kept. */

import { useEffect, useMemo } from 'react';
import { useLocale, useT, type LocaleKey } from '../../i18n';
import { useLibT } from '../../i18n/library';
import { useNumberText } from '../../i18n/number';
import type { Circuit } from '../../lib/circuits';
import { circuitLength } from '../../lib/circuit-list';
import type { LibraryParamField, ParamValue } from '../../model';
import { openProblems, useHealth } from '../../health/use-health';
import { issueText } from '../../health/present';
import { useEditorStore } from '../../store';
import { usePhoneShell } from '../../hooks/use-phone';
import { lengthsFor, withLengths } from '../../lib/cable-runs';
import { ampsRounded } from '../../lib/amps-text';
import { withAuto } from '../../lib/auto-size';
import { autoParamsOf } from '../../lib/auto-params';
import { readRcd } from '../../lib/cell-text';
import { isDecidedWithout, isUsual, residualWay, withResidual, type Residual, type Touched } from '../../lib/residual';
import { sentences } from '../../lib/utils';
import { givenParam } from '../../lib/param-labels';
import { isPossible, readRating } from '../../lib/param-entry';
import { ratingsFor } from '../../lib/sizing';
import { useBoardWatch } from '../../store/circuit-draft';
import { elementTarget, setParams, valueIn, wireTarget, type ParamTarget } from '../param-edit';
import { residualOptions } from '../table/options';
import { DemandNote } from '../feeder/DemandNote';
import { Choice, Short } from './ShortFields';
import { cableFor, circuitFacts, sameSize } from './circuit-facts';

export const amps = (value: number, text: (n: number, digits?: number) => string = (n, d) => n.toFixed(d)): string => `${text(value, 1)}\u00a0A`;

export function CircuitCard({ circuit: c, row = false }: { circuit: Circuit; row?: boolean }) {
  const t = useT();
  const libT = useLibT();
  const n = useNumberText();
  const locale = useLocale((s) => s.locale);
  const phone = usePhoneShell();
  const diagram = useEditorStore((s) => s.diagram);
  const internal = useEditorStore((s) => s.internal);
  const readOnly = useEditorStore((s) => s.readOnly);
  const fresh = useBoardWatch((s) => s.fresh !== null && c.ids.includes(s.fresh));
  useEffect(() => {
    if (fresh) useBoardWatch.setState({ fresh: null });
  }, [fresh]);
  const facts = useMemo(() => circuitFacts(diagram, internal, c), [diagram, internal, c]);
  const problems = openProblems(useHealth()).filter((i) => c.issueIds.includes(i.id));
  const element = (id: string | undefined) => {
    const el = id === undefined ? undefined : internal.elements.get(id)?.element;
    return el && elementTarget(el, internal.library);
  };
  const load = c.loadIds.length === 1 ? element(c.loadIds[0]) : undefined;
  const device = element(c.device?.id);
  const cable = facts.wire && wireTarget(facts.wire, diagram.meta?.symbolStandard);
  const { sized, auto } = facts;

  const own = (target: ParamTarget | undefined, name: string) => target?.fields.find((x) => x.name === name);
  const field = (target: ParamTarget | undefined, name: string, label: string, { focus = false, empty = '' } = {}) => {
    const given: LibraryParamField | undefined = own(target, name);
    if (!target || !given) return null;
    // Circuits are kilowatts, also where the document stores megawatts.
    const f = given.unit === 'MW' ? { ...given, unit: 'kW', default: undefined } : given;
    // Of the whole circuit, however many wires its cable is drawn in.
    const whole = name === 'length' && target === cable;
    const value = whole ? circuitLength(c, String) : valueIn(f, target);
    const part = whole && !!c.lengthOpen;
    return (
      <Short
        key={`${target.id}.${name}`}
        label={[label, f.unit].filter(Boolean).join(' ')}
        value={value === undefined ? '' : String(value)}
        placeholder={f.default === undefined ? empty : String(f.default)}
        options={f.options?.map(String)}
        numeric={f.type === 'number'}
        focus={focus}
        ltr={part}
        onCommit={(v) => {
          const text = v.trim();
          const setLength = (metres: number | undefined) => {
            const lengths = lengthsFor(diagram, internal, c, target.id, metres);
            if (lengths) useEditorStore.getState().dispatch((d) => withLengths(d, lengths));
            return lengths ? undefined : false;
          };
          if (whole && !text) return setLength(undefined);
          if (f.type !== 'number' || !text) return setParams([target], [f], { [name]: text || undefined });
          const read = readRating(text, f, f.unit, locale);
          if (!read || !('value' in read) || !isPossible(f, read.value)) return false;
          if (whole) return setLength(read.value);
          setParams([target], [f], { [name]: read.value });
        }}
      />
    );
  };
  const put = (target: ParamTarget, values: Record<string, ParamValue | undefined>) => setParams([target], target.fields, values);
  const restore = (id: string, names: string[]) => useEditorStore.getState().dispatch((d) => withAuto(d, internal, id, names));
  const autoText = (value: string | undefined) => (value === undefined ? t('feed.auto') : t('feed.autoIs', { value }));

  const phase = () => {
    if (!device || !facts.choices) return field(device, 'poles', t('circ.poles'));
    const options = facts.choices.map((x) => ({ value: x.key, label: x.phase ?? t(`feed.${x.key}` as LocaleKey) }));
    return (
      <Choice
        label={t('circ.phase')}
        value={facts.choice ?? ''}
        options={options}
        disabled={readOnly}
        onPick={(key) => {
          const x = facts.choices!.find((o) => o.key === key);
          if (x) put(device, { poles: x.poles, phase: x.phase });
        }}
      />
    );
  };
  const breaker = () => {
    const f = own(device, 'In');
    if (!device || !f) return null;
    const value = givenParam(device.host.params, 'In');
    const isAuto = autoParamsOf(facts.device).includes('In');
    return (
      <Choice
        label={`${t('circ.breaker')} A`}
        value={isAuto ? null : String(value ?? '')}
        auto={autoText(isAuto ? (value === undefined ? undefined : String(value)) : auto.breaker)}
        options={ratingsFor(diagram.meta?.symbolStandard).map((n) => ({ value: String(n), label: String(n) }))}
        other={String(value ?? '')}
        disabled={readOnly}
        onAuto={() => restore(device.id, own(device, 'tripCurve') && diagram.meta?.symbolStandard !== 'ansi' ? ['In', 'tripCurve'] : ['In'])}
        onPick={(v) => {
          const read = readRating(v, f, f.unit, locale);
          if (read && 'value' in read && read.value > 0) put(device, { In: read.value });
        }}
      />
    );
  };
  const section = () => {
    if (!cable || !own(cable, 'size')) return null;
    const value = String(givenParam(cable.host.params, 'size') ?? '');
    const isAuto = autoParamsOf(facts.wire).includes('size');
    const of = (x: string) => facts.sections.find((s) => sameSize(s.text, x));
    return (
      <Choice
        label={[t('circ.cable'), diagram.meta?.symbolStandard === 'ansi' ? 'AWG' : 'mm²'].filter(Boolean).join(' ')}
        value={isAuto ? null : (of(value)?.section ?? value)}
        auto={autoText(isAuto ? (value ? (of(value)?.label ?? value) : undefined) : auto.size && (of(auto.size)?.label ?? auto.size))}
        options={facts.sections.map((s) => ({ value: s.section, label: s.label }))}
        other={value}
        disabled={readOnly}
        onAuto={() => restore(cable.id, ['size'])}
        onPick={(v) => !/^\s*[-\u2212]/.test(v) && put(cable, { size: facts.sections.find((s) => s.section === v)?.text ?? cableFor(facts, v) })}
      />
    );
  };

  const demand = field(load, 'demand', libT('param.demand', ''), { empty: '1' });
  const rcd = () => {
    if (!facts.rcd && !device) return null;
    const way = residualWay(internal, c);
    const has = facts.rcd && [givenParam(facts.rcd.params, 'IDn') !== undefined && `${givenParam(facts.rcd.params, 'IDn')} mA`, givenParam(facts.rcd.params, 'rcdType')].filter(Boolean).join(' ');
    // A fuse, or a symbol with all its poles: nothing here can be made of it.
    if (!way) return <Computed label={t('circ.rcd')} value={t('circ.rcdNone')} />;
    const NONE = 'none';
    const usual = facts.usual;
    const write = (want: Residual | null, asUsual = false) => useEditorStore.getState().dispatch((d) => withResidual(d, internal, c, want, asUsual));
    // Of a socket or a charger it is told apart whether anybody decided it.
    const open = !facts.rcd && facts.touched && !isDecidedWithout(diagram, c);
    const isAuto = isUsual(facts.rcd);
    return (
      <>
        <Choice
          label={t('circ.rcd')}
          value={isAuto ? null : facts.rcd ? has || OPEN : open ? OPEN : NONE}
          auto={isAuto ? t('feed.autoIs', { value: `\u2068${has}\u2069` }) : usual && t('feed.autoIs', { value: `\u2068${usual.mA} mA ${usual.type}\u2069` })}
          options={[
            ...((facts.rcd ? !has : open) ? [{ value: OPEN, label: t('rcd.open') }] : []),
            ...(way.canGo ? [{ value: NONE, label: t('circ.rcdNone') }] : []),
            ...residualOptions(diagram.meta?.symbolStandard).map((x) => ({ value: x, label: `\u2068${x}\u2069` })),
          ]}
          other={has ?? ''}
          disabled={readOnly}
          onAuto={() => usual && write(usual, true)}
          onPick={(v) => {
            if (v === OPEN) return;
            const want = v === NONE ? null : readRcd(v, locale);
            if (v === NONE || (want && !want.rest)) write(want);
          }}
        />
        {!facts.ansi && facts.touched && <ResidualNote touched={facts.touched} auto={isAuto} type={String(givenParam(facts.rcd?.params, 'rcdType') ?? '')} above={facts.rcd ? undefined : facts.above} />}
      </>
    );
  };
  const rows = sized ? (
    <>
      {field(load, facts.power, t('circ.power'), { focus: fresh && !phone && !readOnly })}
      {phase()}
      {demand}
      {breaker()}
      {rcd()}
      {section()}
      {field(cable, 'cable', t('feed.cableType'))}
      {field(cable, 'length', t('circ.length'))}
    </>
  ) : (
    <>
      {field(load, facts.power, t('circ.power'), { focus: fresh && !phone && !readOnly })}
      {demand}
      {field(device, 'In', t('circ.breaker'))}
      {field(device, 'poles', t('circ.poles'))}
      {field(cable, 'cable', t('circ.cable'))}
      {field(cable, 'size', t('circ.size'))}
      {field(cable, 'length', t('circ.length'))}
    </>
  );
  const warn = problems.length > 0 && <p className="warn">{issueText(t, internal, problems[0])}</p>;
  const flow = sized?.status === 'sized' ? { amps: ampsRounded(sized.amps, sized.breaker.amps), computed: false } : c.current;
  const current = flow && (
    <Computed first label={t(flow.computed ? 'circ.currentMin' : 'circ.current')} value={amps(flow.amps, n)} />
  );
  const carries = sized?.status === 'sized' && sized.cable;
  // One press where the whole circuit is too much for one phase.
  const toThree = device && facts.toThree !== undefined && !readOnly && flow && (
    <button type="button" className="ole-ask" onClick={() => put(device, { poles: facts.toThree, phase: undefined })}>
      {t('circ.toThree', { amps: n(flow.amps, 1) })}
    </button>
  );
  const drop = sized?.status === 'sized' && sized.drop;
  const said = sized && <Said sized={sized} auto={autoParamsOf(facts.device).length + autoParamsOf(facts.wire).length > 0} />;
  const all = (
    <>
      {rows}
      {current}
      {carries && <Computed label={t('circ.ampacity')} value={amps(carries.ampacity, n)} />}
      {drop && <Computed label={t('feed.drop')} value={t(drop.atLeast ? 'feed.dropAtLeast' : 'feed.dropLimit', { percent: n(drop.percent, 1), limit: n(drop.limit) })} />}
      {toThree}
      {load && 'kind' in load.host && own(load, 'demand') && <DemandNote params={load.host.params} kind={String(load.host.kind)} />}
      {said}
    </>
  );
  if (row) {
    return (
      <>
        {warn}
        {all}
      </>
    );
  }
  return (
    <div className="ole-rows">
      {all}
      {warn}
    </div>
  );
}

const OPEN = 'open';

/** By what the usual one was chosen, and what else to look at. Never that
 *  something is wrong. */
function ResidualNote({ touched, auto, type, above }: { touched: Touched; auto: boolean; type: string; above?: string }) {
  const t = useT();
  const lines = [
    auto && t(touched === 'ev-charger' ? 'rcd.whyCharger' : 'rcd.whySocket'),
    touched === 'ev-charger' && (type === 'A' || type === 'F') && t('rcd.typeA', { type }),
    above && t('rcd.above', { name: `\u2068${above}\u2069` }),
  ].filter(Boolean) as string[];
  return lines.length ? <p className="how">{sentences(lines)}</p> : null;
}

/** Worked out, not to be changed. */
function Computed({ label, value, first }: { label: string; value: string; first?: boolean }) {
  return (
    <div className={first ? 'row c first' : 'row c'}>
      <span>{label}</span>
      <bdi>{value}</bdi>
    </div>
  );
}

/** By what the values were found, and what is missing or too small. */
function Said({ sized, auto }: { sized: NonNullable<ReturnType<typeof circuitFacts>['sized']>; auto: boolean }) {
  const t = useT();
  if (sized.status === 'missing') {
    return auto ? <p className="how">{sentences(sized.missing.map((m) => t(`feed.lacks.${m}`)))}</p> : null;
  }
  if (sized.status === 'outOfRange') return <p className="warn">{t('feed.tooBig', { amps: Math.ceil(sized.designAmps) })}</p>;
  if (sized.status !== 'sized') return null;
  const { assumptions: a, warnings, drop } = sized;
  const lines = [
    t('feed.estimate', { standard: a.standard }),
    auto && a.shortCircuitOnly ? t('why.short') : auto && a.marginFor ? t(`why.${a.marginFor}`) : '',
    drop ? '' : t(a.lengthOpen ? 'feed.lengthOpen' : 'feed.noLength'),
  ];
  return (
    <>
      <p className="how">{sentences(lines)}</p>
      {warnings.map((w) => (
        <p key={w} className="warn">
          {t(`warn.${w}`)}
        </p>
      ))}
    </>
  );
}
