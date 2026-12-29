/**
 * What each library kind IS, electrically, for the health check.
 *
 * The library knows symbols, not circuits: there is no input/output flag on a
 * terminal and no "this is a source" field on an entry. These tables supply
 * exactly as much circuit knowledge as the checks need and no more, keyed by
 * kind id so a custom kind (unknown here) is simply left out of every check
 * except "not wired at all".
 */

/** Where power comes from. Converters with an input side (UPS, power supply,
 *  inverter) are NOT origins — they pass power through. */
export const ORIGIN_KINDS: ReadonlySet<string> = new Set([
  'grid-source',
  'supply-3ph',
  'generator',
  'genset',
  'pv',
  'wind-turbine',
  'battery',
]);

/** Of those, what keeps a board going, unlike a PV array or a battery. */
export const MAIN_ORIGIN_KINDS: ReadonlySet<string> = new Set(['grid-source', 'supply-3ph', 'generator', 'genset']);

/**
 * Two-sided devices that sit IN a conductor. One side wired and the other
 * open is worth a look; both wired is the normal state. Pairs are the pins
 * that must both be connected for current to pass.
 */
export const SERIES_PINS: Readonly<Record<string, readonly [string, string]>> = {
  breaker: ['t1', 't2'],
  fuse: ['t1', 't2'],
  disconnector: ['t1', 't2'],
  'load-switch': ['t1', 't2'],
  'fuse-switch-disconnector': ['t1', 't2'],
  'dc-disconnector': ['t1', 't2'],
  'gfci-breaker': ['t1', 't2'],
  rcd: ['t1', 't2'],
  recloser: ['t1', 't2'],
  contactor: ['t1', 't2'],
  'thermal-overload': ['t1', 't2'],
  'energy-meter': ['t1', 't2'],
  'transformer-2w': ['t1', 't2'],
  'voltage-regulator': ['t1', 't2'],
  ups: ['t_in', 't_out'],
  vfd: ['t_in', 't_out'],
  'soft-starter': ['t_in', 't_out'],
  inverter: ['t_dc', 't_ac'],
  'converter-bidir': ['t_ac', 't_dc'],
  'dc-dc-converter': ['t_in', 't_out'],
  rectifier: ['t_ac', 't_dc'],
  busduct: ['t_left', 't_right'],
};

/**
 * Devices that change voltage. They carry power (so they do not break the
 * "is it supplied?" walk) but they bound a voltage zone: two buses on either
 * side of one may legitimately differ.
 */
export const VOLTAGE_BOUNDARY_KINDS: ReadonlySet<string> = new Set([
  'transformer-2w',
  'transformer-3w',
  'autotransformer',
  'voltage-regulator',
  'grounding-transformer',
  'ups',
  'power-supply',
  'inverter',
  'converter-bidir',
  'dc-dc-converter',
  'rectifier',
  'mppt',
  'vfd',
  'pt',
  'ct',
]);

/**
 * Categories left out of the supply walk. Control circuits are routinely
 * drawn without their supply on the same sheet, earthing is not a supply
 * path, and relays/instruments are often placed next to the gear they watch
 * without a wire — flagging any of these as "unsupplied" would be noise.
 */
export const OFF_SUPPLY_CATEGORIES: ReadonlySet<string> = new Set([
  'control',
  'grounding',
  'measurement',
]);

export const OFF_SUPPLY_KINDS: ReadonlySet<string> = new Set([
  'earth',
  'earthing-switch',
  'arrester',
  'buchholz-relay',
  'distance-relay',
  'overcurrent-relay',
  'phase-failure-relay',
  'protective-relay',
  'reverse-power-relay',
  'undervoltage-relay',
]);

/** Single-pin auxiliaries routinely drawn unwired beside the gear they watch. */
export const UNWIRED_OK_KINDS: ReadonlySet<string> = new Set([
  'earth',
  // Instrument transformers are routinely drawn ON a conductor rather than
  // wired into it; the circuit is whole either way.
  'ct',
  'pt',
  'buchholz-relay',
  'distance-relay',
  'overcurrent-relay',
  'phase-failure-relay',
  'protective-relay',
  'reverse-power-relay',
  'undervoltage-relay',
  'ammeter',
  'voltmeter',
  'wattmeter',
  'varmeter',
  'frequency-meter',
  'power-factor-meter',
  'synchronoscope',
]);

/** Loads: leaves of the supply graph, and what the roll-up adds up. */
export const LOAD_KINDS: ReadonlySet<string> = new Set([
  'load',
  'heater',
  'async-motor',
  'sync-motor',
  'dc-motor',
  'ev-charger',
  'socket-outlet',
  'luminaire',
  'panelboard',
]);

/** Kinds whose rating the roll-up is measured against, and the param. */
export const RATED_KINDS: Readonly<Record<string, { param: string; toKVA: number }>> = {
  'transformer-2w': { param: 'S', toKVA: 1000 }, // MVA
  ups: { param: 'S', toKVA: 1 }, // kVA
};

/** Kinds in a conductor whose rated current `In` (A) must carry the load. */
export const CURRENT_RATED_KINDS: ReadonlySet<string> = new Set([
  'breaker',
  'fuse',
  'gfci-breaker',
  'rcd',
  'disconnector',
]);

/**
 * Tags of contacts a hand or a machine part moves: S (switches, push-buttons;
 * SA, SB, SQ in other habits) and B (position and level switches, sensors),
 * IEC 81346-2. A two-way light switch is drawn with the changeover contact of
 * a relay, and is nobody's relay.
 */
export function isActuatedTag(tag: string): boolean {
  return /^[sb][a-z]?\d/i.test(tag);
}

/**
 * Circuit diagrams: devices that work BY TAG. A contact is drawn where it
 * switches, its coil where it is powered, and the only thing tying the two
 * together is the shared device tag (-KM1, -KT2, -F3). These two tables are
 * the single list of who operates whom — the tag checks read nothing else,
 * so a new contact or coil symbol is one line here.
 *
 * Families: a `coil` is a relay / contactor / timer coil; `protection` is a
 * device with its own auxiliary contacts (thermal overload relay, motor-
 * protection breaker) — its 95-96 / 97-98 or 13-14 belong to it, not to a coil.
 */
export type OperatorFamily = 'coil' | 'protection';

/** Kinds that operate contacts elsewhere on the drawing, by family. */
export const OPERATOR_KINDS: Readonly<Record<string, OperatorFamily>> = {
  'relay-coil': 'coil',
  'time-relay': 'coil',
  'thermal-overload': 'protection',
  'overload-relay-3p': 'protection',
  // A motor-protection breaker carries its own auxiliary contacts (13-14 …).
  'motor-breaker-3p': 'protection',
};

/**
 * Kinds operated by the device with the same tag, and which families may own
 * them. Generic auxiliary contacts may belong to either: the overload relay's
 * 95-96 is routinely drawn with the plain break-contact symbol.
 */
export const OPERATED_KINDS: Readonly<Record<string, readonly OperatorFamily[]>> = {
  'make-contact': ['coil', 'protection'],
  'break-contact': ['coil', 'protection'],
  'on-delay-make-contact': ['coil'],
  'on-delay-break-contact': ['coil'],
  'off-delay-make-contact': ['coil'],
  'off-delay-break-contact': ['coil'],
  'changeover-contact': ['coil'],
  // A contactor's main contact: on a circuit diagram its coil is drawn apart.
  contactor: ['coil'],
  'contactor-2p': ['coil'],
  'contactor-3p': ['coil'],
  'overload-contact-break': ['protection'],
  'overload-contact-make': ['protection'],
};

/**
 * A device tag as written on a circuit diagram, reduced to what identifies
 * the device: first line, leading dash dropped (IEC 81346 writes "-KM1";
 * "KM1" is the same device), without spaces, full-width characters as plain
 * ones, case-insensitive. Empty → no tag.
 */
export function normalizeTag(name: string | undefined): string {
  const first = (name ?? '').split(/\r\n|\r|\n/)[0];
  return first.normalize('NFKC').replace(/\s+/g, '').replace(/^[-\u2212\u2013]+/, '').toLowerCase();
}

const CARRIER_CATEGORIES: ReadonlySet<string> = new Set(['switching', 'protection', 'motor-control', 'renewable', 'source', 'transformer', 'measurement', 'storage']);
const NO_CARRIERS: ReadonlySet<string> = new Set(['fuse', 'fuse-3p', 'grid-source', 'supply-3ph', 'selector-switch']);

/**
 * Devices that bring contacts of their own, worked by the device itself: the
 * auxiliary contact of a breaker or a disconnector, the output of a drive, a
 * monitoring relay or a controller. A contact with the tag of one belongs to
 * it. A contactor is none: its coil works its contacts, and is to be drawn.
 */
export const carriesContacts = (kind: string, category: string | undefined): boolean =>
  !OPERATED_KINDS[kind] && !OPERATOR_KINDS[kind] && !NO_CARRIERS.has(kind) && (CARRIER_CATEGORIES.has(category ?? '') || /^plc|^photocell$/.test(kind));

/**
 * The device tag at the start of a name that says more: "KM1 coil",
 * "KM1: seal-in", "FR1 95-96" are KM1 and FR1. The whole name when it starts
 * with none.
 */
export function leadingTag(name: string | undefined): string {
  const first = (name ?? '').split(/\r\n|\r|\n/)[0].normalize('NFKC').trim();
  const tag = /^[-\u2212\u2013]?\s*([a-z]{1,3}\s?\d+(?:\.\d+)?[a-z]?)(?![a-z0-9])/i.exec(first)?.[1];
  return tag ? normalizeTag(tag) : normalizeTag(first);
}
