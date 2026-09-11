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
  const source = await sharp(imageBytes(input.referenceImage), { limitInputPixels: 20_000_000 }).metadata();
  if (!source.width || !source.height || Math.abs(source.width / source.height - g.width / g.height) > 0.01) throw new Error("RENDER_INVALID_INPUT");
  for (const image of [g.depth, g.normal, g.segmentation]) {
    const m = await sharp(imageBytes(image), { limitInputPixels: 3_000_000 }).metadata();
    if (m.width !== g.width || m.height !== g.height) throw new Error("RENDER_INVALID_INPUT");
  }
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
/** This is a rejection screen, NOT a semantic proof of architectural fidelity.
 * Contours can coincide with texture or shadows. Passing the screen must never promote a
 * candidate to a successful final render; retain an explicit unverified state. */
export async function compareRenderGeometry(input: ImageRenderInput, generated: string): Promise<GeometryComparison> {
  const g = input.geometryGuides!;
  const scale = Math.min(1, 512 / Math.max(g.width, g.height));
  const width = Math.round(g.width * scale), height = Math.round(g.height * scale), tolerancePixels = 2;
  const meta = await sharp(imageBytes(generated), { limitInputPixels: 20_000_000 }).metadata();
  const aspectRatioError = meta.width && meta.height ? Math.abs(meta.width / meta.height - g.width / g.height) : 1;
  const perspective = { aspectRatioError, cameraPoseVerified: false as const };
  if (!meta.width || !meta.height) return { status: "rejected", reason: "Le ratio du cadrage a changé.", width, height, tolerancePixels, perspective, groups: [] };
  const [source, result, segmentation] = await Promise.all([raster(input.referenceImage, width, height), raster(generated, width, height), raster(g.segmentation, width, height, true)]);
  const edges = gradients(result, width, height);
  const sourceEdges = gradients(source, width, height);
  const overlay = Buffer.alloc(width * height * 3);
  for (let i = 0; i < overlay.length; i++) overlay[i] = Math.round((source[i] + result[i]) / 2);
  const groups: GeometryComparison["groups"] = [];
  const categories: Record<string, number[]> = {
    silhouette: [GUIDE_CLASSES.building, GUIDE_CLASSES.upper, GUIDE_CLASSES.opening, GUIDE_CLASSES.stairs, GUIDE_CLASSES.roof],
    ...Object.fromEntries(Object.entries(GUIDE_CLASSES).filter(([name]) => !input.stagingId || name !== "vegetation").map(([name, id]) => [name, [id]])),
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
  const failed = aspectRatioError > 0.01 || groups.some(group => group.samples >= 12 && group.missingFraction > 0.2);
  const png = await sharp(overlay, { raw: { width, height, channels: 3 } }).png().toBuffer();
  return { status: failed ? "rejected" : "unverified", reason: aspectRatioError > 0.01 ? "Le ratio du cadrage a changé." : failed ? "Plus de 20 % des contours architecturaux observables dans la source divergent de plus de 2 pixels à cette résolution." : "Contours contrôlés, mais silhouette sémantique et absence de nouvelles ouvertures non démontrées.", width, height, tolerancePixels, perspective, groups, overlay: `data:image/png;base64,${png.toString("base64")}` };
}
