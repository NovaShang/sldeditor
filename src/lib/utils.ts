import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Sentences one after the other; none that are empty. Chinese and Japanese
 *  ones stand without a space between them. */
export const sentences = (list: readonly (string | false | null | undefined)[]): string =>
  list.filter(Boolean).reduce<string>((all, s) => all + (all && !/[。：]$/.test(all) ? ' ' : '') + s, '');
