/** A device in words: what it is and what it is called, each said once. */

/** Without the letters it is often marked with: "Circuit breaker (QF)". */
export const withoutLetters = (kind: string): string => kind.replace(/\s*[(（][^()（）]*[)）]\s*$/u, '');

/** "Socket outlet / connector": one is enough beside a name. "FI/LS-Schalter" is one word. */
const either = (kind: string): string[] => withoutLetters(kind).split(/\s+\/\s+|／/).filter(Boolean);
export const shortKind = (kind: string): string => either(kind)[0] ?? kind;

const words = (s: string): string => ` ${s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim()} `;
/** Chinese and Japanese have no spaces between words. */
const JOINED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2}/u;
const says = (long: string, short: string): boolean => {
  const [a, b] = [words(long), words(short)];
  return b.trim() !== '' && (a.includes(b) || (JOINED.test(b) && a.includes(b.trim())));
};

/** Whether the name says what it is: "Socket outlet 3" of a socket outlet, or
 *  "Charger" of an EV charger. */
export function saysKind(kind: string, name: string): boolean {
  // "Charger 2" as well. Short letters in a kind, the "EV", are no name for it.
  const bare = name.replace(/[\s\d.-]+$/, '');
  return either(kind).some((k) => says(name, k) || ((bare.length > 2 || JOINED.test(bare)) && says(k, bare)));
}

/** "Circuit breaker F4", "Charging point" */
export const kindAndName = (kind: string, name: string | undefined): string => {
  const own = name?.trim();
  return !own ? shortKind(kind) : saysKind(kind, own) ? own : `${shortKind(kind)} ${own}`;
};
