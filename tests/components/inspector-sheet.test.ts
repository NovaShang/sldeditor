/**
 * The inspector's phone form: when it is a bottom sheet, where the on-screen
 * keyboard leaves it, and how far the canvas pans to keep the selection out
 * from under it.
 */

import { describe, expect, it } from 'vitest';
import { tierForWidth } from '../../src/hooks/editor-tier';
import {
  inspectorAsSheet,
  keyboardInset,
  revealDelta,
} from '../../src/components/inspector-sheet';

describe('inspectorAsSheet', () => {
  it('keeps the floating column on a desktop-width editor, mouse or finger', () => {
    expect(inspectorAsSheet(tierForWidth(1440), false)).toBe(false);
    expect(inspectorAsSheet(tierForWidth(1440), true)).toBe(false);
    // iPad portrait is a finger at tablet width: still the column.
    expect(inspectorAsSheet(tierForWidth(768), true)).toBe(false);
  });

  it('is a sheet on a phone held either way', () => {
    expect(inspectorAsSheet(tierForWidth(390), true)).toBe(true);
    expect(inspectorAsSheet(tierForWidth(412), true)).toBe(true);
    // Landscape-ish phone widths below the compact breakpoint.
    expect(inspectorAsSheet(tierForWidth(700), true)).toBe(true);
  });

  it('is a sheet in any editor too narrow for the column, even with a mouse', () => {
    expect(inspectorAsSheet(tierForWidth(480), false)).toBe(true);
    expect(inspectorAsSheet(tierForWidth(700), false)).toBe(false);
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

describe('revealDelta', () => {
  const free = { top: 120, bottom: 400 };

  it('leaves a selection that is already in the free band alone', () => {
    expect(revealDelta({ top: 200, bottom: 260 }, free)).toBe(0);
  });

  it('pans a selection under the sheet up just far enough', () => {
    expect(revealDelta({ top: 500, bottom: 560 }, free)).toBe(160);
  });

  it('pans a selection hidden behind the top chrome down', () => {
    expect(revealDelta({ top: 40, bottom: 100 }, free)).toBe(-80);
  });

  it('aligns a selection taller than the band to its top', () => {
    expect(revealDelta({ top: 300, bottom: 900 }, free)).toBe(180);
  });

  it('does nothing when the sheet leaves no room at all', () => {
    expect(revealDelta({ top: 300, bottom: 360 }, { top: 300, bottom: 280 })).toBe(0);
  });
});
