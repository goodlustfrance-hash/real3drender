// LE CONTRÔLE D'ARCHITECTURE JUGE LA GÉOMÉTRIE, PAS L'APPARENCE.
//
// Constaté en production sur le projet Nighty Nine (rendu « Jardin contemporain », vue
// axonométrique) : les deux propositions rejetées avaient réellement changé le point de vue —
// caméra abaissée, pignon déplacé, baies inventées. Le rejet était juste. Ce test fixe les deux
// moitiés de cette règle, pour qu'aucun réglage futur ne fasse passer une architecture déformée ni
// rejeter une architecture intacte dont seules la matière, la lumière et le décor ont changé.
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { PerspectiveCamera } from "three";
import { compareRenderGeometry, matchSourceFraming } from "../src/lib/render/geometry-validation.ts";
import { GUIDE_CLASSES } from "../src/lib/render/geometry-lock.ts";
import type { ImageRenderInput } from "../src/lib/render/types.ts";

const W = 1024, H = 538;
const uri = (buffer: Buffer) => `data:image/png;base64,${buffer.toString("base64")}`;
const label = (id: number) => `#${id.toString(16).padStart(2, "0")}0000`;

interface House { dx?: number; ridge?: number; gable?: "right" | "left" }
/** Une maison : façade, toiture à deux pans, deux fenêtres et une porte. `labels` dessine la
 *  segmentation (classe dans le canal rouge), sinon une image RGB dans la palette donnée. */
function house({ dx = 0, ridge = 190, gable = "right" }: House, palette: { sky: string; ground: string; wall: string; roof: string; opening: string } | "labels") {
  const L = palette === "labels";
  const c = L ? { sky: "#000000", ground: "#000000", wall: label(GUIDE_CLASSES.building), roof: label(GUIDE_CLASSES.roof), opening: label(GUIDE_CLASSES.opening) } : palette;
  const x0 = 300 + dx, x1 = 760 + dx, eave = 270, base = 430, peak = gable === "right" ? x1 - 60 : x0 + 60;
  return `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" ${L ? 'shape-rendering="crispEdges"' : ""}>
    <rect width="${W}" height="${base}" fill="${c.sky}"/><rect y="${base}" width="${W}" height="${H - base}" fill="${c.ground}"/>
    <rect x="${x0}" y="${eave}" width="${x1 - x0}" height="${base - eave}" fill="${c.wall}"/>
    <polygon points="${x0 - 20},${eave} ${x1 + 20},${eave} ${peak},${ridge}" fill="${c.roof}"/>
    <rect x="${x0 + 60}" y="${eave + 50}" width="70" height="60" fill="${c.opening}"/>
    <rect x="${x1 - 150}" y="${eave + 50}" width="70" height="60" fill="${c.opening}"/>
    <rect x="${(x0 + x1) / 2 - 35}" y="${eave + 60}" width="70" height="${base - eave - 60}" fill="${c.opening}"/>
  </svg>`;
}
const STUDIO = { sky: "#dfe1e4", ground: "#cfd3d6", wall: "#9fb3a6", roof: "#bfcdc3", opening: "#6f7f75" };
const PHOTO = { sky: "#b9d3ea", ground: "#4f8a3c", wall: "#f4f1ec", roof: "#8a8f96", opening: "#2b2f33" };
const png = (svg: string) => sharp(Buffer.from(svg)).png().toBuffer();

async function source(): Promise<ImageRenderInput> {
  const rgb = uri(await png(house({}, STUDIO))), segmentation = uri(await png(house({}, "labels")));
  const camera = new PerspectiveCamera(38, W / H, 0.1, 200);
 camera.position.set(36,12,32);camera.lookAt(15,2,9);camera.updateMatrixWorld(true);
  return {
    referenceImage: rgb, quality: "preview", width: W, height: H, stagingId: "garden-contemporary",
    snapshot: { projectId: "p", camera: { id: "axonometric", name: "Vue actuelle du Studio", position: { x: 36, y: 12, z: 32 }, target: { x: 15, y: 2, z: 9 }, fov: 38 }, levels: [], environment: null, lighting: null, season: null, visibleWalls: [], materials: {}, roomMaterials: {}, furnitureAssets: [], roof: null, exterior: [] },
    geometryGuides: { version: 1, width: W, height: H, depth: rgb, normal: rgb, segmentation, camera: { projection: camera.projectionMatrix.toArray(), world: camera.matrixWorld.toArray(), near: 0.1, far: 200 } },
  };
}
/** Passe le résultat par le même chemin que le service : remise au ratio source, puis comparaison. */
async function screen(input: ImageRenderInput, generated: Buffer) {
  const framed = await matchSourceFraming(input, uri(generated));
  return compareRenderGeometry(input, framed.image, framed.aspectRatioError);
}
const measured = (groups: Array<{ name: string; samples: number }>) => groups.filter(g => g.samples >= 12).map(g => g.name);

test("architecture intacte, apparence changée (matière, ciel, pelouse, flou, JPEG, format fournisseur) : ACCEPTÉE", async () => {
  const input = await source();
  const photo = await sharp(await png(house({}, PHOTO))).blur(0.8).resize(1408, 736, { fit: "fill" }).jpeg({ quality: 70 }).toBuffer();
  const result = await screen(input, photo);
  assert.equal(result.status, "unverified", JSON.stringify(result.groups));
  // La comparaison a bien porté sur l'architecture, pas sur une image vide de contours.
  for (const name of ["building", "roof", "silhouette"]) assert.ok(measured(result.groups).includes(name), `${name} doit être mesuré`);
});

test("bâtiment déplacé dans le cadre : REJETÉ", async () => {
  const input = await source();
  const result = await screen(input, await png(house({ dx: 45 }, PHOTO)));
  assert.equal(result.status, "rejected", JSON.stringify(result.groups));
});

test("toiture modifiée (faîtage relevé, pignon inversé) : REJETÉE", async () => {
  const input = await source();
  const result = await screen(input, await png(house({ ridge: 120, gable: "left" }, PHOTO)));
  assert.equal(result.status, "rejected", JSON.stringify(result.groups));
  const roof = result.groups.find(g => g.name === "roof")!;
  assert.ok(roof.samples >= 12 && roof.missingFraction > 0.2, `la toiture doit être la cause mesurée : ${JSON.stringify(roof)}`);
});
