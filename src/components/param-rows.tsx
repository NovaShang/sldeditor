/**
 * The electrical part of an inspector: params, states, and whether the label
 * is on the drawing. For one object or for many: a row shows the value they
 * share, "Mixed" where they differ, and writes to all of them.
 */

import { useState } from 'react';
import { libraryById } from '../element-library';
import { useT, type LocaleKey } from '../i18n';
import { paramName, useLibT } from '../i18n/library';
import { decimalText } from '../i18n/number';
import { continuationSheetRefs } from '../lib/element-labels';
import { isContinuation } from '../lib/kind-families';
import { unlistedParams } from '../lib/param-labels';
import { splitUnit } from '../lib/number-entry';
import { inWords, isPossible, likelyMeant, readRating, unitChoices, voltagesOf } from '../lib/param-entry';
import {
  type Element,
  type LibraryEntry,
  type LibraryParamField,
  type LibraryStateField,
  type ParamValue,
} from '../model';
import { useEditorStore } from '../store';
import { printParams, setParams, setStates, sharedFields, valueIn, type ParamTarget } from './param-edit';
import { MarkedNumberRow, MeantRow, NumberRow, PowerRow, SegRow, TextRow } from './property-fields';

/** `paramName` on the open drawing. */
function useParamLabel(): (kind: string, field: LibraryParamField) => string {
  const libT = useLibT();
  const standard = useEditorStore((s) => s.diagram.meta?.symbolStandard);
  return (kind, field) => paramName(libT, kind, field, standard);
}

/** "3P+N", "3+N": poles, one of them the neutral, unprotected. */
function polesAndN(text: string): string | null {
  const m = /^([1-3])\s*P?\s*\+\s*N$/i.exec(text.trim());
  return m ? `${m[1]}P+N` : null;
}

/** What the checks assume when a number is left empty. */
const IMPLIED_DEFAULTS: Record<string, number> = { cosphi: 0.9 };

/** The params the targets have in common, with a value or not. */
export function ParamRows({
  targets,
  label,
  unprinted = true,
}: {
  targets: readonly ParamTarget[];
  /** Of the only field there is, instead of its name. */
  label?: string;
  /** False where `UnprintedNote` stands elsewhere. */
  unprinted?: boolean;
}) {
  const standard = useEditorStore((s) => s.diagram.meta?.symbolStandard) ?? 'iec';
  const fields = sharedFields(targets).filter(
    (f) => !f.standard || f.standard === standard || targets.some((t) => valueIn(f, t) !== undefined),
  );
  return (
    <>
      {fields.map((f) => (
        <ParamRow key={f.name} targets={targets} field={f} name={label} />
      ))}
      {unprinted && <UnprintedNote targets={targets} />}
    </>
  );
}

function ParamRow({ targets, field, name }: { targets: readonly ParamTarget[]; field: LibraryParamField; name?: string }) {
  const t = useT();
  const paramLabel = useParamLabel();
  const label = name ?? paramLabel(targets[0].kind, field);
  // "→ 2/3": what an off-page connector prints while this is empty.
  const [first] = targets;
  const goesTo = useEditorStore((s) =>
    field.name === 'target' && targets.length === 1 && isContinuation(first.kind)
      ? continuationSheetRefs(s.internal.elements.values(), s.internal.layout, s.diagram.sheets).get(first.id)
      : undefined,
  );
  const values = targets.map((x) => valueIn(field, x));
  const mixed = values.some((v) => v !== values[0]);
  const own = mixed ? undefined : values[0];
  /** Asked about what was typed here just now, not each time it is looked at. */
  const [asked, setAsked] = useState<{ was?: number } | null>(null);
  /** `text`: what was typed, when it was a number. */
  const ask = (text?: string) =>
    setAsked(text !== undefined && splitUnit(text)[1] === '' && typeof own === 'number' ? { was: own } : {});
  /** Taking the other value starts the field over, in the unit it reads best in. */
  const [taken, setTaken] = useState(0);
  const commit = (next: ParamValue | undefined, text?: string) => {
    ask(text);
    setParams(targets, [field], { [field.name]: next });
  };

  if (field.type === 'boolean') {
    return (
      <SegRow
        label={label}
        mixed={mixed}
        value={own === undefined ? '' : own ? 'yes' : 'no'}
        options={[
          { value: 'yes', label: t('common.yes') },
          { value: 'no', label: t('common.no') },
        ]}
        onChange={(v) => commit(v === 'yes')}
      />
    );
  }
  if (field.type === 'number') {
    // A symbol of the user's own may measure anything, a frost too.
    const known = targets.every((x) => x.kind in libraryById);
    const meant =
      known && asked && typeof own === 'number'
        ? likelyMeant(field, targets[0].kind, own, {
            ...asked,
            volts: voltagesOf(useEditorStore.getState().diagram, new Set(targets.map((x) => x.id))),
          })
        : null;
    const question = meant !== null && (
      <MeantRow
        text={t('props.didYouMean', { v: inWords(field, meant) })}
        onAccept={() => {
          commit(meant);
          setTaken(taken + 1);
        }}
      />
    );
    // A library default that is not in the device is not on the drawing
    // either: say so with a placeholder, never as a value that looks set.
    const implied =
      IMPLIED_DEFAULTS[field.name] ?? (typeof field.default === 'number' ? field.default : undefined);
    const common = {
      label,
      value: typeof own === 'number' ? own : undefined,
      // Written as text by whoever made the file ("6 %"): shown as it is.
      raw: typeof own === 'string' ? own : undefined,
      mixed,
      possible: known ? (n: number) => isPossible(field, n) : undefined,
    };
    const choices = unitChoices(field);
    if (field.unit && choices) {
      return (
        <>
          <PowerRow
            key={taken}
            {...common}
            field={field}
            choices={choices}
            unitLabel={t('props.unit')}
            read={(text, unit, locale) => readRating(text, field, unit, locale)}
            onCommit={commit}
          />
          {question}
        </>
      );
    }
    const front = targets[0].fields.find((p) => p.prefixes === field.name && p.options);
    if (front?.options && sharedFields(targets).includes(front)) {
      return (
        <>
          <MarkedNumberRow
            {...common}
            unit={field.unit}
            marks={front.options}
            read={(text, locale) => readRating(text, field, field.unit, locale)}
            onCommit={(n, mark) => {
              ask();
              setParams(targets, [field, front], { [field.name]: n, ...(mark ? { [front.name]: mark } : {}) });
            }}
          />
          {question}
        </>
      );
    }
    return (
      <>
        <NumberRow
          {...common}
          unit={field.unit}
          placeholder={implied !== undefined ? t('props.defaultHint', { v: decimalText(String(implied)) }) : undefined}
          read={(text, locale) => readRating(text, field, field.unit, locale)}
          literal={field.name === 'poles' && known ? polesAndN : undefined}
          onCommit={(n, text) => commit(n ?? text, text)}
        />
        {question}
      </>
    );
  }
  if (field.options) {
    // The chosen one again takes it off, so no "none" button is needed; a
    // value from elsewhere that is not on the list still shows.
    const value = own === undefined ? '' : String(own);
    const options = value && !field.options.includes(value) ? [value, ...field.options] : field.options;
    return (
      <SegRow
        label={label}
        mixed={mixed}
        value={value}
        options={options.map((o) => ({ value: o, label: o }))}
        onChange={(v) => commit(v === value ? undefined : v)}
      />
    );
  }
  return (
    <TextRow
      label={label}
      value={own === undefined ? '' : String(own)}
      placeholder={mixed ? t('props.mixed') : goesTo ? goesTo : field.conductor && (field.conductor === 'ansi' ? 'AWG / kcmil' : 'mm²')}
      unit={field.unit}
      onCommit={(v) => commit(v.trim() === '' ? undefined : v.trim())}
    />
  );
}

/** Values an older file holds that its drawing never showed. */
export function UnprintedNote({ targets }: { targets: readonly ParamTarget[] }) {
  const t = useT();
  const paramLabel = useParamLabel();
  const fields = sharedFields(targets);
  const shared = new Set(fields.map((f) => f.name));
  const hidden = new Map<string, string[]>();
  for (const x of targets) {
    const names = unlistedParams(x.fields, x.host).map((f) => f.name).filter((n) => shared.has(n));
    if (names.length) hidden.set(x.id, names);
  }
  if (hidden.size === 0) return null;
  const all = new Set([...hidden.values()].flat());
  const list = fields.filter((f) => all.has(f.name)).map((f) => paramLabel(targets[0].kind, f));
  return (
    <div className="flex items-center gap-2 text-[11px] leading-tight text-muted-foreground">
      <span className="min-w-0 flex-1">{t('props.notOnDrawing', { list: list.join(', ') })}</span>
      <button
        type="button"
        onClick={() => printParams(hidden)}
        className="shrink-0 rounded-md border border-border/60 px-2 py-1 text-foreground hover:bg-accent"
      >
        {t('props.putOnDrawing')}
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

interface StateChoice {
  value: string;
  key: LocaleKey;
}
const SWITCH: StateChoice[] = [
  { value: 'closed', key: 'props.state.closed' },
  { value: 'open', key: 'props.state.open' },
];
/** States by what they say about the device. A contact that stores `closed`
 *  and a breaker that stores `open` are both a switch that is open or not. */
const STATES: Record<string, { group: string; choices: StateChoice[]; stored: (v: string) => ParamValue }> = {
  open: { group: 'switch', choices: SWITCH, stored: (v) => v === 'open' },
  closed: { group: 'switch', choices: SWITCH, stored: (v) => v === 'closed' },
  blown: {
    group: 'blown',
    choices: [
      { value: 'intact', key: 'props.state.intact' },
      { value: 'blown', key: 'props.state.blown' },
    ],
    stored: (v) => v === 'blown',
  },
  tripped: {
    group: 'tripped',
    choices: [
      { value: 'normal', key: 'props.state.normal' },
      { value: 'tripped', key: 'props.state.tripped' },
    ],
    stored: (v) => v === 'tripped',
  },
  position: {
    group: 'position',
    choices: [
      { value: 'normal', key: 'props.state.normalSupply' },
      { value: 'emergency', key: 'props.state.emergency' },
      { value: 'off', key: 'props.state.off' },
    ],
    stored: (v) => v,
  },
};

/** The states all of `elements` have. */
export function StateRows({
  elements,
  library,
}: {
  elements: readonly Element[];
  library: ReadonlyMap<string, LibraryEntry>;
}) {
  const t = useT();
  const libT = useLibT();
  const statesOf = (e: Element) => library.get(e.kind)?.state ?? [];
  const groupOf = (f: LibraryStateField) => STATES[f.name]?.group ?? f.name;
  const fieldIn = (e: Element, group: string) => statesOf(e).find((f) => groupOf(f) === group);
  if (elements.length === 0) return null;
  const ids = elements.map((e) => e.id);
  const rows = statesOf(elements[0]).filter((f) => elements.every((e) => fieldIn(e, groupOf(f))?.type === f.type));

  return rows.map((field) => {
    const group = groupOf(field);
    const read = (e: Element): ParamValue | undefined => {
      const f = fieldIn(e, group)!;
      return e.state?.[f.name] ?? f.default;
    };
    const write = (value: (f: LibraryStateField) => ParamValue) =>
      setStates(ids, (e) => {
        const f = fieldIn(e, group);
        return f && { name: f.name, value: value(f), def: f.default };
      });
    const known = STATES[field.name];
    if (known) {
      const shown = elements.map((e) => {
        const { choices, stored } = STATES[fieldIn(e, group)!.name];
        return choices.find((c) => stored(c.value) === (read(e) ?? false))?.value ?? '';
      });
      const mixed = shown.some((v) => v !== shown[0]);
      return (
        <SegRow
          key={group}
          label={t(group === 'position' ? 'props.position' : 'props.state')}
          mixed={mixed}
          value={mixed ? '' : shown[0]}
          options={known.choices.map((c) => ({ value: c.value, label: t(c.key) }))}
          onChange={(v) => write((f) => STATES[f.name].stored(v))}
        />
      );
    }
    // A state only a custom symbol declares.
    const label = libT(`${elements[0].kind}.state.${field.name}`, field.label ?? field.name);
    const values = elements.map(read);
    const mixed = values.some((v) => v !== values[0]);
    const cur = mixed ? undefined : values[0];
    if (field.type === 'boolean') {
      return (
        <SegRow
          key={group}
          label={label}
          mixed={mixed}
          value={mixed ? '' : cur ? 'yes' : 'no'}
          options={[
            { value: 'yes', label: t('common.yes') },
            { value: 'no', label: t('common.no') },
          ]}
          onChange={(v) => write(() => v === 'yes')}
        />
      );
    }
    if (field.type === 'number') {
      return (
        <NumberRow
          key={group}
          label={label}
          mixed={mixed}
          value={typeof cur === 'number' ? cur : undefined}
          onCommit={(n) => write((f) => n ?? f.default ?? 0)}
        />
      );
    }
    return (
      <TextRow
        key={group}
        label={label}
        placeholder={mixed ? t('props.mixed') : undefined}
        value={cur === undefined ? '' : String(cur)}
        onCommit={(v) => write((f) => (v.trim() === '' ? f.default ?? '' : v.trim()))}
      />
    );
  });
}
