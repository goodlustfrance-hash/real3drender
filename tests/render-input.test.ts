import assert from "node:assert/strict";
import test from "node:test";
import { buildImageRenderInput, isValidImageRenderInput } from "../src/lib/render/render-input.ts";
import type { RenderSnapshot } from "../src/lib/3d/types.ts";

// Couvre la construction d'ImageRenderInput (étape "ImageRenderProvider", point 3) : fonction pure,
// aucun appel réseau. Le RenderSnapshot est repris tel quel, jamais copié à la légère ni muté.

const SNAPSHOT: RenderSnapshot = {
  roof: null,
  exterior: [], levels: [],
  projectId: "project-1",
  camera: { id: "current", name: "Vue actuelle", position: { x: 8, y: 7, z: 9 }, target: { x: 0, y: 0, z: 0 }, fov: 45 },
  environment: null,
  lighting: null,
  season: null,
  visibleWalls: ["wall-1"],
  materials: { "wall-1": "paint-sage-green" },
  roomMaterials: {},
  furnitureAssets: [{ entityId: "furniture-1", assetId: "asset-sofa-placeholder" }],
};

const REFERENCE = "data:image/jpeg;base64,/9j/aaaa";

test("buildImageRenderInput conserve le ratio réel de la capture, mis à l'échelle du palier de qualité", () => {
  const wide = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1600, captureHeight: 800, snapshot: SNAPSHOT, quality: "preview" });
  assert.equal(wide.width, 1024);
  assert.equal(wide.height, 512);

  const tall = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 800, captureHeight: 1600, snapshot: SNAPSHOT, quality: "high" });
  assert.equal(tall.height, 1536);
  assert.equal(tall.width, 768);
});

test("buildImageRenderInput transmet le RenderSnapshot sans le muter ni le copier différemment", () => {
  const snapshotSnapshot = structuredClone(SNAPSHOT);
  const input = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "preview" });
  assert.deepEqual(input.snapshot, snapshotSnapshot);
  assert.equal(input.snapshot, SNAPSHOT);
  assert.deepEqual(SNAPSHOT, snapshotSnapshot);
});

test("buildImageRenderInput : la caméra capturée reste celle du snapshot fourni, jamais recalculée", () => {
  const input = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "preview" });
  assert.deepEqual(input.snapshot.camera, SNAPSHOT.camera);
});

test("buildImageRenderInput n'inclut instruction que si elle est fournie", () => {
  const without = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "preview" });
  assert.equal("instruction" in without, false);
  const withInstruction = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "preview", instruction: "ambiance chaleureuse" });
  assert.equal(withInstruction.instruction, "ambiance chaleureuse");
});

test("isValidImageRenderInput accepte une entrée bien formée", () => {
  const input = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "high" });
  assert.equal(isValidImageRenderInput(input), true);
});

test("isValidImageRenderInput rejette une image de référence absente ou mal formée, jamais une exception", () => {
  const base = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "high" });
  assert.equal(isValidImageRenderInput({ ...base, referenceImage: "pas-une-image" }), false);
  assert.equal(isValidImageRenderInput({ ...base, referenceImage: "" }), false);
  assert.equal(isValidImageRenderInput({ ...base, referenceImage: undefined }), false);
  assert.equal(isValidImageRenderInput(null), false);
  assert.equal(isValidImageRenderInput("chaine"), false);
});

test("isValidImageRenderInput rejette une qualité, une largeur/hauteur ou un snapshot invalides", () => {
  const base = buildImageRenderInput({ referenceImage: REFERENCE, captureWidth: 1200, captureHeight: 900, snapshot: SNAPSHOT, quality: "high" });
  assert.equal(isValidImageRenderInput({ ...base, quality: "ultra" }), false);
  assert.equal(isValidImageRenderInput({ ...base, width: 0 }), false);
  assert.equal(isValidImageRenderInput({ ...base, width: 1.5 }), false);
  assert.equal(isValidImageRenderInput({ ...base, snapshot: { camera: {} } }), false);
  assert.equal(isValidImageRenderInput({ ...base, snapshot: null }), false);
});
