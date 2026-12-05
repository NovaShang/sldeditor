/**
 * The replaceable file saver: every editor-side save (SVG, PNG, DXF, the JSON
 * fallback) goes through it, the default is an anchor download, and a host
 * can swap it out once.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  anchorDownload,
  getFileSaver,
  saveFile,
  setFileSaver,
  type FileSaver,
} from '../../src/lib/file-saver';
import { downloadSvg } from '../../src/lib/export-image';
import { downloadDxf } from '../../src/lib/export-dxf';
import { saveDiagram } from '../../src/lib/file-io';
import { compile } from '../../src/compiler';
import type { DiagramFile } from '../../src/model';

const DIAGRAM: DiagramFile = {
  version: '1',
  elements: [{ id: 'QF1', kind: 'breaker', name: '101' }],
  layout: { QF1: { at: [0, 0] } },
} as DiagramFile;

describe('file saver', () => {
  let createUrl: ReturnType<typeof vi.fn>;
  let revokeUrl: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    createUrl = vi.fn(() => 'blob:fake');
    revokeUrl = vi.fn();
    URL.createObjectURL = createUrl as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeUrl as unknown as typeof URL.revokeObjectURL;
  });

  afterEach(() => {
    setFileSaver(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('defaults to the anchor download', () => {
    expect(getFileSaver()).toBe(anchorDownload);
  });

  it('anchor download clicks a link with the filename and revokes later, not at once', () => {
    vi.useFakeTimers();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      expect(this.download).toBe('a.svg');
      expect(this.href).toBe('blob:fake');
    });
    anchorDownload(new Blob(['x']), 'a.svg', 'image/svg+xml');
    expect(click).toHaveBeenCalledOnce();
    expect(revokeUrl).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeUrl).toHaveBeenCalledWith('blob:fake');
  });

  it('setFileSaver replaces it and null restores the default', () => {
    const saver: FileSaver = vi.fn();
    setFileSaver(saver);
    expect(getFileSaver()).toBe(saver);
    setFileSaver(null);
    expect(getFileSaver()).toBe(anchorDownload);
  });

  it('saveFile calls the saver synchronously and waits for it', async () => {
    let done = false;
    const saver = vi.fn(async () => {
      await Promise.resolve();
      done = true;
    });
    setFileSaver(saver);
    const p = saveFile(new Blob(['x'], { type: 'text/plain;charset=utf-8' }), 'a.txt');
    // Called in the same tick, before any await: still inside a user gesture.
    expect(saver).toHaveBeenCalledOnce();
    expect(saver.mock.calls[0][2]).toBe('text/plain');
    await p;
    expect(done).toBe(true);
  });

  it('saveFile propagates a saver failure', async () => {
    setFileSaver(() => Promise.reject(new Error('nope')));
    await expect(saveFile(new Blob(['x']), 'a.bin')).rejects.toThrow('nope');
  });

  it('downloadSvg goes through the saver, inside the call', () => {
    const saver = vi.fn();
    setFileSaver(saver);
    void downloadSvg(compile(DIAGRAM), 'd.svg');
    expect(saver).toHaveBeenCalledOnce();
    const [blob, name, mime] = saver.mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(name).toBe('d.svg');
    expect(mime).toBe('image/svg+xml');
  });

  it('downloadDxf goes through the saver', async () => {
    const saver = vi.fn();
    setFileSaver(saver);
    await downloadDxf(compile(DIAGRAM), 'd.dxf');
    expect(saver).toHaveBeenCalledOnce();
    expect(saver.mock.calls[0][1]).toBe('d.dxf');
    expect(saver.mock.calls[0][2]).toBe('application/dxf');
  });

  it('saveDiagram falls back to the saver without the File System Access API', async () => {
    const saver = vi.fn();
    setFileSaver(saver);
    const session = await saveDiagram(DIAGRAM, { name: 'plant.json' });
    expect(saver).toHaveBeenCalledOnce();
    const [blob, name, mime] = saver.mock.calls[0];
    expect(name).toBe('plant.json');
    expect(mime).toBe('application/json');
    expect(JSON.parse(await (blob as Blob).text()).elements[0].id).toBe('QF1');
    expect(session).toEqual({ name: 'plant.json' });
  });
});
