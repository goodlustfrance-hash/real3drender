// LE FORMAT DU FOURNISSEUR N'EST PAS UNE PREUVE ARCHITECTURALE.
//
// Constaté sur un appel réel (google/gemini-2.5-flash-image, mise en situation « jardin
// méditerranéen ») : cadrage Studio de ratio 1,571, proposition rendue en 1280 × 800 (1,600).
// Le contrôle d'architecture refusait sur ce seul écart de format — alors que ses propres mesures
// de contours concordaient (15,7 % d'écarts pour un seuil de 20 %). Le rendu était payé puis jeté.
//
// Un modèle d'image ne choisit pas ses dimensions : il rend dans une échelle fermée de formats.
// L'étirement qui en résulte est réparable — on remet l'image au ratio de la source — tandis qu'un
// recadrage ou un changement de point de vue ne l'est pas, et reste vu par la comparaison.
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { PerspectiveCamera } from "three";
import { compareRenderGeometry, matchSourceFraming } from "../src/lib/render/geometry-validation.ts";
import { ImageRenderService } from "../src/lib/render/image-render-service.ts";
import type { ImageRenderInput, ImageRenderResult } from "../src/lib/render/types.ts";

const png = async (svg: string) => `data:image/png;base64,${(await sharp(Buffer.from(svg)).png().toBuffer()).toString("base64")}`;

/** Une façade dessinée à une taille quelconque : c'est la MÊME scène à tous les formats. */
async function frame(width: number, height: number, options: { labels?: boolean; shift?: number } = {}) {
  const { labels = false, shift = 0 } = options;
  const blocks = Array.from({ length: 6 }, (_, i) => {
    const x = (0.08 + (i % 3) * 0.3) * width + shift * width / 100;
    const y = (0.2 + Math.floor(i / 3) * 0.32) * height;
    return `<rect x="${x}" y="${y}" width="${0.2 * width}" height="${0.24 * height}" fill="${labels ? `#${(i + 1).toString(16).padStart(2, "0")}0000` : "#6e6e6e"}"/>`;
  }).join("");
  return png(`<svg width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${labels ? "black" : "white"}"/>${blocks}</svg>`);
}

async function source(width: number, height: number): Promise<ImageRenderInput> {
  const rgb = await frame(width, height), labels = await frame(width, height, { labels: true });
  const camera = new PerspectiveCamera(45, width / height, 0.1, 100);
 camera.position.set(4,3,5);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
  return {
    referenceImage: rgb, quality: "preview", width, height, stagingId: "garden-mediterranean",
    snapshot: { projectId: "p", camera: { id: "current", name: "Actual frame", position: { x: 4, y: 3, z: 5 }, target: { x: 0, y: 0, z: 0 }, fov: 45 }, levels: [], environment: null, lighting: null, season: null, visibleWalls: [], furnitureAssets: [], materials: {}, roomMaterials: {}, roof: null, exterior: [] },
    geometryGuides: { version: 1, width, height, depth: rgb, normal: rgb, segmentation: labels, camera: { projection: camera.projectionMatrix.toArray(), world: camera.matrixWorld.toArray(), near: 0.1, far: 100 } },
  };
}

const ratioOf = async (image: string) => {
  const meta = await sharp(Buffer.from(image.slice(image.indexOf(",") + 1), "base64")).metadata();
  return meta.width! / meta.height!;
};

test("le cadrage rendu dans un format du fournisseur est REMIS au ratio de la source, pas refusé", async () => {
  const input = await source(512, 326);            // ratio 1,571 : celui du cadrage Studio réel
  const provided = await frame(1280, 800);          // ratio 1,600 : un format de l'échelle Gemini
  assert.ok(Math.abs(await ratioOf(provided) - 512 / 326) > 0.01, "l'écart de format doit dépasser l'ancien seuil");

  const framed = await matchSourceFraming(input, provided);
  assert.ok(Math.abs(framed.aspectRatioError - Math.abs(1.6 - 512 / 326)) < 1e-6, "l'écart RÉEL reste mesuré et rapporté");
  assert.ok(Math.abs(await ratioOf(framed.image) - 512 / 326) < 0.005, "l'image livrée porte le ratio du cadrage demandé");

  const comparison = await compareRenderGeometry(input, framed.image, framed.aspectRatioError);
  assert.equal(comparison.status, "unverified");
  assert.equal(comparison.perspective.aspectRatioError, framed.aspectRatioError, "la mesure n'est pas effacée par la correction");
  assert.ok(comparison.groups.some(group => group.samples >= 12), "la décision repose sur des contours réellement mesurés");
});

test("une architecture réellement modifiée reste refusée, même au format exact de la source", async () => {
  const input = await source(512, 326);
  const moved = await frame(512, 326, { shift: 9 });
  const comparison = await compareRenderGeometry(input, moved);
  assert.equal(comparison.status, "rejected");
  assert.match(comparison.reason, /contours architecturaux/);
});

test("un recadrage que la correction ne peut pas réparer est vu par les contours", async () => {
  const input = await source(512, 326);
  // Bandes noires haut et bas : la correction étire, le bâtiment rétrécit, les contours divergent.
  const letterboxed = await png(`<svg width="1280" height="800"><rect width="1280" height="800" fill="black"/><image x="0" y="120" width="1280" height="560" href="${await frame(1280, 560)}"/></svg>`);
  const framed = await matchSourceFraming(input, letterboxed);
  const comparison = await compareRenderGeometry(input, framed.image, framed.aspectRatioError);
  assert.equal(comparison.status, "rejected");
});

test("un format déjà conforme n'est pas rééchantillonné", async () => {
  const input = await source(512, 326);
  const provided = await frame(1024, 652);         // même ratio, définition supérieure
  const framed = await matchSourceFraming(input, provided);
  assert.equal(framed.image, provided, "aucune passe de rééchantillonnage inutile");
});

test("sans aucun contour mesurable, un cadrage changé reste un refus", async () => {
  const blank = await png(`<svg width="192" height="192"><rect width="192" height="192" fill="white"/></svg>`);
  const input = { ...await source(192, 192), referenceImage: blank };
  const comparison = await compareRenderGeometry(input, blank, 0.4);
  assert.equal(comparison.status, "rejected");
  assert.match(comparison.reason, /aucun contour n'est mesurable/);
});

test("le service livre l'image recadrée mais archive la proposition BRUTE du fournisseur", async () => {
  const input = await source(512, 326);
  const provided = await frame(1280, 800);
  const archived: ImageRenderResult[] = [];
  const result = await new ImageRenderService(() => ({ render: async () => ({ image: provided, providerName: "mock" }) }))
    .render(input, { output: async value => { archived.push(value); }, comparison: async () => {} });
  assert.equal(archived.length, 1);
  assert.equal(archived[0].image, provided, "le dossier de preuves garde ce que le fournisseur a réellement rendu");
  assert.notEqual(result.image, provided);
  assert.ok(Math.abs(await ratioOf(result.image) - 512 / 326) < 0.005);
  assert.equal(result.architectureValidation?.mode, "enforced");
  assert.equal(result.architectureValidation?.potentialVerdict, null, "plus de refus sur le seul format");
});

// UN REFUS DOIT ÊTRE EXPLICABLE À L'UTILISATEUR.
// Il a payé l'appel : le panneau lui montre les mesures et la superposition (voir RenderPanel,
// bloc « Voir les mesures et la frame source »), qui ne s'affichent que si la réponse 422 les
// transporte réellement. Sans cette vérification, « Architecture modifiée — résultat rejeté »
// resterait une affirmation sans preuve.
test("un refus d'architecture transporte ses mesures et sa superposition jusqu'au client", async () => {
  const { createRenderHandler } = await import("../src/lib/render/render-handler.ts");
  const { createRateLimiter } = await import("../src/lib/ai-guard/rate-limiter.ts");
  const { createFileRenderStore } = await import("../src/lib/render/render-store.ts");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const dir = await mkdtemp(join(tmpdir(), "r3d-framing-"));
  try {
    const input = await source(512, 326);
    const moved = await frame(1280, 800, { shift: 9 });   // format fournisseur ET architecture déplacée
    const handler = createRenderHandler({
      renders: createFileRenderStore(dir), requireUser: async () => ({ userId: "u", email: "t@e.test" }), rateLimit: createRateLimiter().rateLimit,
      consumeQuota: async () => ({ allowed: true, used: 1, limit: 10, remaining: 9, period: "2026-09" }), getStorageBytes: async () => 0,
      projects: { getForUser: async () => ({ plan: {} as never }) }, log: () => {},
      providerFactory: () => ({ source: "platform", provider: { render: async () => ({ image: moved, providerName: "fixture", model: "m", costUsd: 0.04 }) } }),
    });
    const response = await handler(new Request("http://local/render", { method: "POST", body: JSON.stringify({ ...input, source: "credits", provider: "openrouter", requestId: "framing-click" }) }), { params: Promise.resolve({ id: "p" }) });
    const body = await response.json();
    assert.equal(response.status, 422);
    assert.equal(body.code, "RENDER_GEOMETRY_REJECTED");
    assert.equal(body.costUsd, 0.04, "le coût réellement payé est dit à l'utilisateur");
    assert.ok(body.comparison, "les mesures accompagnent le refus");
    assert.match(body.comparison.reason, /contours architecturaux/, "le motif est la mesure, pas le format du fournisseur");
    assert.ok(body.comparison.groups.some((group: { samples: number }) => group.samples >= 12));
    assert.match(body.comparison.overlay ?? "", /^data:image\/png;base64,/, "la superposition est affichable telle quelle");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
