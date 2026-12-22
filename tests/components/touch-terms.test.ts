/**
 * Touch wording: every hint that talks about a mouse has a touch twin, in
 * every shipped language, and the twin does not talk about a mouse.
 */

import { describe, expect, it } from 'vitest';
import { messages, type LocaleKey } from '../../src/i18n/messages';
import { termKey } from '../../src/i18n/circuit-terms';
import { touchKey } from '../../src/i18n/touch-terms';

const MOUSE_KEYS: LocaleKey[] = [
  'onboard.step1.body',
  'onboard.step2.body',
  'onboard.step3.body',
  'onboard.rail.body',
  'mode.placeNoKind',
  'mode.selectEmpty',
  'mode.selectWithSel',
  'mode.pan',
  'mode.placeNormal',
  'mode.placeNormalCircuit',
  'mode.junction',
  'mode.text',
  'mode.escOther',
  'mode.escSelect',
];

describe('touchKey', () => {
  it('keeps the mouse wording on a fine pointer', () => {
    for (const k of MOUSE_KEYS) expect(touchKey(k, false)).toBe(k);
  });

  it('maps every mouse hint to its own touch twin on a coarse pointer', () => {
    for (const k of MOUSE_KEYS) {
      const tk = touchKey(k, true);
      expect(tk).not.toBe(k);
      expect(messages.en[tk]).toBeTruthy();
    }
  });

  it('leaves keys without a twin alone', () => {
    expect(touchKey('props.name', true)).toBe('props.name');
  });

  it('composes with the circuit wording', () => {
    expect(touchKey(termKey('mode.placeNormal', true), true)).toBe('mode.placeNormalCircuitTouch');
  });

  it('is translated in every language, and never says click / left / right-click', () => {
    const mouse = /\bclick|right-click|\bleft\b|scroll|左侧|右键|滚轮|空格/i;
    const spaceBar = /\bSpace\b/;
    for (const [lang, table] of Object.entries(messages)) {
      for (const k of MOUSE_KEYS) {
        const text = (table as Partial<Record<LocaleKey, string>>)[touchKey(k, true)];
        expect(text, `${lang} ${k}`).toBeTruthy();
        expect(text, `${lang} ${k}`).not.toMatch(/[(（][A-Z][)）]/);
        if (lang === 'en' || lang === 'zh') {
          expect(text).not.toMatch(mouse);
          expect(text).not.toMatch(spaceBar);
        }
      }
    }
  });
});
