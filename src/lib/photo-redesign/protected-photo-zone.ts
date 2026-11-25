import sharp from "sharp";
import type { PhotoZone } from "./photo-zone.ts";
import { zoneMaskRect } from "./photo-mask.ts";

/** A product's explicit destination takes precedence over the shared selection. */
export function effectivePhotoZones(zone: PhotoZone | undefined, products: Array<{ zone?: PhotoZone }>): PhotoZone[] {
  const targets = products.length ? products.map(product => product.zone ?? zone) : [zone];
  if (targets.some(Boolean) && targets.some(target => !target)) throw new Error("Définissez une destination pour chaque produit avant de générer.");
  return targets.filter((target): target is PhotoZone => !!target).filter((target, index, all) => all.findIndex(other => other.x === target.x && other.y === target.y && other.width === target.width && other.height === target.height) === index);
}

function bytes(image: string): Buffer {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(image);
  if (!match) throw new Error("Photo illisible. Réimportez l’image originale.");
  return Buffer.from(match[1], "base64");
}

export async function prepareProtectedPhoto(photo: string, zones: PhotoZone[]) {
  const { data, info } = await sharp(bytes(photo), { limitInputPixels: 16_777_216 }).rotate().toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  return { data, width, height, rects: zones.map(zone => zoneMaskRect(zone, width, height)) };
}

/** Only pixels inside the selected rectangles may change. Lossless encoding is essential:
 * JPEG would modify the protected pixels again through compression. No inferred repositioning. */
export async function compositeProtectedPhoto(source: Awaited<ReturnType<typeof prepareProtectedPhoto>>, generated: string): Promise<string> {
  const decoded = sharp(bytes(generated), { limitInputPixels: 16_777_216 }).rotate().toColourspace("srgb").removeAlpha();
  const meta = await decoded.metadata();
  const size = meta.autoOrient;
  if (!size?.width || !size?.height || Math.abs(size.width / size.height / (source.width / source.height) - 1) > 0.02) {
    throw new Error("L’IA a modifié le cadrage de la photo. Résultat rejeté : revenez à l’original avant de réessayer. Aucun crédit Real3DRender débité.");
  }
  const output = await decoded.resize(source.width, source.height, { fit: "fill" }).raw().toBuffer();
  const protectedPixels = Buffer.from(source.data);
  // Feather widths are 0–3 pixels. Twelve levels represent their 1, 1/2, 1/3 and
  // 1/4 weights exactly; retain the strongest coverage where selections overlap.
  const coverage = new Uint8Array(source.width * source.height);
  let changed = 0, total = 0;
  for (const rect of source.rects) {
    const feather = Math.min(3, Math.floor(Math.min(rect.width, rect.height) / 8));
    for (let y = 0; y < rect.height; y++) for (let x = 0; x < rect.width; x++) {
      const pixel = (rect.y + y) * source.width + rect.x + x, offset = pixel * 3;
      const weight = feather ? Math.min(12, (Math.min(x, y, rect.width - 1 - x, rect.height - 1 - y) + 1) * 12 / (feather + 1)) : 12;
      if (coverage[pixel] >= weight) continue;
      const firstVisit = coverage[pixel] === 0, alpha = weight / 12;
      coverage[pixel] = weight;
      let difference = 0;
      for (let channel = 0; channel < 3; channel++) {
        difference += Math.abs(output[offset + channel] - source.data[offset + channel]);
        protectedPixels[offset + channel] = Math.round(source.data[offset + channel] * (1 - alpha) + output[offset + channel] * alpha);
      }
      if (firstVisit) { if (difference > 36) changed++; total++; }
    }
  }
  if (!total || changed / total < 0.005) throw new Error("L’IA n’a pas modifié la zone choisie. Résultat rejeté ; aucun crédit Real3DRender débité.");
  const result = await sharp(protectedPixels, { raw: { width: source.width, height: source.height, channels: 3 } }).webp({ lossless: true }).toBuffer();
  return `data:image/webp;base64,${result.toString("base64")}`;
}
