import { describe, expect, it } from 'vitest';
import { fitPopover } from '../../src/components/ui/popover-fit';
import { placeContextualToolbar } from '../../src/components/contextual-toolbar-place';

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

describe('placeContextualToolbar', () => {
  it('centres above the selection when there is room (unchanged)', () => {
    const p = placeContextualToolbar({ left: 400, right: 500, top: 300, bottom: 360 }, 200, 36, 1440, 900);
    expect(p).toEqual({ x: 350, y: 300 - 12 - 36 });
  });

  it('flips below when the selection is near the top', () => {
    const p = placeContextualToolbar({ left: 400, right: 500, top: 40, bottom: 100 }, 200, 36, 1440, 900);
    expect(p.y).toBe(112);
  });

  it('keeps rotate / mirror on screen for a selection at the left edge', () => {
    // Phone: element hugging the left edge; toolbar 220 px wide.
    const p = placeContextualToolbar({ left: 2, right: 40, top: 300, bottom: 340 }, 220, 36, 390, 664);
    expect(p.x).toBe(8);
  });

  it('and at the right edge', () => {
    const p = placeContextualToolbar({ left: 360, right: 389, top: 300, bottom: 340 }, 220, 36, 390, 664);
    expect(p.x).toBe(390 - 8 - 220);
  });

  it('a toolbar wider than the screen pins to the left so its first buttons show', () => {
    const p = placeContextualToolbar({ left: 100, right: 200, top: 300, bottom: 340 }, 420, 36, 390, 664);
    expect(p.x).toBe(8);
  });

  it('a selection panned fully off screen takes the toolbar with it', () => {
    const p = placeContextualToolbar({ left: -300, right: -200, top: 300, bottom: 340 }, 200, 36, 1440, 900);
    expect(p.x).toBe(-350);
  });
});
