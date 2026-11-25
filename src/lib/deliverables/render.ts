import { join, sep } from 'node:path';
import { DeliverableError } from './model.ts';
/** The standard PDF fonts must be available to PDF.js, otherwise PNG exports silently lose text. */
export async function renderDeliverablePage(bytes: Buffer, pageNumber: number, scale = 2): Promise<Uint8Array> {
  const { createCanvas } = await import('@napi-rs/canvas');
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = pdfjs.getDocument({ data: Uint8Array.from(bytes), standardFontDataUrl: join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + sep, useSystemFonts: false, disableFontFace: true });
  const pdf = await loading.promise;
  try {
    if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.numPages) throw new DeliverableError('Page invalide.');
    const page = await pdf.getPage(pageNumber), viewport = page.getViewport({ scale });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    await page.render({ canvas: null, canvasContext: canvas.getContext('2d') as never, viewport }).promise;
    return Uint8Array.from(canvas.toBuffer('image/png'));
  } finally { await loading.destroy(); }
}
