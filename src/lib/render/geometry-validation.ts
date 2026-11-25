import { findSeasonPreset } from "../3d/season-catalog.ts";
import { findStagingPreset } from "./staging-catalog.ts";
import sharp from "sharp";
import { GUIDE_CLASSES, validGeometryGuides } from "./geometry-lock.ts";
import type { ImageRenderInput } from "./types.ts";

export interface GeometryComparison {
  status: "rejected" | "unverified";
  reason: string;
  width: number;
  height: number;
  tolerancePixels: number;
  perspective: { aspectRatioError: number; cameraPoseVerified: false };
  groups: Array<{ name: string; samples: number; unmeasurableSamples?: number; missingFraction: number; meanDistancePixels: number }>;
  overlay?: string;
}
const imageBytes = (image: string) => {
  if (!/^data:image\/(png|jpeg);base64,/.test(image) || image.length > 24 * 1024 * 1024) throw new Error("RENDER_INVALID_INPUT");
  return Buffer.from(image.slice(image.indexOf(",") + 1), "base64");
};
async function raster(image: string, width: number, height: number, labels = false) {
  return sharp(imageBytes(image), { limitInputPixels: 20_000_000 }).flatten({ background: "#000000" }).resize(width, height, { fit: "fill", kernel: labels ? "nearest" : "lanczos3" }).removeAlpha().toColourspace("srgb").raw().toBuffer();
}
/** Decode and verify actual guide sizes before any paid call. */
export async function validateGeometrySource(input: ImageRenderInput): Promise<void> {
  if (!validGeometryGuides(input.geometryGuides)) throw new Error("RENDER_INVALID_INPUT");
  const g = input.geometryGuides;
  const camera = input.snapshot?.camera;
  if (!camera || !Number.isFinite(camera.fov) || camera.fov <= 0 || camera.fov >= 180
    || ![camera.position, camera.target].every(p => p && [p.x, p.y, p.z].every(Number.isFinite))) throw new Error("RENDER_INVALID_INPUT");
  const world=g.camera.world, projection=g.camera.projection;
  const position=[camera.position.x,camera.position.y,camera.position.z];
  const direction=[camera.target.x-camera.position.x,camera.target.y-camera.position.y,camera.target.z-camera.position.z];
  const distance=Math.hypot(...direction), basis=Math.hypot(world[8],world[9],world[10]);
  const alignment=distance>0&&basis>0?direction.reduce((sum,v,i)=>sum-v*world[8+i],0)/(distance*basis):0;
  const effectiveFov=2*Math.atan(1/projection[5])*180/Math.PI;
  if(position.some((v,i)=>Math.abs(v-world[12+i])>1e-4) || alignment<.9999 || Math.abs(effectiveFov-camera.fov)>.01
    || Math.abs(projection[5]/projection[0]-g.width/g.height)>.01) throw new Error("RENDER_INVALID_INPUT");
  const source = await sharp(imageBytes(input.referenceImage), { limitInputPixels: 20_000_000 }).metadata();
  if (!source.width || !source.height || Math.abs(source.width / source.height - g.width / g.height) > 0.01) throw new Error("RENDER_INVALID_INPUT");
  for (const image of [g.depth, g.normal, g.segmentation]) {
    const m = await sharp(imageBytes(image), { limitInputPixels: 3_000_000 }).metadata();
    if (m.width !== g.width || m.height !== g.height) throw new Error("RENDER_INVALID_INPUT");
  }
}

/** Admission check, not a promise of fidelity. At the contour comparison's 512 px scale,
 * a building smaller than 128 px leaves too little detail for an architectural render.
 * Object-only renders have no architectural labels and keep their existing workflow. */
export async function inspectRenderFraming(input: ImageRenderInput): Promise<{ tooSmall: boolean; buildingPixels: number; minimumPixels: number }> {
  const guides = input.geometryGuides!;
  const scale = Math.min(1, 512 / Math.max(guides.width, guides.height));
  const width = Math.round(guides.width * scale), height = Math.round(guides.height * scale);
  const labels = await raster(guides.segmentation, width, height, true);
  const building = [GUIDE_CLASSES.building, GUIDE_CLASSES.upper, GUIDE_CLASSES.opening, GUIDE_CLASSES.roof, GUIDE_CLASSES.stairs] as number[];
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!building.includes(labels[(y * width + x) * 3])) continue;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  const buildingPixels = maxX < 0 ? 0 : Math.max(maxX - minX + 1, maxY - minY + 1);
  const minimumPixels = Math.min(128, Math.max(width, height) / 4);
  return { tooSmall: buildingPixels > 0 && buildingPixels < minimumPixels, buildingPixels, minimumPixels };
}
function gradients(rgb: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  const luma = (i: number) => (rgb[i * 3] * 0.2126 + rgb[i * 3 + 1] * 0.7152 + rgb[i * 3 + 2] * 0.0722);
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    out[i] = Math.hypot(luma(i + 1) - luma(i - 1), luma(i + width) - luma(i - width));
  }
  return out;
}
// Compare only contours that are actually observable in the RGB source. A segmentation
// boundary between equally lit faces is not evidence that the generated image lost a wall.
function edgeDistance(edges: Float32Array, width: number, height: number, x: number, y: number): number {
  let distance = 9;
  for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
    const xx = x + dx, yy = y + dy;
    if (xx >= 0 && xx < width && yy >= 0 && yy < height && edges[yy * width + xx] >= 24) {
      distance = Math.min(distance, Math.hypot(dx, dy));
    }
  }
  return distance;
}
/** UN MODÈLE D'IMAGE NE CHOISIT PAS SES DIMENSIONS.
 *  Il produit dans une échelle FERMÉE de formats (1024×1024, 1280×800, 1536×864…), tandis que la
 *  capture Studio porte le ratio EXACT du cadrage de l'utilisateur. Les deux ne coïncident donc
 *  jamais, et la proposition revient étirée de quelques pour cent. Mesuré sur un appel réel :
 *  source 1,571 (512 × 326), proposition 1280 × 800 (1,600) — un rendu payé, puis jeté, alors que
 *  ses contours concordaient (15,7 % d'écarts pour un seuil de 20 %).
 *
 *  Cet étirement-là est une déformation RÉELLE de l'architecture, mais il est RÉPARABLE : remettre
 *  l'image au ratio de la source restitue exactement les proportions du cadrage demandé. C'est donc
 *  ce qu'on fait, au lieu de refuser. Ce qui n'est PAS réparable ainsi — un recadrage, des bandes
 *  noires, un autre point de vue — ne l'est pas davantage après correction : la comparaison de
 *  contours, elle, le voit et le refuse sur la mesure, pas sur le format. */
export async function matchSourceFraming(input: ImageRenderInput, generated: string): Promise<{ image: string; aspectRatioError: number }> {
  const guides = input.geometryGuides;
  const sourceRatio = guides ? guides.width / guides.height : input.width / input.height;
  const bytes = imageBytes(generated);
  const meta = await sharp(bytes, { limitInputPixels: 20_000_000 }).metadata();
  if (!meta.width || !meta.height || !Number.isFinite(sourceRatio) || sourceRatio <= 0) return { image: generated, aspectRatioError: 1 };
  const aspectRatioError = Math.abs(meta.width / meta.height - sourceRatio);
  // Sous un demi-pour-cent, redimensionner ne corrigerait rien et coûterait une passe de rééchan-
  // tillonnage : l'image part telle que le fournisseur l'a rendue.
  if (aspectRatioError / sourceRatio <= 0.005) return { image: generated, aspectRatioError };
  // La définition est conservée : on garde le plus grand côté et on recalcule l'autre.
  const [width, height] = meta.width >= meta.height
    ? [meta.width, Math.max(1, Math.round(meta.width / sourceRatio))]
    : [Math.max(1, Math.round(meta.height * sourceRatio)), meta.height];
  const png = await sharp(bytes, { limitInputPixels: 20_000_000 }).resize(width, height, { fit: "fill", kernel: "lanczos3" }).png().toBuffer();
  return { image: `data:image/png;base64,${png.toString("base64")}`, aspectRatioError };
}

/** This is a rejection screen, NOT a semantic proof of architectural fidelity.
 * Contours can coincide with texture or shadows. Passing the screen must never promote a
 * candidate to a successful final render; retain an explicit unverified state. */
export async function compareRenderGeometry(input: ImageRenderInput, generated: string, sourceAspectRatioError?: number): Promise<GeometryComparison> {
  const g = input.geometryGuides!;
  const scale = Math.min(1, 512 / Math.max(g.width, g.height));
  const width = Math.round(g.width * scale), height = Math.round(g.height * scale), tolerancePixels = 2;
  const meta = await sharp(imageBytes(generated), { limitInputPixels: 20_000_000 }).metadata();
  const aspectRatioError = sourceAspectRatioError ?? (meta.width && meta.height ? Math.abs(meta.width / meta.height - g.width / g.height) : 1);
  const perspective = { aspectRatioError, cameraPoseVerified: false as const };
  if (!meta.width || !meta.height) return { status: "rejected", reason: "Le ratio du cadrage a changé.", width, height, tolerancePixels, perspective, groups: [] };
  const [source, result, segmentation] = await Promise.all([raster(input.referenceImage, width, height), raster(generated, width, height), raster(g.segmentation, width, height, true)]);
  const edges = gradients(result, width, height);
  const sourceEdges = gradients(source, width, height);
  const overlay = Buffer.alloc(width * height * 3);
  for (let i = 0; i < overlay.length; i++) overlay[i] = Math.round((source[i] + result[i]) / 2);
  const groups: GeometryComparison["groups"] = [];
  const seasonalVegetation = !!(input.snapshot.season && findSeasonPreset(input.snapshot.season.id));
  const changingVegetation = !!findStagingPreset(input.stagingId) || seasonalVegetation;
  const categories: Record<string, number[]> = {
    silhouette: [GUIDE_CLASSES.building, GUIDE_CLASSES.upper, GUIDE_CLASSES.opening, GUIDE_CLASSES.stairs, GUIDE_CLASSES.roof],
    ...Object.fromEntries(Object.entries(GUIDE_CLASSES).filter(([name]) => !changingVegetation || name !== "vegetation").map(([name, id]) => [name, [id]])),
  };
  for (const [name, ids] of Object.entries(categories)) {
    let samples = 0, missing = 0, distanceSum = 0, unmeasurableSamples = 0;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      if (!ids.includes(segmentation[i * 3]) || [i - 1, i + 1, i - width, i + width].every(j => ids.includes(segmentation[j * 3]))) continue;
      if (edgeDistance(sourceEdges, width, height, x, y) > tolerancePixels) { unmeasurableSamples++; continue; }
      samples++;
      const distance = edgeDistance(edges, width, height, x, y);
      distanceSum += distance;
      if (distance > tolerancePixels) missing++;
      overlay[i * 3] = distance > tolerancePixels ? 255 : 0;
      overlay[i * 3 + 1] = distance > tolerancePixels ? 0 : 255;
      overlay[i * 3 + 2] = distance > tolerancePixels ? 0 : 255;
    }
    groups.push({ name, samples, unmeasurableSamples, missingFraction: samples ? missing / samples : 0, meanDistancePixels: samples ? distanceSum / samples : 0 });
  }
  // Le format du fournisseur ne prouve RIEN sur l'architecture : c'est la divergence des contours
  // qui la mesure, et le cadrage a déjà été remis au ratio de la source (matchSourceFraming).
  // Le ratio ne redevient un motif de refus que lorsqu'AUCUN contour n'est mesurable : sans
  // mesure, un cadrage qui a changé reste la seule anomalie constatable, et on ne livre pas.
  const measurable = groups.filter(group => group.samples >= 12);
  const failed = measurable.length > 0 ? measurable.some(group => group.missingFraction > 0.2) : aspectRatioError > 0.01;
  const png = await sharp(overlay, { raw: { width, height, channels: 3 } }).png().toBuffer();
  return { status: failed ? "rejected" : "unverified", reason: failed && measurable.length === 0 ? "Le ratio du cadrage a changé et aucun contour n'est mesurable." : failed ? "Plus de 20 % des contours architecturaux observables dans la source divergent de plus de 2 pixels à cette résolution." : "Contours contrôlés, mais silhouette sémantique et absence de nouvelles ouvertures non démontrées.", width, height, tolerancePixels, perspective, groups, overlay: `data:image/png;base64,${png.toString("base64")}` };
}
