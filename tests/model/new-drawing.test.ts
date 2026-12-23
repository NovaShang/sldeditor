import { describe, expect, it } from 'vitest';
import { defaultSymbolStandard, newDrawing } from '../../src/model';

describe('a new drawing starts with the symbols of the region', () => {
  it('ANSI where the language region and the clock both say North America', () => {
    expect(defaultSymbolStandard(['en-US'], 'America/New_York')).toBe('ansi');
    expect(defaultSymbolStandard(['fr-CA', 'fr'], 'America/Toronto')).toBe('ansi');
  });
  it('IEC anywhere else, also for a browser in US English', () => {
    expect(defaultSymbolStandard(['en-US'], 'Asia/Shanghai')).toBe('iec');
    expect(defaultSymbolStandard(['en-US'], 'Europe/Berlin')).toBe('iec');
    expect(defaultSymbolStandard(['es-MX'], 'America/Mexico_City')).toBe('iec');
    expect(defaultSymbolStandard([], '')).toBe('iec');
  });
  it('writes only what differs from an absent setting', () => {
    expect(newDrawing('sld', 'iec')).toEqual({ version: '1', meta: { wireHops: true }, elements: [] });
    expect(newDrawing('circuit', 'ansi').meta).toEqual({ diagramType: 'circuit', symbolStandard: 'ansi', wireHops: true });
  });
});
