import { describe, expect, it } from 'vitest';
import { fitPopover } from '../../src/components/ui/popover-fit';

describe('fitPopover', () => {
  const phone = { viewportWidth: 390, viewportHeight: 664 };

  it('leaves a popover that fits alone (desktop)', () => {
    expect(
      fitPopover({
        anchor: { top: 800, bottom: 840 },
        panelLeft: 1000,
        panelWidth: 220,
        contentHeight: 600,
        gap: 6,
        viewportWidth: 1440,
        viewportHeight: 900,
        prefer: 'up',
      }),
    ).toEqual({ side: 'up', maxHeight: null, shiftX: 0 });
  });

  it('caps a tall upward menu at the room above and lets it scroll', () => {
    // View menu at 390×664: trigger in the bottom bar, content ~770 px tall.
    const r = fitPopover({
      anchor: { top: 600, bottom: 648 },
      panelLeft: 150,
      panelWidth: 230,
      contentHeight: 770,
      gap: 6,
      prefer: 'up',
      ...phone,
    });
    expect(r.side).toBe('up');
    expect(r.maxHeight).toBe(600 - 6 - 8);
  });

  it('flips below when there is clearly more room there', () => {
    const r = fitPopover({
      anchor: { top: 60, bottom: 100 },
      panelLeft: 10,
      panelWidth: 200,
      contentHeight: 300,
      gap: 6,
      prefer: 'up',
      ...phone,
    });
    expect(r).toEqual({ side: 'down', maxHeight: null, shiftX: 0 });
  });

  it('slides a panel back inside a side edge', () => {
    const base = {
      anchor: { top: 600, bottom: 648 },
      panelWidth: 230,
      contentHeight: 100,
      gap: 6,
      prefer: 'up' as const,
      ...phone,
    };
    expect(fitPopover({ ...base, panelLeft: -40 }).shiftX).toBe(48);
    expect(fitPopover({ ...base, panelLeft: 300 }).shiftX).toBe(390 - 8 - 530);
  });
});
