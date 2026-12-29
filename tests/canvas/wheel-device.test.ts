import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

it('is still known when the page is opened again', async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) },
  });
  const open = async () => {
    vi.resetModules();
    return (await import('../../src/canvas/wheel-device')).useWheelDevice.getState();
  };
  const first = await open();
  expect(first).toMatchObject({ trackpad: false, choice: 'auto' });
  first.setTrackpad(true);
  first.choose('pan');
  expect(await open()).toMatchObject({ trackpad: true, choice: 'pan' });
});
