/**
 * What was last typed into title blocks, offered again on the next drawing:
 * the company, its logo and the people. Kept in this browser only, and only
 * what the user typed or picked here: never from a file that was opened, nor
 * from what the assistant wrote.
 */

import { LOGO_MAX_CHARS, titleBlockLogo, type TitleBlockLogo, type TitleBlockShared } from '../model/sheet';

const KEY = 'sldeditor:title-block';
const KEEP = 5;

export const REMEMBERED_FIELDS = ['company', 'client', 'designer', 'checker'] as const;
export type RememberedField = (typeof REMEMBERED_FIELDS)[number];
type Memory = Partial<Record<RememberedField, string[]>> & { logo?: TitleBlockLogo };

export const isRemembered = (f: string): f is RememberedField => (REMEMBERED_FIELDS as readonly string[]).includes(f);

function read(): Memory {
  try {
    const m: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return m && typeof m === 'object' ? (m as Memory) : {};
  } catch {
    return {};
  }
}
function write(m: Memory): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(m));
  } catch {
    // No room or no storage: it is a convenience.
  }
}

/** What was typed there before, the latest first. */
export function recall(field: RememberedField): string[] {
  const list = read()[field];
  return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string' && v !== '').slice(0, KEEP) : [];
}
export function remember(field: string, value: string): void {
  const v = value.trim();
  if (!v || !isRemembered(field)) return;
  write({ ...read(), [field]: [v, ...recall(field).filter((x) => x !== v)].slice(0, KEEP) });
}
export function forget(field: RememberedField, value: string): void {
  write({ ...read(), [field]: recall(field).filter((x) => x !== value) });
}
export function rememberLogo(logo: TitleBlockLogo | undefined): void {
  const { logo: _was, ...rest } = read();
  write(logo && logo.src.length <= LOGO_MAX_CHARS ? { ...rest, logo } : rest);
}

/** The latest of everything that `tb` leaves empty; null when that is nothing. */
export function lastTime(tb: TitleBlockShared): Partial<TitleBlockShared> | null {
  const out: Partial<TitleBlockShared> = {};
  for (const f of ['company', 'designer', 'checker'] as const) {
    const v = recall(f)[0];
    if (v && !tb[f]) out[f] = v;
  }
  const logo = titleBlockLogo({ logo: read().logo });
  if (logo && !tb.logo && !tb.company) out.logo = logo;
  return Object.keys(out).length ? out : null;
}
