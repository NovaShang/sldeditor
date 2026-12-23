/** How the modifier keys are written on this machine. */

const IS_MAC =
  typeof navigator !== 'undefined' && /Mac|iP(ad|hone|od)/.test(navigator.platform);

export const MOD = IS_MAC ? '⌘' : 'Ctrl+';
export const SHIFT = IS_MAC ? '⇧' : 'Shift+';
export const ALT = IS_MAC ? '⌥' : 'Alt+';
