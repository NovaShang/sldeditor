/** What stands on the toolbar and in its groups. */

import type { LocaleKey } from '../../i18n';
import { termKey } from '../../i18n/circuit-terms';
import type { ToolId } from '../../store';

export interface ToolDef {
  tool: ToolId;
  icon: string;
  /** On the cell, short. */
  short: LocaleKey;
  /** In menus and in the strip. */
  name: LocaleKey;
  key?: string;
  use: LocaleKey;
}

export const TOOLS = {
  select: { tool: 'select', icon: 'select', short: 'bar.select', name: 'tool.select', key: 'V', use: 'mode.selectEmpty' },
  pan: { tool: 'pan', icon: 'pan', short: 'tool.pan', name: 'tool.pan', key: 'H', use: 'mode.pan' },
  circuit: { tool: 'circuit', icon: 'circuit', short: 'bar.circuit', name: 'bar.circuit', use: 'bar.circuitHint' },
  wire: { tool: 'wire', icon: 'wire', short: 'tool.wire', name: 'tool.wire', key: 'W', use: 'tool.wireHint' },
  busbar: { tool: 'busbar', icon: 'busbar', short: 'tool.bus', name: 'tool.bus', key: 'B', use: 'tool.busHint' },
  junction: { tool: 'junction', icon: 'junction', short: 'tool.junction', name: 'tool.junction', key: 'J', use: 'tool.junctionHint' },
  place: { tool: 'place', icon: 'place', short: 'bar.lib', name: 'library.title', key: '/', use: 'bar.libHint' },
  text: { tool: 'text', icon: 'text', short: 'tool.text', name: 'tool.text', key: 'T', use: 'tool.textHint' },
  rect: { tool: 'rect', icon: 'rect', short: 'tool.rect', name: 'tool.rect', key: 'F', use: 'tool.rectHint' },
  ellipse: { tool: 'ellipse', icon: 'ellipse', short: 'tool.ellipse', name: 'tool.ellipse', key: 'O', use: 'tool.ellipseHint' },
  line: { tool: 'line', icon: 'line', short: 'tool.line', name: 'tool.line', key: 'L', use: 'tool.lineHint' },
  table: { tool: 'table', icon: 'table', short: 'tool.table', name: 'tool.table', key: 'D', use: 'tool.tableHint' },
  enclosure: { tool: 'enclosure', icon: 'enclosure', short: 'tool.enclosure', name: 'tool.enclosure', key: 'E', use: 'tool.enclosureHint' },
} as const satisfies Record<ToolId, ToolDef>;

export const NOTE_TOOLS = ['text', 'rect', 'ellipse', 'line', 'table', 'enclosure'] as const satisfies readonly ToolId[];
export type NoteTool = (typeof NOTE_TOOLS)[number];
export const isNoteTool = (t: ToolId): t is NoteTool => (NOTE_TOOLS as readonly ToolId[]).includes(t);

/** The same tool as this type of drawing calls it: on a circuit diagram the
 *  busbar tool draws supply rails (see `i18n/circuit-terms`). */
export function toolFor(id: ToolId, circuitDiagram: boolean): ToolDef {
  const def: ToolDef = TOOLS[id];
  if (!circuitDiagram) return def;
  return {
    ...def,
    icon: id === 'busbar' ? 'rail' : def.icon,
    short: termKey(def.short, true),
    name: termKey(def.name, true),
    use: termKey(def.use, true),
  };
}
