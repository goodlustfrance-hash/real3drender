import assert from "node:assert/strict";
import test from "node:test";
import { isProjectAssetRejection, readImagePixels, validateProjectAsset } from "../src/lib/projects/project-asset-validation.ts";
import { MAX_ASSET_IMAGE_BYTES } from "../src/lib/projects/project-asset-limits.ts";
import { triangleDocument, triangleGlb } from "./fixtures/catalog-model.ts";

// POINT 5H DU TICKET : « Valider côté serveur : MIME réel, extension, taille maximale, signature
// fichier, contenu GLB valide, dimensions image, fichiers corrompus. Ne jamais faire confiance
// uniquement au nom du fichier. »

/** PNG 2×3 réel : signature + IHDR renseigné. Construit ici, jamais lu sur le disque. */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}

/** JPEG minimal : SOI, un segment APP0, puis un SOF0 portant les dimensions. */
function jpeg(width: number, height: number): Uint8Array {
  const bytes = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08];
  bytes.push((height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff);
  while (bytes.length < 24) bytes.push(0);
  return new Uint8Array(bytes);
}

test("une vraie photo est acceptée, avec ses dimensions réellement lues", () => {
  const accepted = validateProjectAsset("canape.png", png(1600, 1200));
  assert.equal(isProjectAssetRejection(accepted), false);
  assert.deepEqual(accepted, { kind: "image", extension: "png", mimeType: "image/png", byteLength: 24, pixels: { width: 1600, height: 1200 } });
  assert.deepEqual(readImagePixels("image/jpeg", jpeg(800, 600)), { width: 800, height: 600 });
});

test("le NOM du fichier ne décide de rien : ce sont les octets qui parlent", () => {
  // Un exécutable renommé en .png reste refusé.
  const disguised = validateProjectAsset("innocent.png", new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]));
  assert.ok(isProjectAssetRejection(disguised));
  assert.equal(disguised.code, "UNSUPPORTED");
  // Et un vrai PNG nommé .glb est reconnu comme l'image qu'il est.
  const mislabelled = validateProjectAsset("modele.glb", png(10, 10));
  assert.equal(isProjectAssetRejection(mislabelled), false);
  assert.equal((mislabelled as { kind: string }).kind, "image");
});

test("une image tronquée est refusée AVANT d'être proposée comme référence", () => {
  const truncated = png(0, 0);
  const rejected = validateProjectAsset("photo.png", truncated);
  assert.ok(isProjectAssetRejection(rejected));
  assert.equal(rejected.code, "UNREADABLE");
  assert.match(rejected.error, /illisible ou incomplète/);
});

test("un GLB valide est accepté ; un glTF à ressources externes est refusé en disant quoi faire", () => {
  const model = validateProjectAsset("fauteuil.glb", triangleGlb());
  assert.deepEqual(model, { kind: "model", extension: "glb", mimeType: "model/gltf-binary", byteLength: triangleGlb().byteLength });

  const external = triangleDocument();
  external.buffers[0].uri = "mesh.bin";
  const rejected = validateProjectAsset("fauteuil.gltf", Buffer.from(JSON.stringify(external)));
  assert.ok(isProjectAssetRejection(rejected));
  assert.equal(rejected.code, "MODEL_INVALID");
  // Le message doit dire QUOI FAIRE, pas seulement que c'est invalide.
  assert.match(rejected.error, /textures intégrées/);
});

test("un GLB tronqué ne devient jamais un objet de la scène", () => {
  const rejected = validateProjectAsset("casse.glb", triangleGlb().subarray(0, 20));
  assert.ok(isProjectAssetRejection(rejected));
  assert.equal(rejected.code, "MODEL_INVALID");
});

test("un fichier trop lourd est refusé avec sa taille réelle et la limite", () => {
  const huge = new Uint8Array(MAX_ASSET_IMAGE_BYTES + 1);
  huge.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  new DataView(huge.buffer).setUint32(16, 100);
  new DataView(huge.buffer).setUint32(20, 100);
  const rejected = validateProjectAsset("enorme.png", huge);
  assert.ok(isProjectAssetRejection(rejected));
  assert.equal(rejected.code, "TOO_LARGE");
  assert.match(rejected.error, /la limite est de 20 Mo/);
});

test("un fichier vide, et un format non pris en charge, sont dits explicitement", () => {
  const empty = validateProjectAsset("rien.png", new Uint8Array(0));
  assert.ok(isProjectAssetRejection(empty) && empty.code === "UNREADABLE");
  const obj = validateProjectAsset("table.obj", Buffer.from("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"));
  assert.ok(isProjectAssetRejection(obj));
  assert.match(obj.error, /JPG, PNG ou WebP/);
  assert.match(obj.error, /GLB ou glTF autonome/);
});

// --- La route d'import (points 5G et 5H) --------------------------------------------------------

import { createProjectAssetUploadHandler, createProjectAssetReadHandler, displayNameFor } from "../src/lib/projects/project-asset-handler.ts";
import { createProjectAssetStore } from "../src/lib/projects/project-asset-store.ts";
import { AuthError } from "../src/lib/auth/errors.ts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const USER = { userId: "user-1", email: "u@example.com" };
function upload(file: File): Request {
  const form = new FormData();
  form.set("file", file);
  return new Request("http://localhost/api/projects/p1/assets", { method: "POST", body: form });
}
const context = { params: Promise.resolve({ id: "p1" }) };

async function withStore(run: (store: ReturnType<typeof createProjectAssetStore>) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "r3d-assets-"));
  try { await run(createProjectAssetStore(dir)); } finally { await rm(dir, { recursive: true, force: true }); }
}

test("un import valide est écrit côté serveur et rendu par une URL stable", () => withStore(async (assets) => {
  const handler = createProjectAssetUploadHandler({ requireUser: async () => USER, projects: { async getForUser() { return {}; } }, assets });
  const response = await handler(upload(new File([Buffer.from(png(1200, 800))], "Canapé Mira.png", { type: "image/png" })), context);
  assert.equal(response.status, 201);
  const { asset } = await response.json() as { asset: { assetId: string; url: string; kind: string; name: string; pixels: { width: number } } };
  assert.equal(asset.kind, "image");
  assert.equal(asset.name, "Canapé Mira");
  assert.equal(asset.pixels.width, 1200);
  // L'URL est une URL d'API — pas un blob: qui mourrait au rechargement (point 5G).
  assert.equal(asset.url, `/api/projects/p1/assets/${asset.assetId}`);
  // Et le fichier est RÉELLEMENT relisible ensuite.
  const read = createProjectAssetReadHandler({ requireUser: async () => USER, projects: { async getForUser() { return {}; } }, assets });
  const served = await read(new Request("http://localhost"), { params: Promise.resolve({ id: "p1", assetId: asset.assetId }) });
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("Content-Type"), "image/png");
}));

test("un GLB invalide est refusé par la route, avec un message actionnable", () => withStore(async (assets) => {
  const handler = createProjectAssetUploadHandler({ requireUser: async () => USER, projects: { async getForUser() { return {}; } }, assets });
  const response = await handler(upload(new File([Buffer.from(triangleGlb().subarray(0, 20))], "casse.glb")), context);
  assert.equal(response.status, 400);
  assert.equal((await response.json() as { code: string }).code, "ASSET_MODEL_INVALID");
  assert.deepEqual(await assets.list({ userId: USER.userId, projectId: "p1" }), [], "rien n'est écrit quand le fichier est refusé");
}));

test("le projet d'un autre compte ne reçoit aucun fichier, et n'est pas distingué d'un projet absent", () => withStore(async (assets) => {
  const handler = createProjectAssetUploadHandler({ requireUser: async () => USER, projects: { async getForUser() { return null; } }, assets });
  const response = await handler(upload(new File([Buffer.from(png(10, 10))], "photo.png")), context);
  assert.equal(response.status, 404);
  assert.equal((await response.json() as { code: string }).code, "PROJECT_NOT_FOUND");
}));

test("sans authentification, aucun octet n'est lu ni écrit", () => withStore(async (assets) => {
  let projectRead = false;
  const handler = createProjectAssetUploadHandler({ requireUser: async () => { throw new AuthError(); }, projects: { async getForUser() { projectRead = true; return {}; } }, assets });
  const response = await handler(upload(new File([Buffer.from(png(10, 10))], "photo.png")), context);
  assert.equal(response.status, 401);
  assert.equal(projectRead, false);
}));

test("le nom affiché est nettoyé sans devenir illisible", () => {
  assert.equal(displayNameFor("../../etc/passwd.png"), "passwd");
  assert.equal(displayNameFor("Canapé Mira 3 places.glb"), "Canapé Mira 3 places");
  assert.equal(displayNameFor(""), "Fichier importé");
  assert.equal(displayNameFor(undefined), "Fichier importé");
});

// --- L'objet importé dans la SCÈNE (points 5C, 5E et 5G) ----------------------------------------

import { commitSceneEdit, createEditHistory } from "../src/lib/3d/edit-history.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import type { ImportedSceneAsset, SceneEditContext } from "../src/lib/3d/types.ts";

const IMPORTED: ImportedSceneAsset = {
  id: "import:abc123", name: "Fauteuil du magasin", category: "Fauteuils",
  modelRef: "/api/projects/p1/assets/abc123", defaultDimensions: { width: 0.8, depth: 0.85, height: 0.95 },
};

// Les éditions vides RÉELLES du produit, jamais un objet recopié à la main qui divergerait au
// premier champ ajouté.
const emptyEdits = createSceneEdits;
const CONTEXT: SceneEditContext = { placements: [], levelIds: [], catalog: [], walls: [], openings: [], rooms: [], unit: "m" };

test("un objet importé entre dans les ÉDITIONS du projet : il survivra au rechargement", () => {
  const history = createEditHistory(emptyEdits());
  const result = commitSceneEdit(history, { kind: "asset-import", asset: IMPORTED }, CONTEXT);
  assert.equal(result.rejected, null);
  assert.deepEqual(result.history.present.importedAssets, [IMPORTED]);
  // Son modèle est une URL d'API, jamais un blob: local qui mourrait avec l'onglet (point 5G).
  assert.match(result.history.present.importedAssets![0].modelRef, /^\/api\/projects\//);
  // Et l'opération est annulable comme n'importe quelle autre édition.
  assert.equal(result.history.past.length, 1);
});

test("un import sans encombrement plausible est refusé plutôt que posé à une échelle arbitraire", () => {
  const history = createEditHistory(emptyEdits());
  for (const dimensions of [{ width: 0, depth: 1, height: 1 }, { width: 1, depth: -2, height: 1 }, { width: Number.NaN, depth: 1, height: 1 }]) {
    const rejected = commitSceneEdit(history, { kind: "asset-import", asset: { ...IMPORTED, defaultDimensions: dimensions } }, CONTEXT);
    assert.equal(rejected.rejected, "encombrement invalide");
  }
});

test("déclarer l'objet et le poser est UNE SEULE édition : l'un ne peut pas survivre sans l'autre", () => {
  // Deux commits successifs partiraient tous deux de l'état du rendu courant, et le second
  // effacerait le premier : l'objet importé disparaissait alors au premier enregistrement.
  const history = createEditHistory(emptyEdits());
  const placement = { entityId: "furniture-import-1", entityType: "furniture" as const, assetId: IMPORTED.id, transform: { position: { x: 1, y: 2 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } };
  const result = commitSceneEdit(history, { kind: "asset-import", asset: IMPORTED, placement }, CONTEXT);
  assert.equal(result.rejected, null);
  assert.deepEqual(result.history.present.importedAssets, [IMPORTED]);
  assert.deepEqual(result.history.present.addedFurniture.map((item) => item.assetId), [IMPORTED.id]);
  // Et une seule entrée d'historique : annuler retire l'objet ET sa déclaration.
  assert.equal(result.history.past.length, 1);
  const undone = result.history.past[0];
  assert.equal((undone.importedAssets ?? []).length, 0);
  assert.equal(undone.addedFurniture.length, 0);
});

test("un placement qui ne désigne pas l'objet importé est refusé", () => {
  const history = createEditHistory(emptyEdits());
  const placement = { entityId: "f1", entityType: "furniture" as const, assetId: "autre-chose", transform: { position: { x: 0, y: 0 }, elevationZ: 0, rotationZ: 0, scale: { x: 1, y: 1, z: 1 } } };
  const rejected = commitSceneEdit(history, { kind: "asset-import", asset: IMPORTED, placement }, CONTEXT);
  assert.equal(rejected.rejected, "le placement ne désigne pas l'objet importé");
});

test("importer deux fois le même fichier ne le duplique pas dans la scène", () => {
  const history = createEditHistory(emptyEdits());
  const once = commitSceneEdit(history, { kind: "asset-import", asset: IMPORTED }, CONTEXT);
  const twice = commitSceneEdit(once.history, { kind: "asset-import", asset: IMPORTED }, CONTEXT);
  assert.equal(twice.rejected, null);
  assert.equal(twice.history.present.importedAssets?.length, 1);
});

test("un document d'éditions antérieur à ce ticket reste valide, simplement sans import", () => {
  const legacy = emptyEdits();
  assert.equal(legacy.importedAssets, undefined);
  const history = createEditHistory(legacy);
  // Rien n'explose à la lecture : le champ est facultatif, comme `boundary`.
  assert.equal((history.present.importedAssets ?? []).length, 0);
});
