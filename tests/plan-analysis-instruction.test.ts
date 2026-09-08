import assert from "node:assert/strict";
import test from "node:test";
import { instruction, instructionPhaseA, buildSemanticInstruction } from "../src/lib/plan-analysis-provider.ts";
import { validateAndNormalizePlan } from "../src/lib/plan-analysis.ts";

// Ces tests vérifient uniquement le CONTENU du prompt partagé par les deux providers (contrat
// imposé au modèle), pas un comportement runtime : aucun appel réseau, aucune clé API.

test("le prompt impose la forme exacte {x,y} et interdit les valeurs non numériques ou hors unité", () => {
  assert.match(instruction, /\{"x":\s*number,\s*"y":\s*number\}/);
  assert.match(instruction, /nombres finis, positifs ou nuls/);
  assert.match(instruction, /jamais en pixels/);
  assert.match(instruction, /n'utilise jamais null, une chaîne vide, un tableau/);
});

test("le prompt impose que les coordonnées restent dans les bornes de dimensions quand il est fourni", () => {
  assert.match(instruction, /dimensions\.width/);
  assert.match(instruction, /dimensions\.height/);
});

test("le prompt impose name/type non vides et une position conforme pour chaque room", () => {
  assert.match(instruction, /room doit obligatoirement avoir un name non vide, un type non vide et une position conforme/);
});

test("le prompt impose start/end conformes pour chaque wall et une position conforme pour chaque ouverture", () => {
  assert.match(instruction, /wall doit obligatoirement avoir un start et un end conformes/);
  assert.match(instruction, /door, window et opening doit obligatoirement avoir une position conforme/);
});

test("le prompt demande une structure minimale conforme plutôt qu'une valeur arbitraire en cas d'incertitude", () => {
  assert.match(instruction, /structure minimale conforme plutôt qu'une valeur arbitraire/);
});

test("le prompt conserve le contrat dimensions déjà validé (optionnel, positif, omis si incertain)", () => {
  assert.match(instruction, /omets complètement le champ dimensions/);
});

test("le prompt demande explicitement la détection de tous les éléments architecturaux visibles", () => {
  assert.match(instruction, /murs extérieurs/);
  assert.match(instruction, /cloisons intérieures/);
  assert.match(instruction, /sens d'ouverture/);
  assert.match(instruction, /fenêtres/);
  assert.match(instruction, /autres ouvertures/);
});

test("le prompt interdit explicitement d'inventer un élément incertain pour remplir un tableau", () => {
  assert.match(instruction, /N'invente et ne devine jamais un mur, une porte, une fenêtre ou une ouverture/);
  assert.match(instruction, /un tableau vide .* est préférable à un élément halluciné/);
});

test("le prompt rééquilibre l'interdiction d'halluciner avec une obligation symétrique de détecter les éléments réellement visibles", () => {
  assert.match(instruction, /tous les murs clairement visibles doivent être détectés/);
  assert.match(instruction, /toutes les cloisons clairement visibles/);
  assert.match(instruction, /walls: \[\] alors que des murs sont clairement visibles constitue une extraction incomplète/);
  assert.match(instruction, /porte ou une fenêtre clairement visible constitue également une extraction incomplète/);
  assert.match(instruction, /Un tableau vide n'est approprié que lorsqu'aucun élément de cette catégorie n'est réellement identifiable/);
});

test("le prompt impose la stratégie polygon/dimensions pour la géométrie d'une room : un seul des deux, jamais les deux, jamais inventé", () => {
  assert.match(instruction, /un seul des deux suffit, jamais les deux à la fois/);
  assert.match(instruction, /liste ORDONNÉE d'au moins 3 sommets/);
  assert.match(instruction, /qui ne se croise jamais elle-même/);
  assert.match(instruction, /room\.dimensions.*strictement positif/);
  assert.match(instruction, /n'invente jamais un polygon ou des dimensions/);
});

// Ce pruning reproduit exactement l'adaptateur pruneNullFields de plan-analysis-provider.ts (non
// exporté) : un champ nullable du Structured Output (null) doit être traduit en absence avant
// d'atteindre validateAndNormalizePlan, qui traite un champ optionnel comme absent, jamais comme
// null (voir plan-analysis.ts, dimensionsAreValid).
function stripNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripNulls);
  if (value && typeof value === "object") { const result: Record<string, unknown> = {}; for (const [key, entry] of Object.entries(value as Record<string, unknown>)) if (entry !== null) result[key] = stripNulls(entry); return result; }
  return value;
}

test("le prompt inclut un exemple JSON minimal qui est lui-même un ProjectPlan valide (pièce avec polygon, mur, ouverture conformes)", () => {
  const match = instruction.match(/Exemple minimal conforme[^\n]*\n(\{[^\n]+\})/);
  assert.ok(match, "aucun exemple JSON trouvé dans le prompt");
  const example = JSON.parse(match![1]);
  assert.equal(example.unit, "m");
  assert.equal(example.rooms.length, 1);
  assert.ok(example.rooms[0].name?.length > 0);
  assert.ok(example.rooms[0].type?.length > 0);
  assert.deepEqual(Object.keys(example.rooms[0].position).sort(), ["x", "y"]);
  assert.ok(Array.isArray(example.rooms[0].polygon) && example.rooms[0].polygon.length >= 3);
  assert.equal(example.rooms[0].dimensions, null);
  assert.equal(example.walls.length, 1);
  assert.deepEqual(Object.keys(example.walls[0].start).sort(), ["x", "y"]);
  assert.deepEqual(Object.keys(example.walls[0].end).sort(), ["x", "y"]);
  assert.equal(example.doors.length, 1);
  assert.deepEqual(Object.keys(example.doors[0].position).sort(), ["x", "y"]);
  // L'exemple donné au modèle doit, une fois les null traduits en absence (comme le fait le
  // provider structuré en conditions réelles), passer le validateur métier réel : aucune
  // divergence entre ce qu'on demande dans le prompt et ce que normalizeProjectPlan accepte.
  assert.doesNotThrow(() => validateAndNormalizePlan(stripNulls(example)));
});

// --- instructionPhaseA (pipeline OpenRouter en deux phases) -------------------------------------
// Ces tests vérifient uniquement le CONTENU du prompt de la Phase A (géométrie), distinct de
// `instruction` ci-dessus (toujours utilisé tel quel par OpenAI, appel unique, inchangé).

test("instructionPhaseA ne demande ni name/type de room, ni classification door/window des ouvertures", () => {
  assert.match(instructionPhaseA, /UNIQUEMENT sur la géométrie/);
  assert.match(instructionPhaseA, /classification des ouvertures/);
  assert.doesNotMatch(instructionPhaseA, /les portes,/);
  assert.doesNotMatch(instructionPhaseA, /les fenêtres ;/);
});

test("instructionPhaseA impose hostWallId/positionOnWall/width/height/elevationZ/levelId pour chaque ouverture, jamais de position directe", () => {
  assert.match(instructionPhaseA, /hostWallId \(l'id exact d'un mur réellement présent dans le tableau walls\)/);
  assert.match(instructionPhaseA, /positionOnWall \(position normalisée entre 0 et 1/);
  assert.match(instructionPhaseA, /elevationZ \(élévation du bord inférieur/);
  assert.match(instructionPhaseA, /levelId si plusieurs niveaux existent/);
  assert.match(instructionPhaseA, /hostWallId valide, une positionOnWall entre 0 et 1, ainsi qu'une width et une height strictement positives/);
});

test("instructionPhaseA demande d'omettre une ouverture plutôt que de deviner mur hôte/position/largeur", () => {
  assert.match(instructionPhaseA, /omets entièrement cette ouverture plutôt que de deviner ces valeurs/);
});

test("instructionPhaseA conserve la stratégie polygon/dimensions et la règle symétrique de détection déjà validées", () => {
  assert.match(instructionPhaseA, /un seul des deux suffit, jamais les deux à la fois/);
  assert.match(instructionPhaseA, /tous les murs clairement visibles doivent être détectés/);
});

// --- buildSemanticInstruction (Phase B) ---------------------------------------------------------

test("buildSemanticInstruction embarque les rooms et openings fournis, jamais une géométrie inventée", () => {
  const text = buildSemanticInstruction(
    [{ id: "room-1", position: { x: 1, y: 1 } }],
    [{ id: "opening-1", hostWallId: "wall-1", positionOnWall: 0.5, width: 0.9, height: 2.1, elevationZ: 0 }],
  );
  assert.match(text, /UNIQUEMENT sur l'identification sémantique des pièces et sur la classification des ouvertures/);
  assert.match(text, /Ne modifie et ne redétecte jamais leur géométrie, ni aucun mur ou niveau/);
  assert.ok(text.includes('"room-1"'));
  assert.ok(text.includes('"opening-1"'));
  assert.ok(text.includes('"wall-1"'));
});

test("buildSemanticInstruction interdit explicitement de modifier la géométrie d'une ouverture lors de sa classification", () => {
  const text = buildSemanticInstruction([], []);
  assert.match(text, /ne modifie jamais la position, la largeur, la hauteur, le mur hôte ou le niveau d'une ouverture : tu ne fais que la classifier/);
  assert.match(text, /"semanticType": "door" \| "window" \| "opening"/);
  assert.match(text, /une ouverture non classifiée reste une "opening" générique/);
});
