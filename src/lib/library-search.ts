/**
 * Palette search. Every word of the query has to match somewhere, in any
 * order ("push button", "coil contactor"), against the entry's name in the
 * UI language, its English name, the library's own (Chinese) name, its
 * search keywords, its id and its description.
 *
 * Where a word matched decides the order: a symbol whose NAME says "lamp"
 * outranks one whose description happens to mention a fault lamp. Before
 * this, "lamp" listed the 97-98 overload contact and no indicator light at
 * all, and "push button" — two words, not the library's "push-button" —
 * listed nothing.
 *
 * An entry that matches only some words of a longer query is still listed,
 * below every full match: "motor starter 5 kW" should lead to the starter
 * rather than to an empty list.
 */

import type { Locale } from '../i18n';
import { libTextIn } from '../i18n/library';
import { searchSynonyms } from '../i18n/search-synonyms';
import type { LibraryEntry } from '../model/library';

/** The texts one entry is searched by, already resolved for the UI language. */
export interface SearchTexts {
  /** Display names: UI language, English, the library's own. */
  names: string[];
  keywords: readonly string[];
  id: string;
  descriptions: string[];
}

/** What `entry` is searched by in a UI language. English names are always
 *  included: engineers type them whatever language the UI is in. */
export function entrySearchTexts(entry: LibraryEntry, locale: Locale): SearchTexts {
  const name = (l: Locale) => libTextIn(l, `${entry.id}.name`, entry.name);
  return {
    // Both names of a device that is called otherwise in North America.
    names: [name(locale), libTextIn(locale, `${entry.id}.name.iec`, ''), name('en'), entry.name].filter(Boolean),
    keywords: [
      ...(entry.keywords ?? []),
      ...searchSynonyms(entry.id, locale),
      ...(locale === 'en' ? [] : searchSynonyms(entry.id, 'en')),
    ],
    id: entry.id,
    descriptions: [libTextIn(locale, `${entry.id}.desc`, entry.description ?? ''), entry.description ?? ''],
  };
}

const NAME = 3;
const KEYWORD = 2;
const DESCRIPTION = 1;

/** Lower-case, accents dropped ("lámpara" finds "lampara" and back), Arabic
 *  and Persian letter variants unified, Hebrew abbreviation marks dropped. */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[\u064a\u0649]/g, '\u06cc')
    .replace(/\u0643/g, '\u06a9')
    .replace(/["\u05f3\u05f4]/g, '')
    .toLowerCase();
}

/** The query's words. Empty when there is nothing to search for. */
export function searchTokens(query: string): string[] {
  return normalizeSearch(query).split(/\s+/).filter(Boolean);
}

/** Spaces, hyphens, slashes and the Persian zero-width non-joiner. */
const SEPARATORS = /[\s\-_/\u200c]+/g;

/** A field as searched: the text itself plus a copy without separators, so
 *  "pushbutton" finds "Push-button" and "push-button" finds "pushbutton". */
function field(texts: readonly string[]): { text: string; compact: string } {
  const text = normalizeSearch(texts.join(' \u0001 '));
  return { text, compact: text.replace(SEPARATORS, '') };
}

/** Inside a word ("lamp" in "clamp") still matches — German compounds and
 *  CJK need that — but ranks a little below a hit at a word start. */
const INNER = 0.25;

/** 1 for a hit at a word start, `1 - INNER` inside a word, 0 for none. */
function hit(f: { text: string; compact: string }, token: string): number {
  let inner = false;
  for (let i = f.text.indexOf(token); i >= 0; i = f.text.indexOf(token, i + 1)) {
    if (i === 0 || !/[\p{L}\p{N}]/u.test(f.text[i - 1])) return 1;
    inner = true;
  }
  if (inner) return 1 - INNER;
  return f.compact.includes(token.replace(SEPARATORS, '')) ? 1 : 0;
}

/**
 * How well an entry matches: 0 = not at all, otherwise higher is better. An
 * entry matches when every token is found in some field; it ranks by its
 * weakest token's best field (name > keyword or id > description, a word
 * start a little above the inside of a word). Among
 * name hits, a name that STARTS with a query word wins: "push button" puts
 * "Push-button" ahead of "Stop push-button". A name or keyword that IS the
 * query comes before all of these: "ground" is the earth symbol, not the
 * grounding transformer.
 *
 * When only some tokens match, the score is below `FULL_MATCH`
 * (see `partialScore`).
 */
export function searchScore(texts: SearchTexts, tokens: readonly string[]): number {
  if (tokens.length === 0) return 0;
  const names = field(texts.names);
  const keywords = field([...texts.keywords, texts.id]);
  const descriptions = field(texts.descriptions);
  let score = NAME;
  for (const token of tokens) {
    const best = Math.max(
      NAME * hit(names, token),
      KEYWORD * hit(keywords, token),
      DESCRIPTION * hit(descriptions, token),
    );
    if (best === 0) return partialScore(texts, names, keywords, tokens);
    score = Math.min(score, best);
  }
  score = Math.max(score, exactScore(texts, tokens.join('')));
  if (score > NAME) return score;
  const leads = (n: string) => tokens.some((t) => normalizeSearch(n).startsWith(t));
  if (score === NAME && texts.names.some(leads)) score += 0.5;
  return score;
}

/** Score of a name or keyword that is the text, give or take the abbreviation
 *  in brackets; 0 when none is. The library's own Chinese name only counts in
 *  the Chinese UI (where it is the display name): 断路器 is a breaker there
 *  and a disconnector in Japanese. */
function exactScore(texts: SearchTexts, text: string): number {
  const wanted = text.replace(SEPARATORS, '');
  const is = (n: string) =>
    normalizeSearch(n).replace(/\s*\([^)]*\)$/, '').replace(SEPARATORS, '') === wanted;
  if (texts.names.slice(0, 2).some(is)) return NAME + 1;
  return texts.keywords.some(is) ? NAME + 0.75 : 0;
}

/** The lowest score of an entry that matches every word of the query. */
const FULL_MATCH = DESCRIPTION * (1 - INNER);

/**
 * Score of an entry that some of the words match: the matched share of the
 * query by length, so that "motor" counts for more than "de". Only words of
 * three letters and up, found at a word start in the name or the keywords,
 * and a third of the query at least; a passing mention in a description is
 * no lead when the rest of the query is not there.
 */
function partialScore(
  texts: SearchTexts,
  names: { text: string; compact: string },
  keywords: { text: string; compact: string },
  tokens: readonly string[],
): number {
  let total = 0;
  let matched = 0;
  let weighted = 0;
  for (const token of tokens) {
    total += token.length;
    if (token.length < 3) continue;
    const best = Math.max(
      hit(names, token) === 1 ? NAME : 0,
      hit(keywords, token) === 1 ? KEYWORD : 0,
      exactScore(texts, token),
    );
    if (best === 0) continue;
    matched += token.length;
    weighted += token.length * best;
  }
  if (matched * 3 < total) return 0;
  return (0.9 * FULL_MATCH * weighted) / (total * (NAME + 1));
}

export interface SearchResult {
  entry: LibraryEntry;
  score: number;
  /** Every word of the query matched, not just some. */
  full: boolean;
}

/**
 * Filter and order a list of entries for a query: matches only, best first,
 * library order among equals.
 */
export function searchEntries(
  entries: readonly LibraryEntry[],
  query: string,
  locale: Locale,
): SearchResult[] {
  const tokens = searchTokens(query);
  if (tokens.length === 0) return [];
  return entries
    .map((entry) => {
      const score = searchScore(entrySearchTexts(entry, locale), tokens);
      return { entry, score, full: score >= FULL_MATCH };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

/**
 * What a search missed because of the drawing type: the matches among the
 * symbols of the OTHER type, when this one has nothing as good. Null when
 * there is nothing to say.
 */
export function searchOtherType(
  here: readonly SearchResult[],
  others: readonly LibraryEntry[],
  query: string,
  locale: Locale,
): LibraryEntry[] | null {
  if (here.some((r) => r.full)) return null;
  const there = searchEntries(others, query, locale);
  const full = there.filter((r) => r.full);
  const hits = full.length > 0 || here.length > 0 ? full : there;
  return hits.length > 0 ? hits.map((r) => r.entry) : null;
}
