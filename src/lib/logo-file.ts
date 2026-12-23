/**
 * A picture file as a title-block logo: small enough to live in the drawing,
 * sharp enough for print. Every kind the browser can show becomes a PNG or a
 * JPEG, so nothing that can carry a script ends up in a file.
 */

import { LOGO_MAX_CHARS, type TitleBlockLogo } from '../model/sheet';

/** 300 dpi on the 36 mm the logo has at most, and a little more. */
const MAX_PX = 480;
const MAX_FILE = 20 * 1024 * 1024;

/** Or why not: `large` is a file over 20 MB, `bad` one that is no picture the
 *  browser can read. */
export async function logoFromFile(file: Blob): Promise<TitleBlockLogo | 'large' | 'bad'> {
  if (file.size > MAX_FILE) return 'large';
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG without a size of its own reads as 0.
    const [nw, nh] = [img.naturalWidth || MAX_PX, img.naturalHeight || MAX_PX];
    const vector = file.type === 'image/svg+xml';
    for (const share of [1, 0.7, 0.5, 0.35]) {
      const f = Math.min(vector ? Infinity : 1, MAX_PX / Math.max(nw, nh)) * share;
      const [w, h] = [Math.max(1, Math.round(nw * f)), Math.max(1, Math.round(nh * f))];
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return 'bad';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      const png = canvas.toDataURL('image/png');
      if (png.length <= LOGO_MAX_CHARS) return { src: png, w, h };
      // A photograph: JPEG has no transparency, so on the white of the paper.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      const jpeg = canvas.toDataURL('image/jpeg', 0.88);
      if (jpeg.length <= LOGO_MAX_CHARS) return { src: jpeg, w, h };
    }
    return 'bad';
  } catch {
    return 'bad';
  } finally {
    URL.revokeObjectURL(url);
  }
}
