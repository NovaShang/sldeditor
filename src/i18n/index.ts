/**
 * Tiny i18n primitive — Zustand-backed locale + key-based translation.
 *
 * Mirrors `usePanels` / `useTheme` patterns: a single store, localStorage
 * persistence, and a `useT()` hook for components plus a non-hook `t()`
 * for code outside React (compiler/file-io error messages).
 *
 * Substitution: `{name}` in a template is replaced with `params[name]`;
 * `{mod}`, `{shift}`, `{alt}` and `{del}` with the keys of the user's system.
 */

import { create } from 'zustand';
import { keyNames, shortcutText } from '../lib/platform-keys';
import { messages, type Locale, type LocaleKey } from './messages';

export type { Locale, LocaleKey };

const STORAGE_KEY = 'ole-locale';

const SUPPORTED = Object.keys(messages) as Locale[];
function isLocale(v: string): v is Locale {
  return (SUPPORTED as string[]).includes(v);
}

function readInitial(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && isLocale(raw)) return raw;
  } catch {
    // ignore
  }
  if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
    const lang = navigator.language.toLowerCase();
    if (lang.startsWith('zh')) return 'zh';
    const two = lang.slice(0, 2);
    if (isLocale(two)) return two;
  }
  return 'en';
}

function persist(loc: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, loc);
  } catch {
    // ignore quota / disabled storage
  }
}

interface LocaleState {
  locale: Locale;
  setLocale: (loc: Locale) => void;
  toggle: () => void;
}

export const useLocale = create<LocaleState>((set, get) => ({
  locale: readInitial(),
  setLocale: (locale) => {
    persist(locale);
    set({ locale });
  },
  toggle: () => {
    const next = get().locale === 'zh' ? 'en' : 'zh';
    persist(next);
    set({ locale: next });
  },
}));

type Params = Record<string, string | number>;

/** Chinese beside letters and figures has a space, which depends on what comes
 *  in: "删掉了断路器 F4", but "删掉了 F4 烤箱". */
function spaced(tmpl: string, all: Params): string {
  return tmpl.replace(/(\p{Script=Han})?\{(\w+)\}(?=(\p{Script=Han})?)/gu, (_, before: string | undefined, k: string, after: string | undefined) => {
    if (all[k] === undefined) return `${before ?? ''}{${k}}`;
    const v = String(all[k]);
    const [first, last] = [/^[\u2066-\u2069]*[\p{Script=Latin}\p{N}]/u.test(v), /[\p{Script=Latin}\p{N}%²][\u2066-\u2069]*$/u.test(v)];
    return `${before ?? ''}${before && first ? ' ' : ''}${v}${after && last ? ' ' : ''}`;
  });
}

function format(tmpl: string, locale: Locale, params?: Params): string {
  if (!tmpl.includes('{')) return tmpl;
  const all: Params = { ...keyNames(locale), ...params };
  if (locale === 'zh') return spaced(tmpl, all);
  return tmpl.replace(/\{(\w+)\}/g, (_, k: string) => (all[k] !== undefined ? String(all[k]) : `{${k}}`));
}

function lookup(locale: Locale, key: LocaleKey): string {
  return messages[locale][key] ?? messages.en[key] ?? key;
}

/** Translate from a non-React context. Reads the current locale from the store. */
export function t(key: LocaleKey, params?: Params): string {
  const { locale } = useLocale.getState();
  return format(lookup(locale, key), locale, params);
}

/** Hook for components: returns a translator bound to the current locale. */
export function useT(): (key: LocaleKey, params?: Params) => string {
  const locale = useLocale((s) => s.locale);
  return (key, params) => format(lookup(locale, key), locale, params);
}

/** 'mod+shift+Z' as the user's keyboard has it, for menus and tooltips. */
export function shortcut(spec: string): string {
  return shortcutText(spec, useLocale.getState().locale);
}
