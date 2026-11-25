import { detectWallBands, readWallMass, type MassWall, type WallMassReading } from './raster-wall-mass.ts';

export interface FilledMasonry {
  tone: number;
  /** Source pixels, before any junction completion or opening insertion. */
  mask: Uint8Array;
  walls: MassWall[];
  reading: WallMassReading;
}

/** Some architectural sheets distinguish masonry with a uniform grey fill. Adaptive
 * binarisation removes that fill, leaving furniture and wall outlines indistinguishable.
 * Recover the documented fill separately: anti-aliased black strokes are not flat regions,
 * and a broad floor/landscape fill cannot pass the wall-band thickness/elongation checks.
 * Callers must supply a measured scale and exclude the sheet frame/title block first. */
export function readFilledMasonry(
  pixels: Uint8ClampedArray, width: number, height: number, metresPerPixel: number,
): FilledMasonry | null {
  if (!Number.isFinite(metresPerPixel) || metresPerPixel <= 0 || pixels.length !== width * height * 4) return null;
  const neutral = new Uint8Array(width * height);
  const histogram = new Uint32Array(256);
  for (let i = 0; i < neutral.length; i++) {
    const r = pixels[i * 4], g = pixels[i * 4 + 1], b = pixels[i * 4 + 2];
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 10 && r >= 100 && r <= 230) neutral[i] = Math.round((r + g + b) / 3);
  }
  // Four neighbours must share the tone. JPEG fringes around text/linework do not vote.
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x, tone = neutral[i];
    if (tone && [i - 1, i + 1, i - width, i + width].every(j => neutral[j] && Math.abs(neutral[j] - tone) <= 8)) histogram[tone]++;
  }
  let tone = 0, votes = 0;
  for (let t = 100; t <= 230; t++) {
    let count = 0;
    for (let d = -4; d <= 4; d++) count += histogram[t + d] ?? 0;
    if (count > votes) { tone = t; votes = count; }
  }
  if (votes < width * height * .001) return null;
  const mask = new Uint8Array(width * height);
  const image = new Uint8ClampedArray(pixels.length).fill(255);
  for (let i = 0; i < mask.length; i++) {
    if (neutral[i] && Math.abs(neutral[i] - tone) <= 15) {
      mask[i] = 1;
      image[i * 4] = image[i * 4 + 1] = image[i * 4 + 2] = 0;
    }
  }
  // Keep all measured bands. The largest-component heuristic loses an entire wing when a
  // wide sliding bay separates it from another wing; openings reconnect them later.
  const walls = detectWallBands(image, width, height, metresPerPixel);
  const long = walls.filter(w => Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y) >= 1);
  if (long.length < 6 || long.reduce((n, w) => n + Math.hypot(w.end.x - w.start.x, w.end.y - w.start.y), 0) < 15) return null;
  const reading = readWallMass(pixels, width, height, metresPerPixel, { masonryPixels: image });
  return { tone, mask, walls, reading };
}
