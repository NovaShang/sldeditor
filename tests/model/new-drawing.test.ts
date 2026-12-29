import { describe, expect, it } from 'vitest';
import { defaultSymbolStandard, newDrawing } from '../../src/model';

describe('a new drawing starts with the symbols of the region', () => {
  it('ANSI on a US, Canadian or Puerto Rican clock, whatever the language', () => {
    expect(defaultSymbolStandard(['en-US'], 'America/New_York')).toBe('ansi');
    expect(defaultSymbolStandard(['fr-CA', 'fr'], 'America/Toronto')).toBe('ansi');
    expect(defaultSymbolStandard(['es-ES'], 'America/New_York')).toBe('ansi');
    expect(defaultSymbolStandard(['de-DE'], 'America/Puerto_Rico')).toBe('ansi');
  });
  it('IEC anywhere else, also for a browser in US English', () => {
    expect(defaultSymbolStandard(['en-US'], 'Asia/Shanghai')).toBe('iec');
    expect(defaultSymbolStandard(['en-US'], 'Europe/Berlin')).toBe('iec');
    expect(defaultSymbolStandard(['es-MX'], 'America/Mexico_City')).toBe('iec');
    expect(defaultSymbolStandard(['en-US'], 'America/Sao_Paulo')).toBe('iec');
    expect(defaultSymbolStandard(['en-US'], 'America/Panama')).toBe('iec');
    expect(defaultSymbolStandard([], '')).toBe('iec');
  });
  it('knows every US and Canadian zone the runtime has', () => {
    for (const z of ['America/Indiana/Knox', 'America/Phoenix', 'Pacific/Honolulu', 'America/St_Johns', 'America/Montreal', 'US/Eastern', 'Canada/Pacific', 'America/Coral_Harbour']) {
      expect(defaultSymbolStandard(['zh-CN'], z), z).toBe('ansi');
    }
  });
  it('asks the language only when the clock says nothing', () => {
    expect(defaultSymbolStandard(['en-US'], 'UTC')).toBe('ansi');
    expect(defaultSymbolStandard(['de-DE'], 'Etc/GMT')).toBe('iec');
  });
  it('writes only what differs from an absent setting', () => {
    expect(newDrawing('sld', 'iec')).toEqual({ version: '1', meta: { wireHops: true }, elements: [] });
    expect(newDrawing('circuit', 'ansi').meta).toEqual({ diagramType: 'circuit', symbolStandard: 'ansi', wireHops: true, contactIndex: true });
  });
});
