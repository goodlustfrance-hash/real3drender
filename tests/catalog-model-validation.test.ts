import assert from "node:assert/strict";
import test from "node:test";
import { validateCatalogModel } from "../src/lib/catalog/catalog-model-validation.ts";
import { triangleDocument, triangleGlb } from "./fixtures/catalog-model.ts";
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
test("catalogue: GLB réel et glTF autonome acceptés", () => {
  assert.deepEqual(validateCatalogModel("table.glb", triangleGlb()), { format: "glb" });
  assert.deepEqual(validateCatalogModel("table.gltf", json(triangleDocument())), { format: "gltf" });
});
test("catalogue: ressources séparées refusées avec chemin de résolution", () => {
  for (const uri of ["mesh.bin", "textures/color.png", "https://example.com/model.bin"]) {
    const document = triangleDocument(); document.buffers[0].uri = uri;
    assert.match((validateCatalogModel("table.gltf", json(document)) as { error: string }).error, /textures intégrées/);
  }
  const document = { ...triangleDocument(), images: [{ uri: "color.png" }] };
  assert.match((validateCatalogModel("table.gltf", json(document)) as { error: string }).error, /textures intégrées/);
});
test("catalogue: un en-tête, un buffer tronqué et une vue hors buffer ne deviennent pas des modèles", () => {
  assert.ok("error" in validateCatalogModel("table.glb", triangleGlb().subarray(0, 12)));
  const truncated = triangleDocument(); truncated.buffers[0].byteLength += 4;
  assert.ok("error" in validateCatalogModel("table.gltf", json(truncated)));
  const invalidView = triangleDocument(); invalidView.bufferViews[0].byteLength += 4;
  assert.ok("error" in validateCatalogModel("table.gltf", json(invalidView)));
  assert.ok("error" in validateCatalogModel("table.gltf", json({ asset: { version: "2.0" } })));
});
test("catalogue: OBJ n'est pas annoncé comme compatible avec le chargeur glTF", () => {
  assert.ok("error" in validateCatalogModel("table.obj", Buffer.from("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3")));
});
test("catalogue: un mesh sans sommets référencés est refusé", () => {
  const missing = triangleDocument(); missing.meshes[0].primitives[0].attributes.POSITION = 5;
  assert.ok("error" in validateCatalogModel("table.gltf", json(missing)));
  const empty = triangleDocument(); empty.accessors[0].count = 0;
  assert.ok("error" in validateCatalogModel("table.gltf", json(empty)));
});
