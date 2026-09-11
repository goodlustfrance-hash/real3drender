// Offline check of the original Studio frame and the already-paid A/B outputs. No AI calls.
// node --experimental-strip-types docs/evidence/sprint-final-validation/recheck.ts
import { readFile } from "node:fs/promises";
import { compareRenderGeometry, validateGeometrySource } from "../../../src/lib/render/geometry-validation.ts";
import type { ImageRenderInput } from "../../../src/lib/render/types.ts";
const root = new URL("./", import.meta.url);
const data = async (path: string, mime = "png") => `data:image/${mime};base64,${(await readFile(new URL(path, root))).toString("base64")}`;
const { camera, guides } = JSON.parse(await readFile(new URL("source-camera.json", root), "utf8"));
const source: ImageRenderInput = {
  referenceImage: await data("studio-source.jpg", "jpeg"), quality: "preview", width: guides.width, height: guides.height,
  stagingId: "garden-mediterranean",
  snapshot: { projectId: "offline", camera, levels: [], environment: null, lighting: null, season: null, visibleWalls: [], furnitureAssets: [], materials: {}, roomMaterials: {}, roof: null, exterior: [] },
  geometryGuides: { ...guides, depth: await data("studio-depth.png"), normal: await data("studio-normal.png"), segmentation: await data("studio-segmentation.png") },
};
await validateGeometrySource(source);
for (const name of ["source", "A", "B"]) {
  const comparison = await compareRenderGeometry(source, name === "source" ? source.referenceImage : await data(`../functional-glb-sprint/${name}-result.png`));
  console.log(JSON.stringify({ name, status: comparison.status, reason: comparison.reason, groups: comparison.groups }));
}
