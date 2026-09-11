import sharp from "sharp";
import { createHash } from "node:crypto";
import type { PhotoProductReference } from "./types.ts";
import type { PhotoZone } from "./photo-zone.ts";
import { isValidPhotoZone } from "./photo-zone.ts";
import { zoneMaskRect } from "./photo-mask.ts";

const bytes = (uri: string) => {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(uri);
  if (!match) throw new Error("Image produit ou photo invalide.");
  return Buffer.from(match[1], "base64");
};
const image = (buffer: Buffer) => sharp(buffer, { limitInputPixels: 16_777_216 }).toColourspace("srgb");
export interface ProductIntegrationProof {
  modelUrl: string;
  rgbSha256: string;
  silhouetteSha256: string;
  placement: { x: number; y: number; width: number; height: number };
  method: "immutable-model-rgb";
}
interface Layer { rgb: Buffer; rect: ProductIntegrationProof["placement"]; zone: ProductIntegrationProof["placement"]; proof: ProductIntegrationProof }
export interface PreparedProductIntegration { original: Buffer; width: number; height: number; layers: Layer[] }

/** Preflight before payment: decode the actual rendered alpha and verify the supplied silhouette.
 * Placement preserves projected proportions and anchors the product to the bottom of its zone. */
export async function prepareProductIntegration(photo: string, products: PhotoProductReference[], zone?: PhotoZone): Promise<PreparedProductIntegration | null> {
  const models = products.filter(p => p.glb);
  if (!models.length) return null;
  const original = bytes(photo), meta = await image(original).metadata();
  if (!meta.width || !meta.height) throw new Error("Photo source illisible.");
  const layers: Layer[] = [];
  for (const product of models) {
    const target = product.zone ?? zone;
    if (!target || !isValidPhotoZone(target)) throw new Error("Sélectionnez une zone de destination pour chaque produit 3D avant de générer.");
    const zoneRect = zoneMaskRect(target, meta.width, meta.height);
    if (layers.some(l => l.zone.x < zoneRect.x + zoneRect.width && l.zone.x + l.zone.width > zoneRect.x && l.zone.y < zoneRect.y + zoneRect.height && l.zone.y + l.zone.height > zoneRect.y)) throw new Error("Attribuez des zones distinctes aux produits 3D pour préserver leur placement.");
    const glb = product.glb!, rgbBytes = bytes(glb.rgb), maskBytes = bytes(glb.silhouette);
    const rgb = await image(rgbBytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const mask = await image(maskBytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (rgb.info.width !== mask.info.width || rgb.info.height !== mask.info.height) throw new Error("La silhouette ne correspond pas au rendu 3D.");
    let minX = rgb.info.width, minY = rgb.info.height, maxX = -1, maxY = -1, transparent = false;
    for (let y = 0; y < rgb.info.height; y++) for (let x = 0; x < rgb.info.width; x++) {
      const i = (y * rgb.info.width + x) * 4, alpha = rgb.data[i + 3];
      if ([0, 1, 2].some(c => Math.abs(mask.data[i + c] - alpha) > 1)) throw new Error("La silhouette ne correspond pas aux pixels du modèle 3D.");
      if (alpha === 0) transparent = true;
      if (alpha > 0) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    }
    if (maxX < minX || !transparent) throw new Error("Le rendu 3D doit contenir un produit détouré sur fond transparent.");
    const crop = { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
    const scale = Math.min(zoneRect.width / crop.width, zoneRect.height / crop.height);
    const width = Math.max(1, Math.round(crop.width * scale)), height = Math.max(1, Math.round(crop.height * scale));
    const rect = { x: zoneRect.x + Math.floor((zoneRect.width - width) / 2), y: zoneRect.y + zoneRect.height - height, width, height };
    const plate = await image(rgbBytes).extract(crop).resize(width, height).png().toBuffer();
    layers.push({ rgb: plate, rect, zone: zoneRect, proof: { modelUrl: glb.modelUrl, rgbSha256: createHash("sha256").update(rgbBytes).digest("hex"), silhouetteSha256: createHash("sha256").update(maskBytes).digest("hex"), placement: rect, method: "immutable-model-rgb" } });
  }
  return { original, width: meta.width, height: meta.height, layers };
}

/** The provider sees the real model already positioned, so it can harmonise its surroundings
 * without inventing another placement. The edit guide protects the actual product pixels. */
export async function buildProductPlacementReference(prepared: PreparedProductIntegration, masked = false): Promise<string> {
  const overlays = masked ? prepared.layers.map(l => ({ input: { create: { width: l.zone.width, height: l.zone.height, channels: 4 as const, background: "#ff00ff" } }, left: l.zone.x, top: l.zone.y })) : [];
  const base = await image(prepared.original).composite(overlays).png().toBuffer();
  const placed = await image(base).composite(prepared.layers.map(l => ({ input: l.rgb, left: l.rect.x, top: l.rect.y }))).png().toBuffer();
  // Provider references are bounded; the final plate is still composited at source resolution.
  const reference = await image(placed).resize({ width: 1536, height: 1536, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 95 }).toBuffer();
  return `data:image/jpeg;base64,${reference.toString("base64")}`;
}

/** The provider may adjust the surroundings. Model pixels are composited last; the original
 * photo is retained outside selected zones, with a gradual blend inside their borders. */
export async function integrateProductLayers(prepared: PreparedProductIntegration, generatedBackground: string): Promise<string> {
  const generated = bytes(generatedBackground), meta = await image(generated).metadata();
  const { width, height } = prepared;
  if (!meta.width || !meta.height || Math.abs(meta.width / meta.height / (width / height) - 1) > 0.01) throw new Error("Le cadrage de la photo a été modifié par cette IA. Résultat rejeté.");
  const background = await image(generated).resize(width, height).png().toBuffer();
  const patches = [];
  for (const layer of prepared.layers) {
    const z = layer.zone;
    const patch = await image(background).extract({ left: z.x, top: z.y, width: z.width, height: z.height }).ensureAlpha().raw().toBuffer();
    const feather = Math.max(1, Math.min(Math.min(width, height) / 100, Math.min(z.width, z.height) / 8));
    for (let y = 0; y < z.height; y++) for (let x = 0; x < z.width; x++) {
      const distance = Math.min(x, y, z.width - 1 - x, z.height - 1 - y);
      patch[(y * z.width + x) * 4 + 3] = Math.round(255 * Math.min(1, distance / feather));
    }
    patches.push({ input: await sharp(patch, { raw: { width: z.width, height: z.height, channels: 4 } }).png().toBuffer(), left: z.x, top: z.y });
  }
  const restored = await image(prepared.original).composite(patches).png().toBuffer();
  const final = await image(restored).composite(prepared.layers.map(l => ({ input: l.rgb, left: l.rect.x, top: l.rect.y }))).webp({ lossless: true, effort: 2 }).toBuffer();
  return `data:image/webp;base64,${final.toString("base64")}`;
}
