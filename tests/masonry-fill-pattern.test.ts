import assert from "node:assert/strict";
import test from "node:test";
import {
  buildVectorGeometry, structuralWalls, type ExtractedWall, type VectorSegment,
  PATTERN_MIN_LINES, PATTERN_PITCH_MAX_M, MAX_PARTITION_THICKNESS_M, PARTITION_SINGLE_SUPPORT_M,
} from "../src/lib/plan-import/pdf-vector-walls.ts";

// UN CALEPINAGE N'EST PAS DE LA MAÇONNERIE, ET UNE CLOISON N'EST PAS TOUJOURS TRACÉE COMME UN MUR.
//
// Mesuré sur une planche RDC réelle au 1/75 : le carrelage d'une terrasse et d'un porche s'apparie
// en « murs » parfaits — deux traits parallèles à 21 cm — et relève à lui seul plus de maçonnerie
// que la maison entière. La couche du MOBILIER gagnait donc le classement des encres contre celle
// qui porte les façades. Sur la même planche, aucune couche ne contient à la fois l'enveloppe
// (grise, pochée) et les cloisons de distribution (noires, 7 cm) : la lecture rendait la maison
// sans une seule pièce fermée.
//
// Ce que ces tests fixent : on écarte les TRAMES et rien d'autre — deux cloisons parallèles
// restent des murs —, et on ne relève de cloison que dedans, et que si le gros œuvre la confirme.

const wall = (id: string, axis: "h" | "v", fixed: number, lo: number, hi: number, thickness = 0.1): ExtractedWall =>
  axis === "h"
    ? { id, axis, thickness, start: { x: lo, y: fixed }, end: { x: hi, y: fixed } }
    : { id, axis, thickness, start: { x: fixed, y: lo }, end: { x: fixed, y: hi } };

/** Une pièce carrée, murs pleins : le cadre que toute lecture doit rendre. */
const enclosure = (size: number, thickness: number): ExtractedWall[] => [
  wall("n", "h", 0, 0, size, thickness), wall("s", "h", size, 0, size, thickness),
  wall("o", "v", 0, 0, size, thickness), wall("e", "v", size, 0, size, thickness),
];

test("une trame de lignes coextensives n'est pas de la maçonnerie, même posée dans une pièce", () => {
  const trame = Array.from({ length: PATTERN_MIN_LINES }, (_, index) =>
    wall(`t${index}`, "h", 1 + index * 0.4, 0, 6, 0.1));
  const { kept, droppedParallel } = structuralWalls([...enclosure(6, 0.2), ...trame]);
  assert.equal(droppedParallel.length, PATTERN_MIN_LINES, "les cinq lignes de la trame sont écartées");
  assert.equal(kept.length, 4, "et les quatre murs de la pièce restent");
});

test("deux cloisons parallèles restent des murs : ce n'est pas une trame", () => {
  const cloisons = [wall("c1", "h", 2, 0, 6), wall("c2", "h", 4, 0, 6)];
  const { kept } = structuralWalls([...enclosure(6, 0.2), ...cloisons]);
  assert.equal(kept.length, 6, "rien n'est écarté sous le seuil de répétition");
});

test("des refends au même pas mais d'étendues différentes ne sont pas une trame", () => {
  const refends = Array.from({ length: PATTERN_MIN_LINES + 2 }, (_, index) =>
    wall(`r${index}`, "h", 1 + index * 0.5, 0, 1 + index * 0.8, 0.1));
  const { droppedParallel } = structuralWalls([...enclosure(8, 0.2), ...refends]);
  assert.equal(droppedParallel.length, 0, "une trame se reconnaît à ce qu'elle se répète À L'IDENTIQUE");
});

test("une trame trop lâche reste de la maçonnerie : l'entraxe d'un motif est serré", () => {
  const pas = PATTERN_PITCH_MAX_M * 2;
  const lignes = Array.from({ length: PATTERN_MIN_LINES }, (_, index) =>
    wall(`l${index}`, "h", 1 + index * pas, 0, 6, 0.1));
  const { droppedParallel } = structuralWalls([...enclosure(6 + PATTERN_MIN_LINES * pas, 0.2), ...lignes]);
  assert.equal(droppedParallel.length, 0, `au-delà de ${PATTERN_PITCH_MAX_M} m d'entraxe, cinq murs parallèles sont des murs`);
});

/** Deux nus parallèles, tracés en morceaux comme sur une planche réelle. */
function band(colour: string, width: number, axis: "h" | "v", fixed: number, lo: number, hi: number, thickness: number): VectorSegment[] {
  const segments: VectorSegment[] = [];
  for (const offset of [0, thickness]) {
    for (let piece = 0; piece < 4; piece += 1) {
      const from = lo + ((hi - lo) * piece) / 4, to = lo + ((hi - lo) * (piece + 1)) / 4;
      segments.push(axis === "h"
        ? { colour, width, ax: from, ay: fixed + offset, bx: to, by: fixed + offset, paint: 0 }
        : { colour, width, ax: fixed + offset, ay: from, bx: fixed + offset, by: to, paint: 0 });
    }
  }
  return segments;
}

const METRES_PER_POINT = 0.02;
const m = (metres: number) => metres / METRES_PER_POINT;

/** Une enveloppe grise pochée de 10 × 10 m, épaisse de 20 cm. */
function envelope(): VectorSegment[] {
  return [
    ...band("#3b3b3b", 0.7, "h", 0, 0, m(10), m(0.2)),
    ...band("#3b3b3b", 0.7, "h", m(9.8), 0, m(10), m(0.2)),
    ...band("#3b3b3b", 0.7, "v", 0, 0, m(10), m(0.2)),
    ...band("#3b3b3b", 0.7, "v", m(9.8), 0, m(10), m(0.2)),
  ];
}

test("une cloison d'une AUTRE encre que l'enveloppe est relevée quand ses deux abouts butent", () => {
  const segments = [...envelope(), ...band("#000000", 0.5, "v", m(5), m(0.2), m(9.8), m(0.08))];
  const geometry = buildVectorGeometry(segments, METRES_PER_POINT, "L", { overall: [10] });
  assert.ok(geometry, "la lecture aboutit");
  const cloison = geometry.walls.find((candidate) => candidate.thickness <= MAX_PARTITION_THICKNESS_M && candidate.axis === "v");
  assert.ok(cloison, "la cloison noire entre deux murs gris est relevée");
});

test("une chaîne de cotes hors de l'enveloppe n'est jamais une cloison", () => {
  const dehors = m(14);
  const segments = [...envelope(), ...band("#000000", 0.5, "v", dehors, m(0.2), m(9.8), m(0.08))];
  const geometry = buildVectorGeometry(segments, METRES_PER_POINT, "L", { overall: [10] });
  assert.ok(geometry, "la lecture aboutit");
  assert.equal(geometry.walls.filter((candidate) => Math.min(candidate.start.x, candidate.end.x) > 11).length, 0,
    "rien n'est relevé au-delà de l'emprise du gros œuvre");
});

test("un fragment court qui ne bute que d'un côté n'est pas une cloison", () => {
  const court = PARTITION_SINGLE_SUPPORT_M / 2;
  const segments = [...envelope(), ...band("#000000", 0.5, "v", m(5), m(0.2), m(0.2 + court), m(0.08))];
  const geometry = buildVectorGeometry(segments, METRES_PER_POINT, "L", { overall: [10] });
  assert.ok(geometry, "la lecture aboutit");
  assert.equal(geometry.walls.filter((candidate) => candidate.thickness <= MAX_PARTITION_THICKNESS_M).length, 0,
    "un retour de placard n'est pas un mur");
});
