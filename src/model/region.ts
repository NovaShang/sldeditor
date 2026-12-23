/**
 * The user's country, for defaults that follow it (paper, symbols). The
 * language alone does not tell: browsers all over the world say en-US. The
 * clock has to stand in the Americas (or on Letter paper's few other places)
 * as well; anywhere else the answer is undefined and the default is ISO / IEC.
 */
export function regionOf(
  languages: readonly string[] = typeof navigator === 'undefined' ? [] : (navigator.languages ?? []),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
): string | undefined {
  if (!/^(America\/|US\/|Canada\/|Pacific\/Honolulu|Asia\/Manila)/.test(timeZone)) return undefined;
  return languages.map((l) => /-([A-Z]{2})\b/.exec(l)?.[1]).find(Boolean);
}
