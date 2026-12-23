/**
 * How keys are written on the user's machine: signs on a Mac, words elsewhere,
 * in the words of the keyboard (a German one says Strg and Entf).
 */

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iP(ad|hone|od)/.test(navigator.platform || navigator.userAgent || '');

type KeyName = 'mod' | 'shift' | 'alt' | 'del';

const MAC: Record<KeyName, string> = { mod: '⌘', shift: '⇧', alt: '⌥', del: '⌫' };
const PC: Record<KeyName, string> = { mod: 'Ctrl', shift: 'Shift', alt: 'Alt', del: 'Del' };
const PC_WORDS: Readonly<Partial<Record<string, Partial<Record<KeyName, string>>>>> = {
  de: { mod: 'Strg', shift: 'Umschalt', del: 'Entf' },
  es: { shift: 'Mayús', del: 'Supr' },
  fr: { shift: 'Maj', del: 'Suppr' },
};

/** What a key is called; `{mod}`, `{shift}`, `{alt}` and `{del}` in the texts of
 *  the interface are filled in with these. */
export function keyNames(locale: string, mac = IS_MAC): Record<KeyName, string> {
  return mac ? MAC : { ...PC, ...PC_WORDS[locale] };
}

/** 'mod+shift+Z' → "⌘⇧Z" or "Ctrl+Shift+Z". */
export function shortcutText(spec: string, locale: string, mac = IS_MAC): string {
  const names: Partial<Record<string, string>> = keyNames(locale, mac);
  // The last one may be the plus key itself.
  const parts = spec.split(/\+(?=.)/);
  return parts.map((p) => names[p] ?? p).join(mac ? '' : '+');
}
