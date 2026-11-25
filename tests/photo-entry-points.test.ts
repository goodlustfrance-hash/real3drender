import assert from "node:assert/strict";
import test from "node:test";
import { PHOTO_ENTRY_POINTS, photoTaskFor, readPhotoEntryPoint } from "../src/lib/photo-redesign/photo-redesign-actions.ts";
import { TOOL_CATALOG } from "../src/lib/workspace/tool-catalog.ts";
import { PHOTO_ZONE_ACTION_LABELS } from "../src/lib/photo-redesign/photo-zone.ts";

// POINT 5 DU TICKET : « Ne pas avoir 8 outils différents qui redirigent tous vers la même page. Les
// anciens raccourcis […] doivent ouvrir Photo Studio avec l'action déjà présélectionnée. »

test("aucun raccourci Photo du catalogue n'ouvre plus une page vierge", () => {
  const photoTools = TOOL_CATALOG.filter((tool) => tool.family === "Photo");
  assert.ok(photoTools.length >= 8, "le catalogue porte bien les raccourcis Photo");
  // « Redesign complet » est le seul qui ouvre volontairement Photo Studio sans action : il porte
  // sur toute l'image, pas sur une zone.
  const withoutAction = photoTools.filter((tool) => !tool.href.includes("action="));
  assert.deepEqual(withoutAction.map((tool) => tool.id), ["photo-redesign"]);
  // Et chaque `action=` pointe sur un point d'entrée qui existe réellement.
  for (const tool of photoTools) {
    const requested = new URL(tool.href, "http://localhost").searchParams.get("action");
    if (requested === null) continue;
    assert.ok(readPhotoEntryPoint(requested), `${tool.id} demande une action inconnue : ${requested}`);
  }
});

test("les trois exemples du ticket atteignent l'action annoncée", () => {
  assert.equal(readPhotoEntryPoint("change")?.action, "change");
  assert.equal(readPhotoEntryPoint("remove")?.action, "remove");
  assert.equal(readPhotoEntryPoint("material")?.action, "material");
  // Et l'action rapide correspondante est cochée à l'arrivée, pas seulement le verbe.
  assert.equal(readPhotoEntryPoint("change")?.actionId, "replace-furniture");
  assert.equal(readPhotoEntryPoint("product")?.actionId, "replace-furniture", "le parcours produit présélectionne aussi l’intention visible");
});

test("une valeur inconnue ne présélectionne RIEN plutôt que de choisir à la place de l'utilisateur", () => {
  assert.equal(readPhotoEntryPoint("n-importe-quoi"), null);
  assert.equal(readPhotoEntryPoint(null), null);
  assert.equal(readPhotoEntryPoint(undefined), null);
});

test("chaque point d'entrée désigne une action de zone réellement existante", () => {
  for (const [key, entry] of Object.entries(PHOTO_ENTRY_POINTS)) {
    assert.ok(entry.action in PHOTO_ZONE_ACTION_LABELS, `${key} vise une action inconnue`);
  }
});

test("la tâche IA suit ce que l'utilisateur demande, pas un réglage caché", () => {
  // Sans zone : une retouche générique, qui n'exige rien de plus qu'une édition d'image.
  assert.equal(photoTaskFor({ zone: false, zoneAction: "change", hasProduct: true }), "photo-edit");
  // « Changer » AVEC un produit : c'est le seul cas qui exige de lire une image de plus.
  assert.equal(photoTaskFor({ zone: true, zoneAction: "change", hasProduct: true }), "photo-replace");
  // Sans produit, la même action n'exige pas le multi-références : l'imposer écarterait des
  // modèles parfaitement capables.
  assert.equal(photoTaskFor({ zone: true, zoneAction: "change", hasProduct: false }), "photo-edit");
  assert.equal(photoTaskFor({ zone: true, zoneAction: "remove", hasProduct: false }), "photo-remove");
  assert.equal(photoTaskFor({ zone: true, zoneAction: "material", hasProduct: false }), "photo-material");
  assert.equal(photoTaskFor({ zone: true, zoneAction: "add", hasProduct: true }), "photo-add");
});
