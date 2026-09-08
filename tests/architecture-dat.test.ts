// Coupes / façades réellement exploitées + DAT PDF (ticket « COUPES / FAÇADES + DAT PDF »).
//
// Tests ciblés sur ce qui décide si la fonctionnalité tient debout :
//   - une cote de coupe entre RÉELLEMENT dans la géométrie (le Z change) ;
//   - une contradiction n'est jamais tranchée en silence ;
//   - une coupe ne crée jamais un niveau ;
//   - le bouton produit un VRAI PDF, structuré, sans page vide ;
//   - une nouvelle génération n'écrase pas la précédente ;
//   - le logo d'un cabinet reste privé.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Buffer } from "node:buffer";
import type { ProjectPlan } from "../src/types/index.ts";
import { crossCheckVerticalConstraints, type ElevationReading, type SectionReading } from "../src/lib/architecture/vertical-constraints.ts";
import { assembleMultiLevelPlan } from "../src/lib/projects/multi-level-plan.ts";
import { createSceneEdits } from "../src/lib/3d/scene-edits.ts";
import { buildDatBuilding, buildFacade, buildSection } from "../src/lib/dat/dat-geometry.ts";
import { renderDat, EMPTY_DAT_META, datFilename } from "../src/lib/dat/dat-document.ts";
import { createFileDatStore } from "../src/lib/dat/dat-store.ts";
import { createFileCabinetStore } from "../src/lib/cabinet/cabinet-store.ts";
import { EMPTY_CABINET_IDENTITY, sanitizeCabinetIdentity } from "../src/lib/cabinet/cabinet-identity.ts";

function planWith(walls: Array<[number, number, number, number]>, options: { height?: number; known?: boolean } = {}): ProjectPlan {
  const height = options.height ?? 2.5;
  return {
    schemaVersion: "1.0", unit: "m", confidence: 0.9,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [{ id: "level-0", name: "Niveau 0", index: 0, elevationZ: 0, height, heightStatus: options.known ? "known" : "preview-default", unit: "m" }],
    rooms: [{ id: "room-0", name: "Séjour", type: "living", position: { x: 4, y: 3 }, estimatedArea: 24, polygon: [{ x: 0.2, y: 0.2 }, { x: 7.8, y: 0.2 }, { x: 7.8, y: 5.8 }, { x: 0.2, y: 5.8 }], confidence: 1 }],
    walls: walls.map(([x1, y1, x2, y2], index) => ({ id: `wall-${index}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thicknessStatus: "known", thickness: 0.2, height, heightStatus: options.known ? "known" : "preview-default", baseElevationZ: 0, confidence: 1 })),
    doors: [{ id: "door-0", type: "door", hostWallId: "wall-0", position: { x: 2, y: 0 }, width: 0.9, confidence: 1 }],
    windows: [{ id: "window-0", type: "window", hostWallId: "wall-2", position: { x: 4, y: 6 }, width: 1.4, confidence: 1 }],
    openings: [], stairs: [], detectedElements: [],
  } as unknown as ProjectPlan;
}

const RECTANGLE: Array<[number, number, number, number]> = [[0, 0, 8, 0], [8, 0, 8, 6], [8, 6, 0, 6], [0, 6, 0, 0]];

function sectionReading(over: Partial<SectionReading> = {}): SectionReading {
  return { documentId: "doc-coupe", documentName: "Coupe AA.pdf", levels: [], openings: [], confidence: 0.85, ...over };
}
function elevationReading(over: Partial<ElevationReading> = {}): ElevationReading {
  return { documentId: "doc-facade", documentName: "Facade Sud.jpg", orientation: "sud", openings: [], confidence: 0.8, ...over };
}

const LEVELS = [
  { level: "0", name: "RDC", height: 2.5, heightKnown: false, habitable: true },
  { level: "1", name: "Étage 1", height: 2.5, heightKnown: false, habitable: true },
];

test("une cote de coupe remplace une hauteur estimée et garde son origine", () => {
  const constraints = crossCheckVerticalConstraints({
    levels: LEVELS,
    sections: [sectionReading({ levels: [{ level: "0", ceilingHeight: 2.8, slabThickness: 0.25 }, { level: "1", ceilingHeight: 2.6 }], terrainOffset: -0.15, ridgeHeight: 2.9, roofPitchDegrees: 35, openings: [{ level: "0", sillHeight: 0.95, height: 2.15 }] })],
    elevations: [],
  });
  assert.equal(constraints.levelHeights["0"].value, 2.8);
  assert.equal(constraints.levelHeights["0"].origin, "section");
  assert.equal(constraints.levelHeights["0"].documentName, "Coupe AA.pdf");
  assert.equal(constraints.levelHeights["0"].confidence, 0.85);
  assert.equal(constraints.slabThickness["0"].value, 0.25);
  assert.equal(constraints.terrainOffset?.value, -0.15);
  assert.equal(constraints.roof.pitchDegrees?.value, 35);
  assert.equal(constraints.openings["0"].sillHeight?.value, 0.95);
  // Le plan n'avait rien coté : il n'y a aucune contradiction à signaler.
  assert.deepEqual(constraints.inconsistencies, []);
  // Une cote absurde (0,3 m sous plafond) n'entre jamais dans le modèle.
  const absurd = crossCheckVerticalConstraints({ levels: LEVELS, sections: [sectionReading({ levels: [{ level: "0", ceilingHeight: 0.3 }] })], elevations: [] });
  assert.equal(absurd.levelHeights["0"], undefined);
});

test("une contradiction entre plan et coupe est affichée, jamais résolue en silence", () => {
  const cotedLevels = [{ ...LEVELS[0], height: 2.7, heightKnown: true }, LEVELS[1]];
  // Lecture FIABLE : la cote explicite gagne, et l'écart reste affiché.
  const reliable = crossCheckVerticalConstraints({ levels: cotedLevels, sections: [sectionReading({ confidence: 0.9, levels: [{ level: "0", ceilingHeight: 2.85 }] })], elevations: [] });
  assert.equal(reliable.levelHeights["0"].value, 2.85);
  assert.equal(reliable.inconsistencies.length, 1);
  assert.equal(reliable.inconsistencies[0].resolution, "document");
  assert.equal(reliable.inconsistencies[0].planValue, 2.7);
  assert.equal(reliable.inconsistencies[0].documentValue, 2.85);

  // Lecture INCERTAINE : rien n'est appliqué, on demande confirmation.
  const doubtful = crossCheckVerticalConstraints({ levels: cotedLevels, sections: [sectionReading({ confidence: 0.4, levels: [{ level: "0", ceilingHeight: 2.85 }] })], elevations: [] });
  assert.equal(doubtful.levelHeights["0"].value, 2.7);
  assert.equal(doubtful.levelHeights["0"].origin, "plan");
  assert.equal(doubtful.inconsistencies[0].resolution, "confirm");
});

test("une coupe ou une façade ne crée jamais un niveau", () => {
  const constraints = crossCheckVerticalConstraints({
    levels: LEVELS,
    sections: [sectionReading({ levels: [{ level: "0", ceilingHeight: 2.8 }, { level: "2", ceilingHeight: 2.6 }] })],
    elevations: [elevationReading({ floorCount: 3 })],
  });
  assert.equal(constraints.levelHeights["2"], undefined);
  assert.equal(constraints.ignored.length, 1);
  assert.equal(constraints.ignored[0].level, "2");
  // La façade ne fabrique pas le niveau manquant : elle signale l'écart.
  const floorIssue = constraints.inconsistencies.find((issue) => issue.id.startsWith("floor-count"));
  assert.ok(floorIssue);
  assert.equal(floorIssue.resolution, "confirm");
  assert.equal(floorIssue.documentValue, 3);
  assert.equal(floorIssue.planValue, 2);
});

test("la coupe influence RÉELLEMENT le Z du bâtiment reconstruit", () => {
  const sources = [
    { level: 0 as const, name: "RDC", plan: planWith(RECTANGLE) },
    { level: 1 as const, name: "Étage 1", plan: planWith(RECTANGLE) },
  ];
  const without = assembleMultiLevelPlan(sources);
  // Sans coupe : aucune hauteur n'est COTÉE dans ces plans (heightStatus "preview-default"), donc
  // la valeur par défaut du modeleur s'applique — 2,70 m + 0,25 m de dalle.
  assert.equal(without.levels[0].height, 2.7);
  assert.equal(without.levels[1].elevationZ, 2.7 + 0.25);

  const constraints = crossCheckVerticalConstraints({
    levels: LEVELS,
    sections: [sectionReading({ levels: [{ level: "0", ceilingHeight: 2.8, slabThickness: 0.3 }, { level: "1", ceilingHeight: 2.6 }], openings: [{ level: "0", sillHeight: 1.05 }] })],
    elevations: [],
  });
  const withSection = assembleMultiLevelPlan(sources, { constraints });
  assert.equal(withSection.levels[0].height, 2.8);
  assert.equal(withSection.levels[0].heightStatus, "known");
  assert.equal(withSection.levels[1].elevationZ, 2.8 + 0.3);
  assert.equal(withSection.levels[1].height, 2.6);
  // La hauteur descend jusqu'aux MURS : sans cela, la scène 3D continuerait d'afficher 2,50 m.
  const rdcWall = withSection.plan.walls.find((wall) => wall.levelId === "level-0");
  assert.equal(rdcWall?.height, 2.8);
  // L'allège lue en coupe est appliquée aux fenêtres qui n'en avaient pas.
  const window = withSection.plan.windows.find((entry) => entry.levelId === "level-0");
  assert.equal(window?.elevationZ, 1.05);
  // Traçabilité : l'origine de chaque hauteur est conservée.
  assert.deepEqual(withSection.verticalSources.map((entry) => entry.heightFrom), ["section", "section"]);
});

test("coupes et façades du DAT sont dérivées du modèle réel, jamais fabriquées", () => {
  const assembled = assembleMultiLevelPlan([
    { level: 0 as const, name: "RDC", plan: planWith(RECTANGLE, { height: 2.8, known: true }) },
    { level: 1 as const, name: "Étage 1", plan: planWith(RECTANGLE, { height: 2.6, known: true }) },
  ]);
  const edits = createSceneEdits();
  edits.roof = { kind: "gable", levelId: "level-1", footprint: { minX: 0, minY: 0, maxX: 8, maxY: 6 }, baseElevationZ: 0, ridgeHeight: 2.2, ridgeAxis: "x", overhang: 0.4, thickness: 0.2, materialId: null };
  const building = buildDatBuilding(assembled.plan, edits, { terrainOffset: -0.2 });
  assert.equal(building.levels.length, 2);
  assert.ok(building.totalArea > 20);

  const section = buildSection(building, "AA");
  assert.ok(section);
  assert.equal(section.levels.length, 2);
  assert.ok(section.cuts.length > 0, "une coupe doit rencontrer des murs réels");
  // Un mur COUPÉ est tranché sur son épaisseur : aucun « mur coupé » ne peut faire la largeur du
  // bâtiment. Un mur situé DANS le plan de coupe est vu de face, pas tranché — sans cette
  // distinction, il était tracé en aplat sombre et masquait toute la coupe.
  assert.ok(section.cuts.every((cut) => cut.thickness <= 1), "un mur coupé ne peut pas faire plusieurs mètres d'épaisseur");
  assert.equal(section.terrain, -0.2);
  assert.equal(section.roof?.kind, "gable");

  const facade = buildFacade(building, "nord");
  assert.ok(facade);
  assert.ok(facade.wallCount > 0);

  // Un bâtiment sans mur d'un côté ne produit PAS de façade inventée.
  const openPlan = assembleMultiLevelPlan([{ level: 0 as const, name: "RDC", plan: planWith([[0, 0, 8, 0]]) }]);
  const single = buildDatBuilding(openPlan.plan, createSceneEdits());
  assert.equal(buildFacade(single, "est"), null);
});

test("le bouton produit un VRAI PDF multipage, structuré et sans page vide", () => {
  const assembled = assembleMultiLevelPlan([
    { level: 0 as const, name: "RDC", plan: planWith(RECTANGLE, { height: 2.8, known: true }) },
    { level: 1 as const, name: "Étage 1", plan: planWith(RECTANGLE, { height: 2.6, known: true }) },
  ]);
  const result = renderDat({
    project: { id: "abc123", name: "Villa Aurore", updatedAt: new Date().toISOString() },
    plan: assembled.plan,
    edits: createSceneEdits(),
    architecture: null,
    cabinet: { ...EMPTY_CABINET_IDENTITY, name: "Atelier QA" },
    meta: { ...EMPTY_DAT_META, client: "M. et Mme Test", address: "12 rue des Ateliers" },
    version: 1,
    generatedAt: new Date().toISOString(),
    author: "qa@example.com",
    logo: null,
    renders: [],
    sourceDocuments: [],
  });
  const pdf = result.pdf.toString("latin1");
  assert.ok(pdf.startsWith("%PDF-1.4"), "en-tête PDF réel");
  assert.ok(pdf.trimEnd().endsWith("%%EOF"), "fin de fichier PDF réelle");
  assert.ok(pdf.includes("/Type /Catalog") && pdf.includes("startxref"), "structure PDF complète");
  // Couverture + sommaire + présentation + plan masse + 2 niveaux + 2 coupes + surfaces + notes.
  assert.ok(result.pages >= 9, `au moins 9 pages, obtenu ${result.pages}`);
  assert.equal(result.pages, (pdf.match(/\/Type \/Page[^s]/g) ?? []).length);
  // Aucune page vide : chaque flux de contenu porte réellement du dessin.
  for (const [, length] of pdf.matchAll(/<< \/Length (\d+) >>\nstream/g)) {
    assert.ok(Number(length) > 400, `flux de page trop court (${length} octets) : page vide`);
  }
  const titles = ["Villa Aurore", "Sommaire", "Plan masse", "Coupe A-A", "Tableau des surfaces", "Notes techniques", "Atelier QA"];
  for (const title of titles) assert.ok(pdf.includes(title), `« ${title} » absent du PDF`);
  // Point 10 : aucun faux document officiel. Le PDF porte au contraire une mention explicite de
  // son statut, et ne prétend nulle part qu'une autorisation aurait été accordée.
  assert.ok(pdf.includes("STATUT DU DOCUMENT"), "mention de statut absente");
  assert.ok(!/permis accord|bon pour accord|vu pour ex|approuv. par l.administration/i.test(pdf), "le document ne doit jamais se présenter comme officiel");
  assert.equal(datFilename("Villa Aurore", 2), "Projet-Villa-Aurore-DAT-v2.pdf");
});

test("chaque génération crée une version, aucune n'est écrasée", async () => {
  const directory = await mkdtemp(join(tmpdir(), "dat-store-"));
  try {
    const store = createFileDatStore(directory);
    const base = { reference: "R3D-ABC-DAT-v1", createdAt: new Date().toISOString(), author: "qa@example.com", projectId: "p1", projectName: "Villa", pages: 9, plates: ["PL.01 — RDC"], byteSize: 10 };
    assert.equal(await store.nextVersion({ userId: "u1", projectId: "p1" }), 1);
    await store.save({ userId: "u1", projectId: "p1", record: { ...base, version: 1, filename: "Projet-Villa-DAT-v1.pdf" }, pdf: Buffer.from("%PDF-1.4 v1") });
    assert.equal(await store.nextVersion({ userId: "u1", projectId: "p1" }), 2);
    await store.save({ userId: "u1", projectId: "p1", record: { ...base, version: 2, filename: "Projet-Villa-DAT-v2.pdf" }, pdf: Buffer.from("%PDF-1.4 v2") });

    const first = await store.read({ userId: "u1", projectId: "p1", version: 1 });
    assert.equal(first?.bytes.toString(), "%PDF-1.4 v1", "la v1 doit rester intacte après la v2");
    assert.deepEqual((await store.list({ userId: "u1", projectId: "p1" })).map((entry) => entry.version), [2, 1]);
    // Un autre compte ne voit rien : le chemin porte toujours le userId.
    assert.deepEqual(await store.list({ userId: "u2", projectId: "p1" }), []);
    assert.equal(await store.read({ userId: "u2", projectId: "p1", version: 1 }), null);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("l'identité et le logo d'un cabinet restent privés", async () => {
  const directory = await mkdtemp(join(tmpdir(), "cabinet-store-"));
  try {
    const store = createFileCabinetStore(directory);
    const identity = sanitizeCabinetIdentity({ name: "  Atelier QA  ", email: "qa@example.com", legalInfo: "N° 1234" });
    await store.save("u1", identity);
    assert.equal((await store.get("u1")).name, "Atelier QA");
    // Un PNG minimal : le contenu importe peu, le cloisonnement oui.
    await store.putLogo("u1", { bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]), mimeType: "image/png", filename: "logo.png" });
    assert.ok((await store.get("u1")).logo);
    assert.ok(await store.getLogo("u1"));
    // Un autre compte n'a ni l'identité ni le logo.
    assert.equal((await store.get("u2")).name, "");
    assert.equal(await store.getLogo("u2"), null);
    // Enregistrer l'identité n'efface JAMAIS le logo déjà déposé.
    const previous = await store.get("u1");
    await store.save("u1", sanitizeCabinetIdentity({ name: "Atelier QA 2" }, previous));
    assert.ok((await store.get("u1")).logo, "le logo doit survivre à un enregistrement du formulaire");
    await store.deleteLogo("u1");
    assert.equal(await store.getLogo("u1"), null);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
