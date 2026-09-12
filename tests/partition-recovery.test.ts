import assert from "node:assert/strict";
import test from "node:test";
import { recoverPartitions, looksLikeSpaceLabel } from "../src/lib/plan-import/partition-recovery.ts";
import { addUserWall, medianWallThickness, MIN_ADDED_WALL_LENGTH_M } from "../src/lib/architecture/assisted-review.ts";
import type { ExtractedWall, VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";
import type { ProjectPlan, Wall } from "../src/types/index.ts";

/** Un trait, en POINTS — l'unité dans laquelle le lecteur de PDF travaille. */
const seg = (ax: number, ay: number, bx: number, by: number, colour = "#c50000"): VectorSegment =>
  ({ ax, ay, bx, by, width: 0.71, colour, paint: 1 });
const wall = (id: string, x1: number, y1: number, x2: number, y2: number): ExtractedWall =>
  ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.2, axis: Math.abs(x2 - x1) >= Math.abs(y2 - y1) ? "h" : "v" });

// 1 point = 1 mètre dans ces essais : les coordonnées se lisent directement.
const SCALE = 1;
/** Enveloppe fermée de 10 × 8 m, pour que les candidats aient à quoi se raccorder. */
const envelope: ExtractedWall[] = [
  wall("e1", 0, 0, 10, 0), wall("e2", 10, 0, 10, 8), wall("e3", 10, 8, 0, 8), wall("e4", 0, 8, 0, 0),
];

// --- CE QUI A FAIT PERDRE LA DISTRIBUTION : PARALLÈLE PRIS POUR COLINÉAIRE ------------------------

test("les DEUX FACES d'une cloison ne sont pas fondues en un seul trait", () => {
  // Deux faces à 7 cm : parallèles, extrémités proches — exactement le cas qui les faisait fusionner.
  const faces = [seg(2, 0, 2, 8), seg(2.07, 0, 2.07, 8)];
  const result = recoverPartitions({ segments: faces, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1, "les deux faces doivent former UNE cloison, pas zéro");
  assert.ok(Math.abs(result.recovered[0].thickness - 0.07) < 0.005);
});

test("une cloison de 7 cm passe : c'est la borne basse du produit, pas une valeur à exclure", () => {
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8), seg(2.07, 0, 2.07, 8)], walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1);
});

test("deux faces de LONGUEURS DIFFÉRENTES s'apparient quand même — l'écart se mesure à la droite", () => {
  // La face droite déborde d'un mètre : mesuré au segment, l'écart aurait valu √(0,07² + 1²).
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8), seg(2.1, 0, 2.1, 9)], walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1);
});

test("deux traits trop écartés ne sont pas une cloison", () => {
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8), seg(3.5, 0, 3.5, 8)], walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 0);
});

// --- LA COULEUR EST UN INDICE, PAS UNE DÉCISION ---------------------------------------------------

test("une cloison ROUGE est retenue exactement comme une grise : seule la fonction décide", () => {
  const faces = (colour: string) => [seg(2, 0, 2, 8, colour), seg(2.07, 0, 2.07, 8, colour)];
  const rouge = recoverPartitions({ segments: faces("#c50000"), walls: envelope, texts: [], metresPerPoint: SCALE });
  const gris = recoverPartitions({ segments: faces("#8f8f8f"), walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(rouge.recovered.length, 1);
  assert.equal(gris.recovered.length, 1);
  assert.equal(rouge.recovered[0].colour, "#c50000", "l'encre est tracée, jamais utilisée pour trancher");
});

test("les deux faces d'un ouvrage viennent de la MÊME plume : deux encres ne s'apparient pas", () => {
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8, "#c50000"), seg(2.07, 0, 2.07, 8, "#8f8f8f")], walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 0);
});

// --- MOBILIER ≠ CLOISON ---------------------------------------------------------------------------

test("un ouvrage rattaché à RIEN est écarté, avec son motif", () => {
  const loin: VectorSegment[] = [seg(4, 3, 4, 6), seg(4.07, 3, 4.07, 6)];
  const result = recoverPartitions({ segments: loin, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 0);
  assert.ok(result.rejected.some((item) => item.reason === "no_structural_connectivity"));
});

test("un CALEPINAGE — des parallèles répétés et serrés — est écarté comme tel", () => {
  const tiles: VectorSegment[] = [];
  for (let i = 0; i < 8; i += 1) tiles.push(seg(1 + i * 0.05, 0, 1 + i * 0.05, 8, "#ababab"));
  const result = recoverPartitions({ segments: tiles, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.ok(result.rejected.some((item) => item.reason === "tile_grid"));
  assert.equal(result.recovered.length, 0);
});

test("chaque cloison retenue porte une raison, chaque candidat écarté la sienne", () => {
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8), seg(2.07, 0, 2.07, 8)], walls: envelope, texts: [], metresPerPoint: SCALE });
  for (const partition of result.recovered) assert.ok(partition.reasons.length > 0, "une cloison sans raison n'existe pas");
  for (const item of result.rejected) assert.ok(item.reason.length > 0);
});

// --- LES NOMS DE PIÈCES SERVENT DE PREUVE, JAMAIS DE GÉOMÉTRIE ------------------------------------

test("un nom de pièce se distingue d'une cote, d'un cartouche et d'un morceau de phrase", () => {
  for (const bon of ["Cuisine", "Sdb", "Chambre 2", "Hall d'entrée", "Garage", "Buanderie"]) {
    assert.ok(looksLikeSpaceLabel(bon), `« ${bon} » devrait être un nom de pièce`);
  }
  for (const mauvais of [
    "HSP 2.50", "All 0.90 vr", "Bar Ht fini 1.17", "-0.07 sol brut", "12.50",
    "Echelle: 1/75", "contact@construireonline.com", "www.construireonline.com",
    "Document interdit à la reproduction", "isolante", "ème", "25.4 m²",
  ]) {
    assert.ok(!looksLikeSpaceLabel(mauvais), `« ${mauvais} » ne devrait PAS être pris pour une pièce`);
  }
});

test("deux pièces NOMMÉES dans un même espace ouvert sont signalées comme séparation manquante", () => {
  const texts = [{ text: "Chambre 2", x: 3, y: 4 }, { text: "Chambre 3", x: 7, y: 4 }];
  const result = recoverPartitions({ segments: [], walls: envelope, texts, metresPerPoint: SCALE });
  assert.deepEqual(result.unresolvedLabelPairs, [["Chambre 2", "Chambre 3"]]);
});

test("la contradiction DISPARAÎT dès qu'un mur sépare réellement les deux pièces", () => {
  const texts = [{ text: "Chambre 2", x: 3, y: 4 }, { text: "Chambre 3", x: 7, y: 4 }];
  const withPartition = [...envelope, wall("p", 5, 0, 5, 8)];
  const result = recoverPartitions({ segments: [], walls: withPartition, texts, metresPerPoint: SCALE });
  assert.deepEqual(result.unresolvedLabelPairs, []);
});

test("une étiquette POSÉE HORS du bâtiment — cartouche, mentions — ne crée aucune contradiction", () => {
  const texts = [{ text: "Cuisine", x: 3, y: 4 }, { text: "Bâtiment Les Lys", x: 40, y: 40 }];
  const result = recoverPartitions({ segments: [], walls: envelope, texts, metresPerPoint: SCALE });
  assert.deepEqual(result.unresolvedLabelPairs, []);
});

test("les surfaces des pièces ne fabriquent JAMAIS de géométrie : sans trait, aucune cloison", () => {
  const texts = [{ text: "Chambre 2", x: 3, y: 4 }, { text: "Chambre 3", x: 7, y: 4 }];
  const result = recoverPartitions({ segments: [], walls: envelope, texts, metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 0, "une contradiction prouve un manque, elle ne le comble pas");
});

// --- AJOUTER UN MUR : LE FILET DE SÉCURITÉ (§6) ---------------------------------------------------

function plan(walls: Wall[]): ProjectPlan {
  return {
    schemaVersion: "1.0",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    unit: "m", levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
    rooms: [], walls, doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1,
  } as unknown as ProjectPlan;
}
const planWall = (id: string, thickness: number): Wall =>
  ({ id, start: { x: 0, y: 0 }, end: { x: 4, y: 0 }, thickness, thicknessStatus: "known", height: 2.6, baseElevationZ: 0, levelId: "level-0", confidence: 1 });

test("un mur ajouté reprend l'épaisseur MÉDIANE de la planche, jamais une valeur d'usage", () => {
  const p = plan([planWall("a", 0.2), planWall("b", 0.1), planWall("c", 0.3)]);
  assert.equal(medianWallThickness(p), 0.2);
  const after = addUserWall(p, { x: 0, y: 0 }, { x: 0, y: 5 }, "u", "2026-01-01T00:00:00Z");
  assert.equal(after.walls[after.walls.length - 1].thickness, 0.2);
});

test("un mur ajouté porte une provenance UTILISATEUR : le parcours ne le remettra jamais en question", () => {
  const after = addUserWall(plan([planWall("a", 0.2)]), { x: 0, y: 0 }, { x: 0, y: 5 }, "moi", "2026-01-01T00:00:00Z");
  const added = after.walls[after.walls.length - 1];
  assert.equal(added.provenance?.source, "user");
  assert.equal(added.confidence, 1);
  assert.equal(added.height, 2.6, "la hauteur vient de la planche, pas d'un repli");
});

test("un clic qui a glissé n'est pas un mur", () => {
  const p = plan([planWall("a", 0.2)]);
  assert.throws(() => addUserWall(p, { x: 1, y: 1 }, { x: 1 + MIN_ADDED_WALL_LENGTH_M / 2, y: 1 }, "u", "t"), /WALL_TOO_SHORT/);
  assert.throws(() => addUserWall(p, { x: 1, y: 1 }, { x: Number.NaN, y: 1 }, "u", "t"), /INVALID_GEOMETRY/);
  assert.throws(() => addUserWall(p, { x: 0, y: 0 }, { x: 0, y: 5 }, "", "t"), /ACTOR_REQUIRED/);
});

test("ajouter un mur ne touche à AUCUN mur existant", () => {
  const p = plan([planWall("a", 0.2), planWall("b", 0.2)]);
  const after = addUserWall(p, { x: 0, y: 0 }, { x: 0, y: 5 }, "u", "2026-01-01T00:00:00Z");
  assert.equal(after.walls.length, 3);
  assert.deepEqual(after.walls.slice(0, 2), p.walls);
});
