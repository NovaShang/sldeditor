/** In words: a way to make room, where things went, and a gap that was used. */

import type { useT } from '../../i18n';
import { shownName } from '../../lib/circuit-list';
import type { MadeRoom } from '../../lib/more-room';
import { PAPER_LABEL } from '../../model/sheet';
import { useEditorStore } from '../../store';

type T = ReturnType<typeof useT>;
type Room = Omit<MadeRoom<unknown>, 'done'>;

const papers = (rooms: readonly Room[]) => [...new Set(rooms.flatMap((r) => (r.paper ? PAPER_LABEL[r.paper.id] : [])))].join(' / ');
const pages = (rooms: readonly Room[]) => [...new Set(rooms.flatMap((r) => r.pages?.numbers ?? []))].sort((a, b) => a - b).join(', ');

/** Of the button. Several busbars may need it at once. */
export function roomLabel(t: T, rooms: readonly Room[]): string {
  if (rooms[0].way === 'larger') return t(rooms.every((r) => r.paper?.next) ? 'room.next' : 'room.paper', { paper: papers(rooms) });
  return rooms.some((r) => r.pages?.made) ? t('room.sheet') : t('room.onSheet', { n: pages(rooms) });
}

export function roomText(t: T, rooms: readonly Room[]): string {
  if (!rooms.length) return '';
  return rooms[0].way === 'larger' ? t('room.isPaper', { paper: papers(rooms) }) : t('room.isSheet', { n: pages(rooms) });
}

/** `before`: the devices the new ones stand before, as the end was full.
 *  `down`: that busbar is drawn upright. */
export function gapText(t: T, before: readonly string[], down = false): string {
  if (!before.length) return '';
  if (before.length > 1) return t('room.gaps', { n: before.length });
  const e = useEditorStore.getState().internal.elements.get(before[0])?.element;
  return e ? t(down ? 'room.gapOver' : 'room.gap', { name: `\u2068${shownName(e)}\u2069` }) : '';
}
