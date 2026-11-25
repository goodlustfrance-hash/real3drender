export interface PhotoPlacement { x: number; y: number; width: number; rotation: number }
export const DEFAULT_PHOTO_PLACEMENT: PhotoPlacement = {x: .5, y: .65, width: .45, rotation: 0};
export function constrainPhotoPlacement(placement: PhotoPlacement): PhotoPlacement {
  const clamp = (value: number, min: number, max: number, fallback: number) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  return {x: clamp(placement.x, 0, 1, .5), y: clamp(placement.y, 0, 1, .65), width: clamp(placement.width, .05, 1.5, .45), rotation: clamp(placement.rotation, -180, 180, 0)};
}
export function compositionRect(photo: {width: number; height: number}, product: {width: number; height: number}, value: PhotoPlacement) {
  const placement = constrainPhotoPlacement(value), width = photo.width * placement.width;
  return {x: photo.width * placement.x, y: photo.height * placement.y, width, height: width * product.height / product.width, rotation: placement.rotation * Math.PI / 180};
}
export function hitCompositionProduct(x: number, y: number, rect: ReturnType<typeof compositionRect>) {
  const dx = x - rect.x, dy = y - rect.y, c = Math.cos(-rect.rotation), s = Math.sin(-rect.rotation);
  return Math.abs(dx * c - dy * s) <= rect.width / 2 && Math.abs(dx * s + dy * c) <= rect.height / 2;
}
export function drawPhotoComposition(canvas: HTMLCanvasElement, photo: HTMLCanvasElement, product: HTMLCanvasElement | null, placement: PhotoPlacement, guides = false) {
  canvas.width = photo.width; canvas.height = photo.height;
  const context = canvas.getContext('2d'); if (!context) throw Error('Votre navigateur ne permet pas de préparer cette image.');
  context.drawImage(photo, 0, 0);
  if (!product) return;
  const rect = compositionRect(photo, product, placement);
  context.save(); context.translate(rect.x, rect.y); context.rotate(rect.rotation);
  context.drawImage(product, -rect.width / 2, -rect.height / 2, rect.width, rect.height);
  if (guides) {context.lineWidth = Math.max(2, photo.width / 500); context.strokeStyle = '#ffffff'; context.setLineDash([12, 8]); context.strokeRect(-rect.width / 2, -rect.height / 2, rect.width, rect.height);}
  context.restore();
}
export async function readPhotoImage(blob: Blob): Promise<HTMLCanvasElement> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) throw Error('Choisissez une image JPG, PNG ou WebP.');
  if (!blob.size || blob.size > 15_000_000) throw Error('Choisissez une photo de moins de 15 Mo.');
  const url = URL.createObjectURL(blob), image = new Image();
  try {
    image.src = url; await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth > 8192 || image.naturalHeight > 8192) throw Error('La photo doit mesurer au maximum 8 192 pixels par côté.');
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(image.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d'); if (!context) throw Error('Chargement de photo indisponible.');
    context.drawImage(image, 0, 0, canvas.width, canvas.height); return canvas;
  } finally {URL.revokeObjectURL(url);}
}
/** Crop only transparent margins, retaining the product and its contact shadow. */
export function cropMockupImage(source: HTMLCanvasElement): HTMLCanvasElement {
  const context = source.getContext('2d'); if (!context) throw Error('Image du produit indisponible.');
  const {data} = context.getImageData(0, 0, source.width, source.height);
  let left = source.width, top = source.height, right = -1, bottom = -1, clear = 0;
  for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) {
    if (data[(y * source.width + x) * 4 + 3] === 0) {clear++; continue;}
    left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y);
  }
  if (right < left) throw Error('Aucun produit visible dans cette image.');
  if (!clear) throw Error('Utilisez un PNG sur fond transparent pour le produit, ou créez-le depuis la vue 3D.');
  const canvas = document.createElement('canvas'); canvas.width = right - left + 1; canvas.height = bottom - top + 1;
  canvas.getContext('2d')!.drawImage(source, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
  return canvas;
}
export function photoCanvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('Export de l’image impossible.')), 'image/png'));
}
