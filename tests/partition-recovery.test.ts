import assert from "node:assert/strict";
import test from "node:test";
import { recoverPartitions, looksLikeSpaceLabel, diagnoseDocumentedSpaces, PARTITION_STAGES } from "../src/lib/plan-import/partition-recovery.ts";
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

// --- §2 : CHAQUE CANDIDAT DIT OÙ IL EST MORT ------------------------------------------------------

test("le journal nomme l'ÉTAPE, la FONCTION et le MOTIF — jamais « écarté en amont »", () => {
  const loin: VectorSegment[] = [seg(4, 3, 4, 6), seg(4.07, 3, 4.07, 6)];
  const result = recoverPartitions({ segments: loin, walls: envelope, texts: [], metresPerPoint: SCALE });
  const mort = result.journeys.find((journey) => journey.reason === "no_structural_connectivity");
  assert.ok(mort, "un candidat écarté doit avoir une ligne au journal");
  assert.equal(mort!.stage, "connectivity");
  assert.match(mort!.rejectedIn as string, /raccordement/);
  assert.ok(mort!.detail.length > 0, "la mesure qui a tranché doit être écrite en clair");
});

test("les comptes par étape décroissent : aucun candidat n'apparaît en cours de route", () => {
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8), seg(2.07, 0, 2.07, 8)], walls: envelope, texts: [], metresPerPoint: SCALE });
  const counts = PARTITION_STAGES.map((stage) => result.stageCounts[stage]);
  for (let i = 1; i < counts.length; i += 1) assert.ok(counts[i] <= counts[i - 1], `l'étape ${PARTITION_STAGES[i]} ne peut pas en compter plus que la précédente`);
  assert.equal(result.stageCounts.accepted, result.recovered.length);
});

test("tout candidat écarté a une ligne au journal — aucun ne disparaît en silence", () => {
  const result = recoverPartitions({ segments: [seg(2, 0, 2, 8), seg(2.07, 0, 2.07, 8), seg(4, 3, 4, 6), seg(4.07, 3, 4.07, 6)], walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.rejected.length, result.journeys.filter((journey) => journey.rejectedIn !== null).length);
});

// --- §3 : LE T, LE L, ET LE CROISEMENT ------------------------------------------------------------

test("une cloison en T — un seul about sur un mur, l'autre au MILIEU d'un autre — est retenue", () => {
  // Refend horizontal qui bute au milieu de la cloison verticale : aucune extrémité commune.
  const refend = [...envelope, wall("p", 4, 0, 4, 8)];
  const faces = [seg(4, 4, 9.9, 4), seg(4, 4.07, 9.9, 4.07)];
  const result = recoverPartitions({ segments: faces, walls: refend, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1, "un T se raccorde par le CORPS du mur, pas par son about");
});

test("un refend qui TRAVERSE un autre ouvrage compte comme raccordé", () => {
  const refend = [...envelope, wall("p", 4, 1, 4, 7)];
  const faces = [seg(2, 4, 8, 4), seg(2, 4.07, 8, 4.07)];
  const result = recoverPartitions({ segments: faces, walls: refend, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1);
});

test("l'ordre de lecture du PDF ne décide de rien : une cloison qui s'appuie sur une autre est retenue", () => {
  // La seconde s'appuie sur la première. Présentées dans l'ordre inverse, elles doivent sortir
  // identiques — c'est tout l'objet du point fixe.
  const a = [seg(4, 0, 4, 8), seg(4.07, 0, 4.07, 8)];
  const b = [seg(4, 4, 9.9, 4), seg(4, 4.07, 9.9, 4.07)];
  const direct = recoverPartitions({ segments: [...a, ...b], walls: envelope, texts: [], metresPerPoint: SCALE });
  const inverse = recoverPartitions({ segments: [...b, ...a], walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(direct.recovered.length, 2);
  assert.equal(inverse.recovered.length, direct.recovered.length, "le résultat ne dépend pas de l'ordre des traits");
});

// --- §4 : L'ÉTENDUE ARCHITECTURALE RÉELLE ---------------------------------------------------------

test("deux faces aux extrémités DÉCALÉES donnent un axe qui atteint les DEUX murs", () => {
  // Une face s'arrête au droit d'un jambage (y = 7), l'autre file jusqu'au mur (y = 8). Bornée au
  // recouvrement, la cloison était amputée et ne butait plus sur le mur du haut.
  const faces = [seg(4, 0, 4, 7), seg(4.07, 0, 4.07, 8)];
  const result = recoverPartitions({ segments: faces, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1);
  const [partition] = result.recovered;
  const ys = [partition.start.y, partition.end.y].sort((a, b) => a - b);
  assert.ok(ys[0] <= 0.05 && ys[1] >= 7.95, `l'axe doit courir d'un mur à l'autre, obtenu ${ys[0].toFixed(2)} → ${ys[1].toFixed(2)}`);
});

test("l'about d'une cloison est POSÉ sur l'axe du mur qu'elle rejoint, pas laissé sur sa face", () => {
  // Les deux faces s'arrêtent 10 cm avant l'axe du mur du bas (mur épais de 20 cm).
  const faces = [seg(4, 0.1, 4, 8), seg(4.07, 0.1, 4.07, 8)];
  const result = recoverPartitions({ segments: faces, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1);
  const ys = [result.recovered[0].start.y, result.recovered[0].end.y].sort((a, b) => a - b);
  assert.ok(ys[0] <= 0.02, `l'about doit rejoindre l'axe du mur, obtenu ${ys[0].toFixed(3)}`);
});

// --- UN TRAIT REPASSÉ RESTE UN TRAIT --------------------------------------------------------------

test("une planche qui REPASSE ses traits en deux encres ne voit pas double", () => {
  // Chaque face est tracée deux fois, dans deux rouges voisins : quatre traits pour un ouvrage.
  const faces = [
    seg(2, 0, 2, 8, "#c50000"), seg(2, 0, 2, 8, "#b20000"),
    seg(2.07, 0, 2.07, 8, "#c50000"), seg(2.07, 0, 2.07, 8, "#b20000"),
  ];
  const result = recoverPartitions({ segments: faces, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1, "quatre traits pour un ouvrage doivent faire UNE cloison");
  assert.ok(!result.rejected.some((item) => item.reason === "tile_grid"), "un trait repassé n'est pas un calepinage");
});

test("une même cloison ne sort jamais deux fois", () => {
  const faces = [seg(2, 0, 2, 8), seg(2.07, 0, 2.07, 8), seg(2.01, 0, 2.01, 8), seg(2.08, 0, 2.08, 8)];
  const result = recoverPartitions({ segments: faces, walls: envelope, texts: [], metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 1);
});

// --- §8 ET §9 : LES NOMS VALIDENT, ILS N'INVENTENT PAS ---------------------------------------------

test("un trait qui ne REFERME rien n'est pas retenu, même s'il coupe la ligne entre deux noms", () => {
  // Une oblique traverse la ligne joignant les deux noms sans refermer d'espace : c'est le profil
  // d'une ligne de faîtage, et c'est exactement ce qui avait fait PERDRE une pièce.
  const texts = [{ text: "Chambre 2", x: 3, y: 2 }, { text: "Chambre 3", x: 7, y: 6 }];
  const oblique = [seg(2, 6, 8, 2)];
  const result = recoverPartitions({ segments: oblique, walls: envelope, texts, metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 0, "couper la ligne entre deux noms ne prouve pas une séparation");
  assert.deepEqual(result.unresolvedLabelPairs, [["Chambre 2", "Chambre 3"]], "la contradiction part au parcours assisté");
});

test("chaque nom de pièce reçoit un état, et un motif PRÉCIS quand il n'est pas représenté", () => {
  const labels = [{ text: "Cuisine", point: { x: 2, y: 2 } }, { text: "Séjour", point: { x: 8, y: 2 } }, { text: "Terrasse", point: { x: 5, y: 20 } }];
  const rooms = [{ id: "r1", polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 0, y: 4 }] }];
  const extent = { minX: 0, maxX: 10, minY: 0, maxY: 8 };
  const fiches = diagnoseDocumentedSpaces(labels, rooms, [], extent);
  assert.equal(fiches.find((fiche) => fiche.label === "Cuisine")!.reason, "boundary_not_found");
  assert.deepEqual(fiches.find((fiche) => fiche.label === "Cuisine")!.sharedWith, ["Séjour"]);
  assert.equal(fiches.find((fiche) => fiche.label === "Terrasse")!.reason, "exterior_space");
  assert.ok(fiches.every((fiche) => fiche.represented || fiche.reason !== null), "« non détecté » n'est pas une raison");
});

test("un nom SEUL dans son espace est représenté, et ne porte aucun motif", () => {
  const labels = [{ text: "Cuisine", point: { x: 2, y: 2 } }, { text: "Séjour", point: { x: 8, y: 2 } }];
  const rooms = [
    { id: "r1", polygon: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }] },
    { id: "r2", polygon: [{ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 5, y: 4 }] },
  ];
  const fiches = diagnoseDocumentedSpaces(labels, rooms, []);
  assert.ok(fiches.every((fiche) => fiche.represented && fiche.reason === null));
});

test("un nom DANS l'emprise mais dans aucun espace clos ne se dit pas « extérieur »", () => {
  const fiches = diagnoseDocumentedSpaces([{ text: "Sdb", point: { x: 5, y: 5 } }], [], [], { minX: 0, maxX: 10, minY: 0, maxY: 8 });
  assert.equal(fiches[0].reason, "unresolved_geometry", "annoncer « extérieur » sur une pièce intérieure est un diagnostic faux");
});
