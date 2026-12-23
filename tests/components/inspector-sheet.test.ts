/**
 * The inspector's phone form: when it is a bottom sheet, where the on-screen
 * keyboard leaves it, and how far the view
 * slides to keep the selection out from under it.
 */

import { describe, expect, it } from 'vitest';
import { tierForWidth } from '../../src/hooks/editor-tier';
import {
  inspectorAsSheet,
  keyboardInset,
} from '../../src/components/inspector-sheet';
import { clearShift } from '../../src/components/keep-selection-clear';

describe('inspectorAsSheet', () => {
  it('keeps the floating column on a tablet or desktop-width editor', () => {
    expect(inspectorAsSheet(tierForWidth(1440))).toBe(false);
    // iPad portrait: still the column.
    expect(inspectorAsSheet(tierForWidth(768))).toBe(false);
  });

  it('is a sheet on a phone held either way', () => {
    expect(inspectorAsSheet(tierForWidth(390))).toBe(true);
    expect(inspectorAsSheet(tierForWidth(412))).toBe(true);
    // Landscape-ish phone widths below the compact breakpoint.
    expect(inspectorAsSheet(tierForWidth(700))).toBe(true);
  });

  it('is a sheet in any editor too narrow for the column, even with a mouse', () => {
    expect(inspectorAsSheet(tierForWidth(480))).toBe(true);
    expect(inspectorAsSheet(tierForWidth(700))).toBe(true);
  });
});

describe('keyboardInset', () => {
  it('is zero with no visual viewport, no keyboard, or browser chrome settling', () => {
    expect(keyboardInset(844, null).bottom).toBe(0);
    expect(keyboardInset(844, { height: 844, offsetTop: 0 }).bottom).toBe(0);
    expect(keyboardInset(844, { height: 820, offsetTop: 0 }).bottom).toBe(0);
  });

  it('reports the keyboard covering the bottom of the layout viewport (iOS)', () => {
    expect(keyboardInset(844, { height: 508, offsetTop: 0 })).toEqual({ bottom: 336, visible: 508 });
    // iOS also scrolls the visual viewport down to the field.
    expect(keyboardInset(844, { height: 508, offsetTop: 100 })).toEqual({ bottom: 236, visible: 508 });
  });

  it('ignores a pinch zoom, which shrinks the visual viewport for another reason', () => {
    expect(keyboardInset(844, { height: 400, offsetTop: 0, scale: 2 }).bottom).toBe(0);
  });

  it('is zero once the layout viewport resizes with the keyboard (resizes-content)', () => {
    expect(keyboardInset(508, { height: 508, offsetTop: 0 }).bottom).toBe(0);
  });
});

describe('clearShift', () => {
  const area = { left: 0, top: 0, right: 390, bottom: 844 };
  const bar = { left: 0, top: 0, right: 390, bottom: 60 };
  const sheet = { left: 0, top: 422, right: 390, bottom: 844 };
  const at = (top: number, bottom: number) => ({ left: 100, right: 140, top, bottom });
  const shift = (top: number, bottom: number) => clearShift(at(top, bottom), [sheet], [bar, sheet], area);

  it('leaves alone what the panel does not cover', () => {
    expect(shift(200, 260)).toEqual([0, 0]);
    // Behind the top bar it was before as well.
    expect(shift(20, 50)).toEqual([0, 0]);
  });

  it('slides what is under the sheet up, just far enough', () => {
    const [dx, dy] = shift(500, 560);
    expect(dx).toBe(0);
    expect(560 + dy).toBe(422 - 20);
  });

  it('slides sideways off a column', () => {
    const column = { left: 588, top: 12, right: 828, bottom: 700 };
    const wide = { left: 0, top: 0, right: 840, bottom: 780 };
    const [dx, dy] = clearShift({ left: 700, right: 740, top: 300, bottom: 360 }, [column], [column], wide);
    expect(740 + dx).toBe(588 - 20);
    expect(dy).toBe(0);
  });

  it('with a keyboard open shows the middle of what does not fit', () => {
    const low = { ...area, bottom: 500 };
    const kbSheet = { ...sheet, top: 250, bottom: 500 };
    const [, dy] = clearShift(at(300, 480), [kbSheet], [bar, kbSheet], low, true);
    expect((300 + 480) / 2 + dy).toBe((60 + 250) / 2);
    expect(clearShift(at(300, 480), [kbSheet], [bar, kbSheet], low)).toEqual([0, 0]);
  });

  it('does not chase what does not fit beside the panel', () => {
    expect(shift(10, 800)).toEqual([0, 0]);
  });
});
