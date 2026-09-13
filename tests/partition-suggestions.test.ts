import assert from "node:assert/strict";
import test from "node:test";
import { recoverPartitions, refreshDocumentedSpaces, suggestionSignature } from "../src/lib/plan-import/partition-recovery.ts";
import {
  answerSuggestion, pendingSuggestions, suggestionDecisions, undoLastAssistedDecision, storedDecisions,
} from "../src/lib/architecture/assisted-review.ts";
import { recomputeRoomTopology } from "../src/lib/architecture/room-topology.ts";
import type { ExtractedWall, VectorSegment } from "../src/lib/plan-import/pdf-vector-walls.ts";
import type { PartitionSuggestion } from "../src/lib/plan-import/partition-recovery.ts";
import type { ProjectPlan, Wall } from "../src/types/index.ts";

const seg = (ax: number, ay: number, bx: number, by: number, colour = "#000000"): VectorSegment =>
  ({ ax, ay, bx, by, width: 0.71, colour, paint: 1 });
const wall = (id: string, x1: number, y1: number, x2: number, y2: number, thickness = 0.2): ExtractedWall =>
  ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, axis: Math.abs(x2 - x1) >= Math.abs(y2 - y1) ? "h" : "v" });
const SCALE = 1;
/** Enveloppe fermée de 10 × 8 m. */
const envelope: ExtractedWall[] = [
  wall("e1", 0, 0, 10, 0), wall("e2", 10, 0, 10, 8), wall("e3", 10, 8, 0, 8), wall("e4", 0, 8, 0, 0),
];
/** Deux pièces NOMMÉES dans le même espace ouvert : la contradiction qui déclenche la recherche. */
const deuxNoms = [{ text: "Chambre 2", x: 2.5, y: 4 }, { text: "Chambre 3", x: 7.5, y: 4 }];

// --- §1 : UN CANDIDAT REJETÉ AVEC PREUVE PARTIELLE DEVIENT UNE QUESTION ---------------------------

test("un trait qui ne referme pas l'espace n'est plus JETÉ : il devient une suggestion", () => {
  // Un trait vertical réel, raccordé au mur du bas, qui n'atteint pas celui du haut : il ne referme
  // rien, donc rien ne l'autorise à entrer d'office — mais il passe bel et bien entre les deux noms.
  const result = recoverPartitions({ segments: [seg(5, 0, 5, 6)], walls: envelope, texts: deuxNoms, metresPerPoint: SCALE });
  assert.equal(result.recovered.length, 0, "rien n'entre d'office : la preuve est incomplète");
  assert.equal(result.suggestions.length, 1, "et rien n'est perdu non plus : la question est posée");
  const [suggestion] = result.suggestions;
  assert.equal(suggestion.status, "USER_CONFIRMATION_REQUIRED");
  assert.deepEqual(suggestion.separates, ["Chambre 2", "Chambre 3"], "les noms viennent du dossier, pas du code");
  assert.ok(suggestion.evidence.includes("separates_labeled_spaces"));
});

test("la suggestion porte le TRAIT SOURCE du document, et pas seulement la cloison proposée", () => {
  const [suggestion] = recoverPartitions({ segments: [seg(5, 0, 5, 6)], walls: envelope, texts: deuxNoms, metresPerPoint: SCALE }).suggestions;
  assert.ok(suggestion.source, "sans le trait source, la proposition serait invérifiable");
  assert.equal(Math.round(suggestion.source.start.x), 5);
  assert.ok(suggestion.thickness > 0, "une épaisseur mesurée sur la planche, jamais zéro");
});

test("sans AUCUN trait entre les deux noms, aucune suggestion n'est fabriquée", () => {
  const result = recoverPartitions({ segments: [], walls: envelope, texts: deuxNoms, metresPerPoint: SCALE });
  assert.equal(result.suggestions.length, 0, "on ne propose jamais une ligne que le document ne dessine pas");
  assert.deepEqual(result.unresolvedLabelPairs, [["Chambre 2", "Chambre 3"]]);
});

// --- §5 : NE PAS PROPOSER DU BRUIT ---------------------------------------------------------------

test("une LIGNE DE FAÎTAGE n'est pas proposée : aucune maçonnerie ne va dans sa direction", () => {
  // L'oblique traverse la ligne joignant les deux noms et bute sur l'enveloppe par ses deux abouts :
  // elle réunit toutes les preuves qu'on sait vérifier. Ce qui la trahit est qu'AUCUN mur du plan ne
  // suit cette direction. Mesuré sur une planche réelle, une telle oblique faisait perdre une pièce.
  const result = recoverPartitions({ segments: [seg(0, 0, 10, 8)], walls: envelope, texts: deuxNoms, metresPerPoint: SCALE });
  assert.equal(result.suggestions.length, 0, "une arête de toiture n'est pas une question à poser");
});

test("sur un plan qui a de VRAIS murs obliques, une cloison oblique reste proposable", () => {
  // La règle ne bannit pas l'oblique : elle demande que le BÂTIMENT emploie déjà cette direction.
  // Ici un pan de façade file en biais sur 12,8 m ; la cloison proposée lui est parallèle et plus
  // courte. Rien ne la distingue d'une cloison orthogonale sur un plan orthogonal.
  const grand: ExtractedWall[] = [
    wall("g1", 0, 0, 20, 0), wall("g2", 20, 0, 20, 16), wall("g3", 20, 16, 0, 16), wall("g4", 0, 16, 0, 0),
    wall("pan", 0, 0, 10, 8),
  ];
  const noms = [{ text: "Chambre 2", x: 11, y: 4 }, { text: "Chambre 3", x: 16, y: 1 }];
  const result = recoverPartitions({ segments: [seg(10, 0, 17.5, 6)], walls: grand, texts: noms, metresPerPoint: SCALE });
  assert.equal(result.suggestions.length, 1, "le dessin valide ses propres directions");
});

test("un trait rattaché à RIEN n'est pas proposé — c'est du mobilier, pas une séparation", () => {
  const result = recoverPartitions({ segments: [seg(5, 3, 5, 5)], walls: envelope, texts: deuxNoms, metresPerPoint: SCALE });
  assert.equal(result.suggestions.length, 0);
});

test("le nombre de questions reste court : une seule par contradiction", () => {
  // Cinq traits verticaux traversent tous la ligne entre les deux noms. On n'en propose qu'un.
  const nombreux = [seg(4, 0, 4, 6), seg(4.5, 0, 4.5, 6), seg(5, 0, 5, 6), seg(5.5, 0, 5.5, 6), seg(6, 0, 6, 6)];
  const result = recoverPartitions({ segments: nombreux, walls: envelope, texts: deuxNoms, metresPerPoint: SCALE });
  assert.ok(result.suggestions.length <= 1, `quatre bonnes questions valent mieux que cinquante (obtenu ${result.suggestions.length})`);
});

test("la signature d'une séparation ne dépend pas du sens de lecture", () => {
  const a = suggestionSignature({ x: 1, y: 2 }, { x: 3, y: 4 });
  assert.equal(a, suggestionSignature({ x: 3, y: 4 }, { x: 1, y: 2 }));
});

// --- §3 : LES TROIS RÉPONSES ----------------------------------------------------------------------

let serial = 0;
const planWall = (x1: number, y1: number, x2: number, y2: number): Wall => {
  serial += 1;
  return { id: `w${serial}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.2, thicknessStatus: "known", height: 2.5, baseElevationZ: 0, levelId: "level-0", confidence: 1 };
};
const suggestion: PartitionSuggestion = {
  id: suggestionSignature({ x: 5, y: 0 }, { x: 5, y: 8 }),
  start: { x: 5, y: 0 }, end: { x: 5, y: 8 }, thickness: 0.07, colour: "#000000",
  source: { start: { x: 5, y: 0 }, end: { x: 5, y: 6 } },
  separates: ["Chambre 2", "Chambre 3"], status: "USER_CONFIRMATION_REQUIRED",
  evidence: ["separates_labeled_spaces", "connects_structural_walls", "consistent_partition_thickness"],
};
function plan(): ProjectPlan {
  serial = 0;
  return {
    schemaVersion: "1.0",
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    unit: "m", levels: [{ id: "level-0", name: "RDC", index: 0, elevationZ: 0, height: 2.5, unit: "m" }],
    rooms: [], walls: [planWall(0, 0, 10, 0), planWall(10, 0, 10, 8), planWall(10, 8, 0, 8), planWall(0, 8, 0, 0)],
    doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1,
    partitionSuggestions: [suggestion],
  } as unknown as ProjectPlan;
}

test("OUI pose le mur, avec l'épaisseur MESURÉE et une provenance utilisateur", () => {
  const before = plan();
  const after = answerSuggestion(before, suggestion.id, "yes", "moi", "2026-01-01T00:00:00Z");
  assert.equal(after.walls.length, before.walls.length + 1);
  const added = after.walls[after.walls.length - 1];
  assert.equal(added.thickness, 0.07, "l'épaisseur vient du trait, pas de la médiane du plan");
  assert.equal(added.provenance?.source, "user");
  assert.equal(added.confidence, 1);
});

test("OUI sépare réellement : l'espace unique devient deux pièces", () => {
  const before = plan();
  const start = recomputeRoomTopology(before);
  assert.equal(start.rooms.length, 1);
  const after = answerSuggestion({ ...before, rooms: start.rooms }, suggestion.id, "yes", "moi", "2026-01-01T00:00:00Z");
  const topology = recomputeRoomTopology(after);
  assert.equal(topology.rooms.length, 2, "confirmer une séparation doit faire apparaître la pièce");
  assert.equal(topology.lost, 0);
});

test("NON ne touche à aucune géométrie, et la question ne revient jamais", () => {
  const before = plan();
  const after = answerSuggestion(before, suggestion.id, "no", "moi", "2026-01-01T00:00:00Z");
  assert.deepEqual(after.walls, before.walls, "un refus ne modifie rien");
  assert.equal(pendingSuggestions(after).length, 0, "et il est retenu : on ne repropose pas un refus");
  assert.equal(suggestionDecisions(after)[0].answer, "no");
});

test("JE NE SAIS PAS laisse le plan intact et ne fait pas tourner la question en boucle", () => {
  const after = answerSuggestion(plan(), suggestion.id, "unknown", "moi", "2026-01-01T00:00:00Z");
  assert.equal(after.walls.length, 4);
  assert.equal(pendingSuggestions(after).length, 0);
  assert.equal(suggestionDecisions(after)[0].answer, "unknown");
});

test("une suggestion déjà tranchée ne se répond pas deux fois", () => {
  const after = answerSuggestion(plan(), suggestion.id, "no", "moi", "t");
  assert.throws(() => answerSuggestion(after, suggestion.id, "yes", "moi", "t"), /ALREADY_DECIDED/);
});

test("une suggestion inconnue est refusée : la géométrie ne vient jamais de la requête", () => {
  assert.throws(() => answerSuggestion(plan(), "n'importe quoi", "yes", "moi", "t"), /QUESTION_UNKNOWN/);
  assert.throws(() => answerSuggestion(plan(), suggestion.id, "peut-être" as never, "moi", "t"), /ANSWER_NOT_ALLOWED_FOR_QUESTION/);
  assert.throws(() => answerSuggestion(plan(), suggestion.id, "yes", "", "t"), /ACTOR_REQUIRED/);
});

// --- ANNULER ROUVRE LA QUESTION -------------------------------------------------------------------

test("ANNULER une séparation confirmée retire le mur ET repose la question", () => {
  const accepted = answerSuggestion(plan(), suggestion.id, "yes", "moi", "2026-01-01T00:00:00Z");
  assert.equal(pendingSuggestions(accepted).length, 0);
  assert.equal(storedDecisions(accepted).length, 1);
  const undone = undoLastAssistedDecision(accepted);
  assert.equal(undone.walls.length, 4, "le mur est retiré");
  assert.equal(pendingSuggestions(undone).length, 1, "sans cela, la question restait « déjà répondue » pour toujours");
});

// --- LE DIAGNOSTIC SUIT LA CORRECTION -------------------------------------------------------------

test("une pièce devenue séparée cesse d'être annoncée comme manquante", () => {
  const avant = [
    { label: "Cuisine", point: { x: 2, y: 2 }, spaceId: "r1", represented: false, sharedWith: ["Séjour"], reason: "ambiguous_partition" as const },
    { label: "Séjour", point: { x: 8, y: 2 }, spaceId: "r1", represented: false, sharedWith: ["Cuisine"], reason: "ambiguous_partition" as const },
  ];
  const apres = refreshDocumentedSpaces(avant, [
    { id: "r1", polygon: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 4 }, { x: 0, y: 4 }] },
    { id: "r2", polygon: [{ x: 5, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 5, y: 4 }] },
  ]);
  assert.ok(apres.every((space) => space.represented), "le manque annoncé n'existe plus : il ne doit plus être annoncé");
});

test("une raison PRÉCISE déjà établie n'est pas remplacée par une plus vague", () => {
  // Les traits candidats ne sont pas conservés dans le plan : sans eux, « ambiguous_partition » ne
  // peut pas être re-prouvé. Le rafraîchissement ne doit pas pour autant perdre ce qu'on savait.
  const avant = [
    { label: "Cuisine", point: { x: 2, y: 2 }, spaceId: "r1", represented: false, sharedWith: ["Séjour"], reason: "ambiguous_partition" as const },
    { label: "Séjour", point: { x: 4, y: 2 }, spaceId: "r1", represented: false, sharedWith: ["Cuisine"], reason: "ambiguous_partition" as const },
  ];
  const rooms = [{ id: "r1", polygon: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 4 }, { x: 0, y: 4 }] }];
  for (const space of refreshDocumentedSpaces(avant, rooms)) assert.equal(space.reason, "ambiguous_partition");
});
