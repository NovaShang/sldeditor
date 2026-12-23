/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logoFromFile } from '../../src/lib/logo-file';

afterEach(() => vi.unstubAllGlobals());

describe('a logo file that is refused', () => {
  it('says too large for one over 20 MB, without opening it', async () => {
    const file = { size: 21 * 1024 * 1024, type: 'image/png' } as Blob;
    expect(await logoFromFile(file)).toBe('large');
  });
  it('says unreadable for one that is no picture', async () => {
    vi.stubGlobal('Image', class { src = ''; decode = () => Promise.reject(new Error('no')); });
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} });
    expect(await logoFromFile(new Blob(['text']))).toBe('bad');
  });
});
