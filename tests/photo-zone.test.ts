import assert from "node:assert/strict";
import test from "node:test";
import { zoneFromPointerDrag, isValidPhotoZone, describePhotoZonePosition, PHOTO_ZONE_ACTION_LABELS, PHOTO_ZONE_ERASING_ACTIONS } from "../src/lib/photo-redesign/photo-zone.ts";
import { maskAppliesTo } from "../src/lib/photo-redesign/photo-mask.ts";
import { buildPhotoRedesignInstruction } from "../src/lib/photo-redesign/photo-redesign-instruction.ts";

// --- zoneFromPointerDrag : création d'une zone (étape "édition ciblée par zone") ------------------

test("zoneFromPointerDrag normalise un tracé en coordonnées [0,1] relatives aux bornes affichées", () => {
  const zone = zoneFromPointerDrag({ x: 100, y: 50 }, { x: 300, y: 200 }, { width: 800, height: 600 });
  assert.deepEqual(zone, { x: 0.125, y: 0.08333333333333333, width: 0.25, height: 0.25 });
});

test("zoneFromPointerDrag fonctionne quel que soit le sens du tracé (de droite à gauche, de bas en haut)", () => {
  const forward = zoneFromPointerDrag({ x: 100, y: 50 }, { x: 300, y: 200 }, { width: 800, height: 600 });
  const backward = zoneFromPointerDrag({ x: 300, y: 200 }, { x: 100, y: 50 }, { width: 800, height: 600 });
  assert.deepEqual(forward, backward);
});

test("zoneFromPointerDrag renvoie NULL pour un tracé trop petit (clic accidentel plutôt qu'une vraie sélection)", () => {
  assert.equal(zoneFromPointerDrag({ x: 100, y: 100 }, { x: 101, y: 101 }, { width: 800, height: 600 }), null);
});

test("zoneFromPointerDrag renvoie NULL pour des bornes invalides (image pas encore mesurée), jamais une exception", () => {
  assert.equal(zoneFromPointerDrag({ x: 0, y: 0 }, { x: 100, y: 100 }, { width: 0, height: 0 }), null);
});

test("zoneFromPointerDrag borne (clamp) un tracé qui dépasse les limites de l'image, jamais une zone hors cadre", () => {
  const zone = zoneFromPointerDrag({ x: -50, y: -50 }, { x: 900, y: 700 }, { width: 800, height: 600 });
  assert.deepEqual(zone, { x: 0, y: 0, width: 1, height: 1 });
});

test("zoneFromPointerDrag : coordonnées correctes quelle que soit la taille d'affichage réelle (aperçu responsive) — une même sélection RELATIVE produit la même zone normalisée", () => {
  // Un tracé couvrant le quart inférieur droit de l'image, sur un aperçu mobile étroit (300x225)...
  const mobile = zoneFromPointerDrag({ x: 150, y: 112.5 }, { x: 300, y: 225 }, { width: 300, height: 225 });
  // ...puis exactement la même sélection RELATIVE sur un aperçu desktop large (1600x1200) : même
  // zone normalisée dans les deux cas, la zone ne dépend jamais des pixels d'affichage bruts.
  const desktop = zoneFromPointerDrag({ x: 800, y: 600 }, { x: 1600, y: 1200 }, { width: 1600, height: 1200 });
  assert.deepEqual(mobile, desktop);
  assert.deepEqual(mobile, { x: 0.5, y: 0.5, width: 0.5, height: 0.5 });
});

// --- isValidPhotoZone : garde-fou avant envoi au serveur -------------------------------------------

test("isValidPhotoZone accepte une zone réellement contenue dans l'image", () => {
  assert.equal(isValidPhotoZone({ x: 0.1, y: 0.2, width: 0.3, height: 0.4 }), true);
  assert.equal(isValidPhotoZone({ x: 0, y: 0, width: 1, height: 1 }), true);
});

test("isValidPhotoZone rejette des coordonnées négatives, une largeur/hauteur nulle ou négative", () => {
  assert.equal(isValidPhotoZone({ x: -0.1, y: 0, width: 0.5, height: 0.5 }), false);
  assert.equal(isValidPhotoZone({ x: 0, y: 0, width: 0, height: 0.5 }), false);
  assert.equal(isValidPhotoZone({ x: 0, y: 0, width: 0.5, height: -0.1 }), false);
});

test("isValidPhotoZone rejette une zone qui déborde du cadre de l'image", () => {
  assert.equal(isValidPhotoZone({ x: 0.8, y: 0, width: 0.5, height: 0.5 }), false);
  assert.equal(isValidPhotoZone({ x: 0, y: 0.8, width: 0.5, height: 0.5 }), false);
});

test("isValidPhotoZone rejette une forme non numérique ou incomplète, jamais une exception", () => {
  assert.equal(isValidPhotoZone(null), false);
  assert.equal(isValidPhotoZone("zone"), false);
  assert.equal(isValidPhotoZone({ x: 0, y: 0, width: 0.5 }), false);
  assert.equal(isValidPhotoZone({ x: "0", y: 0, width: 0.5, height: 0.5 }), false);
});

// --- describePhotoZonePosition : badge d'interface + paragraphe d'instruction ----------------------

test("describePhotoZonePosition décrit une zone centrale", () => {
  assert.equal(describePhotoZonePosition({ x: 0.3, y: 0.3, width: 0.4, height: 0.4 }), "au centre de l'image");
});

test("describePhotoZonePosition décrit un coin", () => {
  assert.equal(describePhotoZonePosition({ x: 0, y: 0, width: 0.2, height: 0.2 }), "en haut à gauche de l'image");
  assert.equal(describePhotoZonePosition({ x: 0.8, y: 0.8, width: 0.2, height: 0.2 }), "en bas à droite de l'image");
});

test("describePhotoZonePosition décrit un bord (pas un coin)", () => {
  assert.equal(describePhotoZonePosition({ x: 0.4, y: 0, width: 0.2, height: 0.15 }), "en haut de l'image");
  assert.equal(describePhotoZonePosition({ x: 0.85, y: 0.4, width: 0.15, height: 0.2 }), "à droite de l'image");
});

// --- PHOTO_ZONE_ACTION_LABELS : toolbar Changer/Ajouter/Supprimer ----------------------------------

test("PHOTO_ZONE_ACTION_LABELS couvre exactement Changer/Ajouter/Supprimer/Modifier", () => {
  assert.deepEqual(PHOTO_ZONE_ACTION_LABELS, { change: "Changer", add: "Ajouter", remove: "Supprimer", material: "Modifier" });
});

test("seules « Changer » et « Supprimer » effacent le contenu de la zone", () => {
  // « Modifier » repeint une surface : lui appliquer un masque la ferait DISPARAÎTRE au lieu de la
  // recouvrir. C'est cette liste que lisent le masque pixel et l'instruction, toutes deux.
  assert.deepEqual(PHOTO_ZONE_ERASING_ACTIONS, ["change", "remove"]);
  assert.equal(maskAppliesTo("material"), false);
  assert.equal(maskAppliesTo("change"), true);
});

test("« Modifier » change la matière sans retirer ce qui repose sur la surface", () => {
  const instruction = buildPhotoRedesignInstruction("parquet chêne clair", { x: 0.1, y: 0.6, width: 0.8, height: 0.3 }, "material");
  assert.match(instruction, /Change UNIQUEMENT la matière, la couleur ou la finition/);
  assert.match(instruction, /ne retire aucun meuble/);
  assert.equal(/Retire d'abord/.test(instruction), false);
});
