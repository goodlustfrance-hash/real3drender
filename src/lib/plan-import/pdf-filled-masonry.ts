import { renderPdfPage } from '../projects/pdf-pages.ts';
import { extractPdfRasterPage, type RasterPage } from './pdf-raster-extract.ts';
import { drawingPixels } from './raster-sheet-layout.ts';
import { readRasterColourJoinery } from './raster-colour-joinery.ts';
import { readFilledMasonry, type FilledMasonry } from './raster-filled-masonry.ts';
import { registerRasterSymbols, type RasterRegistration } from './raster-symbol-registration.ts';

/** Check the two faces of the recovered masonry against the original architectural drawing.
 * Matching reference windows alone must not import walls from a different revision. */
export function masonryFaceSupport(
  fill: FilledMasonry, original: Uint8ClampedArray, width: number, height: number, metresPerPixel: number,
): number {
  const reach = Math.max(2, Math.min(5, Math.ceil(.06 / metresPerPixel)));
  const ink = (x: number, y: number) => {
    for (let yy = Math.max(0, Math.round(y) - reach); yy <= Math.min(height - 1, Math.round(y) + reach); yy++) {
      for (let xx = Math.max(0, Math.round(x) - reach); xx <= Math.min(width - 1, Math.round(x) + reach); xx++) {
        const i = (yy * width + xx) * 4;
        if (Math.max(original[i], original[i + 1], original[i + 2]) < 185) return true;
      }
    }
    return false;
  };
  let hits = 0, total = 0;
  for (const wall of fill.walls) {
    const ax = wall.start.x / metresPerPixel, ay = wall.start.y / metresPerPixel;
    const dx = (wall.end.x - wall.start.x) / metresPerPixel, dy = (wall.end.y - wall.start.y) / metresPerPixel;
    const length = Math.hypot(dx, dy), half = wall.thickness / metresPerPixel / 2;
    for (let s = 5; s < length - 5; s += 8) for (const sign of [-1, 1]) {
      total++;
      if (ink(ax + dx / length * s - dy / length * half * sign, ay + dy / length * s + dx / length * half * sign)) hits++;
    }
  }
  return total ? hits / total : 0;
}

/** Read-only, local companion-page recovery. Requires an independently supplied metric scale.
 * The floor plan remains the primary source. No candidate is returned without a distributed
 * symbol registration and masonry-face agreement in that original drawing. */
export async function readPdfFilledMasonry(input: {
  bytes: ArrayBuffer; pageNumber: number; page: RasterPage; metresPerPoint: number; companionPageNumbers: number[];
}): Promise<{ fill: FilledMasonry; pageNumber: number; registration: RasterRegistration; faceSupport: number } | null> {
  if (Math.abs(input.page.raster.deskewDegrees ?? 0) > .05) return null;
  const { createCanvas, loadImage } = await import('@napi-rs/canvas');
  const scale = input.page.raster.scale;
  const rendered = await renderPdfPage(input.bytes, input.pageNumber, scale);
  const originalImage = await loadImage(Buffer.from(rendered.bytes));
  const width = originalImage.width, height = originalImage.height;
  const canvas = createCanvas(width, height), ctx = canvas.getContext('2d');
  ctx.drawImage(originalImage, 0, 0);
  const original = drawingPixels(ctx.getImageData(0, 0, width, height).data, width, height, scale, input.page.drawingBounds);
  const metresPerPixel = input.metresPerPoint / scale;
  const direct = readFilledMasonry(original, width, height, metresPerPixel);
  if (direct) return { fill: direct, pageNumber: input.pageNumber, registration: { scale: 1, offset: { x: 0, y: 0 }, matches: 0, rms: 0 }, faceSupport: 1 };
  const symbols = readRasterColourJoinery(original, width, height, scale);
  if (symbols.length < 4) return null;
  for (const pageNumber of [...new Set(input.companionPageNumbers)].filter(n => n !== input.pageNumber).slice(0, 8)) {
    const page = await extractPdfRasterPage(input.bytes, pageNumber);
    if (Math.abs(page.raster.deskewDegrees ?? 0) > .05) continue;
    const rendered = await renderPdfPage(input.bytes, pageNumber, scale);
    const sourceImage = await loadImage(Buffer.from(rendered.bytes));
    const sourceCanvas = createCanvas(sourceImage.width, sourceImage.height), source = sourceCanvas.getContext('2d');
    source.drawImage(sourceImage, 0, 0);
    const pixels = drawingPixels(source.getImageData(0, 0, sourceImage.width, sourceImage.height).data, sourceImage.width, sourceImage.height, scale, page.drawingBounds);
    const registration = registerRasterSymbols(symbols, readRasterColourJoinery(pixels, sourceImage.width, sourceImage.height, scale));
    if (!registration) continue;
    const imageData = source.getImageData(0, 0, sourceImage.width, sourceImage.height);
    imageData.data.set(pixels); source.putImageData(imageData, 0, 0);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(sourceCanvas, registration.offset.x * scale, registration.offset.y * scale,
      sourceImage.width * registration.scale, sourceImage.height * registration.scale);
    const aligned = drawingPixels(ctx.getImageData(0, 0, width, height).data, width, height, scale, input.page.drawingBounds);
    const fill = readFilledMasonry(aligned, width, height, metresPerPixel);
    if (!fill) continue;
    const faceSupport = masonryFaceSupport(fill, original, width, height, metresPerPixel);
    if (faceSupport >= .85) return { fill, pageNumber, registration, faceSupport };
  }
  return null;
}
