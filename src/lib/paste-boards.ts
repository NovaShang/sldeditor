/**
 * The boards a list of loads names, on the drawing: the busbar of that name, or
 * the one behind the feeder or the panel of that name. What fits none, or
 * several, is not decided here.
 */

import type { InternalModel } from '../compiler/internal-model';
import type { DiagramFile } from '../model';
import { sheetIndexAt } from '../model';
import { branchesOf, isFeedingBus } from './circuit-branches';
import { plainText } from './cell-text';
import { shownName } from './circuit-list';
import { mainSwitchOf } from './supply';
import { supplyIndex } from './supply-graph';

export interface BusbarChoice {
  id: string;
  name: string;
  /** Its sheet, counted from 1, where the drawing has several. */
  sheet?: number;
}

/** Every busbar circuits can be added to, on all sheets. */
export function busbarsOf(d: DiagramFile, m: InternalModel): BusbarChoice[] {
  const paged = (d.sheets?.length ?? 0) > 1;
  return [...branchesOf(d, m).keys()].flatMap((id) => {
    const b = m.buses.get(id);
    return b && isFeedingBus(m, id) ? [{ id, name: shownName(b.bus), ...(paged ? { sheet: Math.max(0, sheetIndexAt(d.sheets, b.geometry.at)) + 1 } : {}) }] : [];
  });
}

/** "AL-1" is AL1; AL1-1 is not AL11. */
const tidy = (s: string) => plainText(s).toLowerCase().replace(/(?<=\d)[\s_-]+(?=\d)/g, '.').replace(/[\s_-]+/g, '');
/** "AL1" of "AL1 照明配电箱": a marking at the start, with letters and a number. */
const codeOf = (s: string): string | undefined => {
  const first = /^[\p{Script=Latin}\p{Script=Cyrillic}]+[-_ ]?\d[\p{Script=Latin}\d._/-]*(?![\p{Script=Latin}\d])/u.exec(plainText(s))?.[0];
  return first && tidy(first);
};

/** The busbar for each name; none where it is not plain which. */
export function matchBoards(d: DiagramFile, m: InternalModel, names: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  if (!names.length) return out;
  const ix = supplyIndex(d, m);
  const element = (id: string | undefined) => (id ? m.elements.get(id)?.element : undefined);
  // The busbar's own name goes before those of what feeds it.
  const levels = busbarsOf(d, m).map(({ id, name, sheet }) => {
    const up = element(mainSwitchOf(d, m, id))?.fedFrom;
    const feeder = up ? [up, ...(ix.circuitOf.get(up)?.loadIds ?? [])] : [];
    const title = sheet === undefined ? undefined : d.sheets![sheet - 1]?.title;
    return { id, sheet, own: [name], feeder: [...new Set(feeder)].flatMap((x) => element(x)?.name ?? []), title: title ? [title] : [] };
  });
  const alone = (x: (typeof levels)[number]) => levels.filter((l) => l.sheet === x.sheet).length === 1;
  const steps = [
    (x: (typeof levels)[number]) => x.own,
    (x: (typeof levels)[number]) => x.feeder,
    (x: (typeof levels)[number]) => (alone(x) ? x.title : []),
  ];
  for (const name of names) {
    for (const key of [tidy, codeOf]) {
      const k = key(name);
      if (!k) continue;
      const found = steps.map((of) => levels.filter((x) => of(x).some((n) => key(n) === k))).find((l) => l.length);
      if (!found) continue;
      if (found.length === 1) out.set(name, found[0].id);
      break;
    }
  }
  return out;
}
