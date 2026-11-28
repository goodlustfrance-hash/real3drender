// LES MATIÈRES ÉCRITES SUR LES FAÇADES. Pages et bâtiments synthétiques : aucun fichier client.
import test from "node:test";
import assert from "node:assert/strict";
import { altitudeScale, applyFacadeFinishes, readFacadeFinishNotes, type FacadeFinishNote } from "../src/lib/architecture/facade-finish-reader.ts";
import type { ProjectPlan } from "../src/types/index.ts";

const text = (value: string, x: number, y: number, width = value.length * 4) => ({ text: value, x, y, width, height: 7 });
const segment = (ax: number, ay: number, bx: number, by: number) => ({ ax, ay, bx, by });
const source = (page: number) => ({ documentId: `facade-${page}`, page, label: "", sha256: "a".repeat(64) });
// Échelle 1/100 : 28,35 points par mètre ; ±0,00 à y = 500.
const yOf = (z: number) => 500 - z * 28.35;
const altitudes = [text("+0.00m", 900, yOf(0)), text("+4.65m", 900, yOf(4.65)), text("+8.10m", 900, yOf(8.1))];

test("l'échelle verticale d'une façade vient de ses cotes d'altitude, ou n'existe pas", () => {
  const zOf = altitudeScale(altitudes)!;
  assert.ok(Math.abs(zOf(yOf(6)) - 6) < 0.01);
  assert.equal(altitudeScale([altitudes[0]!]), null, "une seule cote ne donne pas d'échelle");
  assert.equal(altitudeScale([text("+0.00m", 0, 500), text("+4.65m", 0, 480), text("+8.10m", 0, 100)]), null, "des cotes qui ne s'alignent pas : deux dessins sur la page");
});

test("mention, flèche et hauteur visée : couleur sur trois lignes, bois, pierre ; les ouvrages ne sont pas des parements", () => {
  const page = {
    texts: [...altitudes,
      text("Habillage en Bois", 600, 240), text("Couleur", 820, 300), text("Rouge", 822, 309), text("Marrakech", 816, 318),
      text("Traitement en Pierre", 40, 400), text("Lamelles de bois", 300, 230), text("Garde corps en verre", 300, 330), text("Pergola en bois", 500, 380)],
    segments: [
      // Tablette sous « Habillage en Bois », puis flèche jusqu'à 8,30 m.
      segment(668, 249, 560, 249), segment(560, 249, 520, yOf(8.3)),
      // Tablette sous la couleur, flèche jusqu'à 2 m.
      segment(860, 327, 780, 327), segment(780, 327, 740, yOf(2)),
      // Pierre : tablette, flèche jusqu'à 1 m.
      segment(40, 409, 130, 409), segment(130, 409, 150, yOf(1)),
    ],
  };
  const notes = readFacadeFinishNotes(page, source(1));
  // « Garde corps en verre » n'habille aucun mur : la mention dit seulement que les garde-corps sont en verre.
  assert.deepEqual(notes.map((note) => note.kind).sort(), ["colour", "glass-guardrail", "stone", "wood"]);
  const byKind = Object.fromEntries(notes.map((note) => [note.kind, note]));
  assert.equal(byKind.colour!.colourName, "rouge marrakech");
  assert.ok(Math.abs(byKind.wood!.targetZ! - 8.3) < 0.05);
  assert.ok(Math.abs(byKind.colour!.targetZ! - 2) < 0.05);
  assert.equal(byKind.stone!.source.label, "Traitement en Pierre");
});

// Un bâtiment de 10 × 6 m sur deux niveaux et une terrasse de toiture ; un mur épais au pignon gauche.
const plan = (): ProjectPlan => {
  const levels = [{ id: "rdc", name: "RDC", index: 0, elevationZ: 0, height: 4.45, role: "floor" }, { id: "etage", name: "Étage", index: 1, elevationZ: 4.45, height: 3.45, role: "floor" }, { id: "toit", name: "Terrasse", index: 2, elevationZ: 7.9, height: 0.6, role: "roof_terrace" }];
  const walls = levels.flatMap((level) => [
    { id: `${level.id}-n`, start: { x: 0, y: 0 }, end: { x: 10, y: 0 }, thickness: 0.2 }, { id: `${level.id}-s`, start: { x: 0, y: 6 }, end: { x: 10, y: 6 }, thickness: 0.2 },
    { id: `${level.id}-w`, start: { x: 0, y: 0 }, end: { x: 0, y: 6 }, thickness: level.id === "rdc" ? 0.6 : 0.2 }, { id: `${level.id}-e`, start: { x: 10, y: 0 }, end: { x: 10, y: 6 }, thickness: 0.2 },
    { id: `${level.id}-cloison`, start: { x: 5, y: 0 }, end: { x: 5, y: 6 }, thickness: 0.1 },
  ].map((wall) => ({ ...wall, levelId: level.id, height: level.height })));
  const rooms = levels.flatMap((level) => [[0.1, 4.9], [5.1, 9.9]].map(([x0, x1], index) => ({ id: `${level.id}-room-${index}`, levelId: level.id, name: "Pièce", type: "other", polygon: [{ x: x0!, y: 0.1 }, { x: x1!, y: 0.1 }, { x: x1!, y: 5.9 }, { x: x0!, y: 5.9 }] })));
  return { schemaVersion: "1.0", unit: "m", levels, walls, rooms, doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 1, coordinateSystem: {} } as unknown as ProjectPlan;
};
const note = (kind: FacadeFinishNote["kind"], page: number, extra: Partial<FacadeFinishNote> = {}): FacadeFinishNote => ({ kind, label: kind, source: source(page), ...extra });

test("la couleur nommée habille les murs extérieurs, jamais une cloison ; un nom inconnu n'est pas appliqué", () => {
  const finishes = applyFacadeFinishes(plan(), [note("colour", 1, { colourName: "rouge marrakech", label: "Couleur Rouge Marrakech" }), note("colour", 2, { colourName: "rouge marrakech" })]);
  assert.equal(finishes.length, 12, "quatre murs extérieurs par niveau");
  assert.ok(finishes.every((finish) => finish.type === "documented-colour" && !finish.targetSurface.id.endsWith("cloison") && finish.confidence >= 0.8 && finish.sources.length === 2));
  assert.equal(finishes[0]!.sourceLabel, "Couleur Rouge Marrakech");
  assert.deepEqual(applyFacadeFinishes(plan(), [note("colour", 1, { colourName: "zinzolin nacré" })]), []);
});

test("le bois pointé dans le bandeau haut, sur deux façades, habille l'acrotère — pas l'étage ; sur une seule façade, rien", () => {
  const wood = (page: number, z: number) => note("wood", page, { targetZ: z, label: "Habillage en Bois" });
  const finishes = applyFacadeFinishes(plan(), [wood(1, 7.43), wood(3, 8.01)]);
  assert.deepEqual(finishes.map((finish) => finish.targetSurface.id).sort(), ["toit-e", "toit-n", "toit-s", "toit-w"]);
  assert.ok(finishes.every((finish) => finish.type === "wood"));
  assert.deepEqual(applyFacadeFinishes(plan(), [wood(1, 7.43)]), []);
  // Pointé à mi-hauteur de l'étage, il habille l'étage.
  assert.deepEqual(applyFacadeFinishes(plan(), [wood(1, 5.5), wood(2, 5.8)]).map((finish) => finish.targetSurface.id).sort(), ["etage-e", "etage-n", "etage-s", "etage-w"]);
});

test("la pierre habille le mur extérieur épais et l'emporte sur la teinte générale", () => {
  const finishes = applyFacadeFinishes(plan(), [note("colour", 1, { colourName: "blanc" }), note("stone", 1, { label: "Traitement en Pierre" })]);
  assert.equal(finishes.find((finish) => finish.targetSurface.id === "rdc-w")!.type, "stone");
  assert.equal(finishes.filter((finish) => finish.type === "stone").length, 1);
  assert.equal(finishes.length, 12);
});
