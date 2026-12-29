/** @vitest-environment jsdom
 *
 * A drawing too large for one picture comes out smaller instead of not at all.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { compile } from '../../src/compiler';
import { downloadPng, pngScale } from '../../src/lib/export-image';
import { setFileSaver } from '../../src/lib/file-saver';

const model = compile({ version: '1', elements: [{ id: 'a', kind: 'load' }], layout: { a: { at: [0, 0] } } });
let size = [1000, 500];
/** What this browser can draw. */
let most = Infinity;
const made: number[][] = [];
const saved = vi.fn();

beforeEach(() => {
  made.length = 0;
  saved.mockClear();
  setFileSaver(saved);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
  vi.stubGlobal('Image', class {
    onload = () => {};
    get naturalWidth() { return size[0]; }
    get naturalHeight() { return size[1]; }
    set src(_: string) { queueMicrotask(() => this.onload()); }
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    made.push([this.width, this.height]);
    const drawn = this.width * this.height <= most;
    return { fillRect() {}, clearRect() {}, drawImage() {}, getImageData: () => ({ data: [0, 0, 0, drawn ? 255 : 0] }) } as never;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
});
afterEach(() => {
  setFileSaver(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('an ordinary drawing has two pixels per unit', async () => {
  [size, most] = [[1000, 500], Infinity];
  expect(await downloadPng(model, 'a.png')).toEqual({ scale: 2, smaller: false });
  expect(made).toEqual([[2000, 1000]]);
  expect(saved).toHaveBeenCalledTimes(1);
});
it('twenty sheets in a row are made smaller, and that is said', async () => {
  [size, most] = [[80000, 800], Infinity];
  const { scale, smaller } = await downloadPng(model, 'a.png');
  expect(smaller).toBe(true);
  expect(scale).toBeCloseTo(32767 / 80000);
  expect(saved).toHaveBeenCalledTimes(1);
});
it('and smaller again where the browser gives an empty picture', async () => {
  [size, most] = [[10000, 10000], 17e6];
  expect((await downloadPng(model, 'a.png')).scale).toBeCloseTo(pngScale(10000, 10000, 2, [8192, 16.7e6]));
  expect(made).toHaveLength(3);
});
it('fails by name when there is no picture at all', async () => {
  [size, most] = [[10000, 10000], 0];
  await expect(downloadPng(model, 'a.png')).rejects.toMatchObject({ name: 'PictureTooLarge' });
  expect(saved).not.toHaveBeenCalled();
});
