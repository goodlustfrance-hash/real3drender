// Import IFC BIM RÉEL (ticket « IMPORT IFC BIM RÉEL UNIQUEMENT »).
//
// Six tests ciblés, tous sur un VRAI modèle architectural multi-étages : le « Duplex Apartment »
// (IFC2X3, 4 niveaux, 57 murs, 14 portes, 24 fenêtres, 21 espaces, dalles, toiture, escaliers,
// poutres), exporté depuis Revit et publié comme fichier de test de référence.
//
// Ce que ces tests protègent, dans l'ordre du ticket : la lecture locale, la sémantique BIM
// conservée (et non triangulée), les étages réels, le rattachement des ouvertures à leur mur, les
// espaces devenus des pièces nommées, la provenance qui relie chaque objet à son élément IFC, et
// l'enrichissement du DAT. Aucun appel réseau, aucun binaire, aucun appel IA.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readCADDocument, cadEngineStatus, isCADFile } from "../src/lib/cad/cad-registry.ts";
import { ifcAdapter, matchesIfcSignature } from "../src/lib/cad/adapters/ifc.ts";
import { canonicalSummary } from "../src/lib/cad/canonical-cad.ts";
import { canonicalToProjectPlan } from "../src/lib/cad/canonical-to-plan.ts";
import { parseIfcStep } from "../src/lib/cad/ifc/ifc-step.ts";
import { readIfcModel } from "../src/lib/cad/ifc/ifc-model.ts";
import { resolveArchitectureFormats } from "../src/lib/plan-import/architecture-formats-server.ts";
import { acceptAttributeFor } from "../src/lib/plan-import/architecture-formats.ts";
import { collectBimFacts } from "../src/lib/dat/dat-document.ts";
import { documentSetReadiness, guessDocumentRole, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import { describeDocumentSet, summariseDocuments } from "../src/lib/projects/document-summary.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import type { ProjectPlan } from "../src/types";

const FIXTURE = "duplex-apartment.ifc";
/** Second modèle RÉEL, d'un autre logiciel et d'un autre schéma : ArchiCAD 20, IFC4. */
const IFC4_FIXTURE = "archicad-ifc4-haus.ifc";
const bytesOf = (name: string): ArrayBuffer => {
  const bytes = readFileSync(join(import.meta.dirname, "fixtures", name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};

let cached: Awaited<ReturnType<typeof readCADDocument>> | null = null;
const readFixture = async () => {
  cached ??= await readCADDocument({ bytes: bytesOf(FIXTURE), filename: FIXTURE, mimeType: "model/ifc" });
  return cached;
};

test("l'IFC est lu LOCALEMENT, sans moteur à installer, et le format est annoncé disponible", async () => {
  const availability = await ifcAdapter.availability();
  assert.equal(availability.available, true);
  assert.equal(availability.processing, "local", "aucun envoi à un service externe");
  assert.equal(availability.reason, undefined);

  const status = await cadEngineStatus();
  assert.ok(status.availableFormats.includes("ifc"));
  const formats = await resolveArchitectureFormats();
  const ifc = formats.find((format) => format.id === "ifc");
  assert.equal(ifc?.status, "disponible", "plus « préparé, non activé »");
  assert.ok(acceptAttributeFor(formats).includes(".ifc"), "la zone d'import accepte réellement le .ifc");
  assert.equal(isCADFile({ filename: "maquette.ifc", mimeType: "model/ifc" }), true);

  // La signature est vérifiée sur le CONTENU : un fichier qui n'est pas de l'IFC est refusé comme
  // tel, jamais comme « moteur absent ».
  assert.equal(matchesIfcSignature(new Uint8Array(bytesOf(FIXTURE)).slice(0, 64)), true);
  assert.equal(matchesIfcSignature(new TextEncoder().encode("0\nSECTION\n2\nHEADER\n")), false);
});

test("la sémantique BIM est conservée : murs, ouvertures, étages, espaces — pas un maillage", async () => {
  const document = await readFixture();
  assert.equal(document.sourceFormat, "ifc");
  assert.equal(document.producedBy, "ifc");
  assert.equal(document.units, "m", "les unités sont LUES dans le fichier");
  const summary = canonicalSummary(document);
  assert.equal(summary.semantic, true, "le document canonique porte une sémantique de bâtiment");
  assert.equal(summary.levels, 4);
  assert.equal(summary.walls, 57);
  assert.equal(summary.doors, 14);
  assert.equal(summary.windows, 24);
  assert.equal(summary.spaces, 21);
  assert.ok(summary.elements >= 30, "dalles, toiture, escaliers et poutres sont conservés");
  // Aucune géométrie de dessin : rien n'a été aplati en traits ni en triangles.
  assert.equal(summary.lines + summary.polylines + summary.arcs, 0);
  assert.ok(document.warnings.some((warning) => warning.includes("n'a jamais quitté ce serveur")));

  // Et ce qui n'est pas déclaré reste absent. Un fichier minimal — un mur, aucune unité, aucun
  // étage — ne doit produire aucune épaisseur, aucune hauteur, aucun niveau fabriqué.
  const model = parseIfcStep(new TextDecoder().decode(bytesOf(FIXTURE)));
  assert.equal(model.schema, "IFC2X3");
  assert.equal(readIfcModel(model).projectName, "Duplex Apartment", "le nom du projet est LU, pas déduit du nom de fichier");
  const minimal = parseIfcStep([
    "ISO-10303-21;", "HEADER;", "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;",
    "#1=IFCCARTESIANPOINT((0.,0.,0.));",
    "#2=IFCAXIS2PLACEMENT3D(#1,$,$);",
    "#3=IFCLOCALPLACEMENT($,#2);",
    "#4=IFCPOLYLINE((#5,#6));",
    "#5=IFCCARTESIANPOINT((0.,0.));",
    "#6=IFCCARTESIANPOINT((4.,0.));",
    "#7=IFCSHAPEREPRESENTATION($,'Axis','Curve2D',(#4));",
    "#8=IFCPRODUCTDEFINITIONSHAPE($,$,(#7));",
    "#9=IFCWALL('3vQRbMG2D00Bedm7S7_REs',$,'Mur d''essai',$,$,#3,#8,$);",
    "ENDSEC;", "END-ISO-10303-21;",
  ].join("\n"));
  const bare = readIfcModel(minimal);
  assert.equal(bare.units, "unknown");
  assert.ok(bare.warnings.some((warning) => warning.includes("Aucune unité")));
  assert.equal(bare.levels.length, 0);
  assert.equal(bare.walls.length, 1);
  // L'apostrophe échappée du format est décodée, et rien n'est complété.
  assert.equal(bare.walls[0].bim?.name, "Mur d'essai");
  assert.equal(bare.walls[0].thickness, undefined, "aucune épaisseur déclarée : aucune épaisseur inventée");
  assert.equal(bare.walls[0].height, undefined);
  assert.equal(Math.round(bare.walls[0].end.x), 4);

  // UNITÉS : en IFC, l'unité d'aire est déclarée INDÉPENDAMMENT de l'unité de longueur. Un fichier
  // en millimètres publie couramment ses surfaces en m² ; les confondre divisait les surfaces par
  // un million et rendait le modèle entier invalide.
  const millimetres = parseIfcStep([
    "ISO-10303-21;", "HEADER;", "FILE_SCHEMA(('IFC2X3'));", "ENDSEC;", "DATA;",
    "#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);",
    "#2=IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.);",
    "#3=IFCUNITASSIGNMENT((#1,#2));",
    "#4=IFCCARTESIANPOINT((0.,0.,0.));",
    "#5=IFCAXIS2PLACEMENT3D(#4,$,$);",
    "#6=IFCLOCALPLACEMENT($,#5);",
    "#7=IFCSPACE('1xS3BCk291UvhgP2dvNMKI',$,'S01',$,$,#6,$,'Séjour',.ELEMENT.,.INTERNAL.,$);",
    "#8=IFCQUANTITYAREA('NetFloorArea',$,$,24.5);",
    "#9=IFCELEMENTQUANTITY('3vQRbMG2D00Bedm7S7_REs',$,'Qto_SpaceBaseQuantities',$,$,(#8));",
    "#10=IFCRELDEFINESBYPROPERTIES('0jhxSK53z3pxjw0BkrBPlO',$,$,$,(#7),#9);",
    "ENDSEC;", "END-ISO-10303-21;",
  ].join("\n"));
  const metric = readIfcModel(millimetres);
  assert.equal(metric.units, "mm");
  assert.equal(metric.scaleToMetre, 0.001);
  assert.equal(metric.spaces[0].area, 24.5, "la surface déclarée en m² reste en m², malgré des longueurs en mm");

  // GÉOMÉTRIE NON PRISE EN CHARGE : un mur-rideau ne porte pas de géométrie propre (elle vit dans
  // ses panneaux). Il n'est PAS inventé, il n'est pas non plus perdu : conservé comme objet avec sa
  // provenance, et signalé.
  const curtain = readIfcModel(parseIfcStep([
    "ISO-10303-21;", "HEADER;", "FILE_SCHEMA(('IFC4'));", "ENDSEC;", "DATA;",
    "#1=IFCCARTESIANPOINT((0.,0.,0.));",
    "#2=IFCAXIS2PLACEMENT3D(#1,$,$);",
    "#3=IFCLOCALPLACEMENT($,#2);",
    "#4=IFCCURTAINWALL('2O2Fr$t4X7Zf8NOew3FNld',$,'Façade vitrée',$,$,#3,$,$);",
    "ENDSEC;", "END-ISO-10303-21;",
  ].join("\n")));
  assert.equal(curtain.walls.length, 0, "aucun axe fabriqué pour un mur-rideau");
  assert.equal(curtain.elements.length, 1, "l'élément est CONSERVÉ");
  assert.equal(curtain.elements[0].bim?.ifcType, "IFCCURTAINWALL");
  assert.equal(curtain.elements[0].bim?.globalId, "2O2Fr$t4X7Zf8NOew3FNld");
  assert.ok(curtain.warnings.some((warning) => warning.includes("NON reconstruits")), "et l'utilisateur en est averti");
});

test("les IfcBuildingStorey deviennent de vrais niveaux, avec leurs élévations réelles", async () => {
  const document = await readFixture();
  assert.deepEqual(document.levels.map((level) => level.name), ["T/FDN", "Level 1", "Level 2", "Roof"]);
  const elevations = document.levels.map((level) => Math.round(level.elevation * 100) / 100);
  assert.deepEqual(elevations, [-1.25, 0, 3.1, 6]);
  // La hauteur d'un niveau est l'écart RÉEL avec le suivant ; le dernier n'en a pas, et on ne lui
  // en invente pas.
  assert.equal(Math.round((document.levels[1].height ?? 0) * 100) / 100, 3.1);
  assert.equal(document.levels[3].height, undefined);

  const { plan } = canonicalToProjectPlan(document, { filename: FIXTURE, mimeType: "model/ifc" });
  assert.equal(plan.levels.length, 4);
  assert.deepEqual(plan.levels.map((level) => level.heightStatus), ["known", "known", "known", "preview-default"]);
  assert.ok(plan.levels[1].elevationZ > plan.levels[0].elevationZ && plan.levels[3].elevationZ > plan.levels[2].elevationZ);
  // Chaque mur sait à quel étage il appartient : c'est ce qui rend le bâtiment éditable par niveau.
  assert.equal(plan.walls.filter((wall) => wall.levelId).length, plan.walls.length);

  // --- COMPATIBILITÉ : un autre schéma (IFC4) et un autre logiciel (ArchiCAD 20) --------------
  const haus = await readCADDocument({ bytes: bytesOf(IFC4_FIXTURE), filename: IFC4_FIXTURE, mimeType: "model/ifc" });
  assert.equal(haus.units, "m");
  assert.deepEqual(haus.levels.map((level) => level.name), ["Erdgeschoss", "Dachgeschoss"]);
  assert.deepEqual(haus.levels.map((level) => Math.round(level.elevation * 100) / 100), [0, 2.7]);
  assert.equal(haus.walls.length, 13);
  assert.equal(haus.spaces.length, 7);
  assert.equal([...haus.doors, ...haus.windows].filter((opening) => opening.hostWallId).length, 16, "toutes les ouvertures sont rattachées");
  const converted = canonicalToProjectPlan(haus, { filename: IFC4_FIXTURE, mimeType: "model/ifc" });
  assert.equal(converted.plan.levels.length, 2);
  assert.equal(converted.plan.rooms.length, 7);
  // Surface DÉCLARÉE contre CONTOUR : le comble « Galerie » déclare 74,51 m² utiles pour un contour
  // de 107,16 m² (le dessous de rampant n'est pas compté). Les deux valeurs viennent du fichier :
  // le contour dessiné fait foi à l'affichage, la valeur déclarée reste dans la provenance, et
  // l'écart est SIGNALÉ — au lieu de faire échouer tout le modèle, comme avant ce ticket.
  const galerie = converted.plan.rooms.find((room) => room.name === "Galerie");
  assert.equal(Math.round((galerie?.estimatedArea ?? 0) * 100) / 100, 107.16);
  assert.equal(Math.round(Number(galerie?.provenance?.bim?.properties?.NetFloorArea ?? 0) * 100) / 100, 74.51);
  assert.ok(converted.warnings.some((warning) => warning.includes("ne correspond pas à leur contour") && warning.includes("Galerie")));
});

test("portes et fenêtres restent rattachées à leur mur par la relation du fichier", async () => {
  const document = await readFixture();
  const declared = [...document.doors, ...document.windows].filter((opening) => opening.hostWallId !== undefined);
  assert.equal(declared.length, 36, "IfcRelFillsElement + IfcRelVoidsElement : porte -> ouverture -> mur");
  const wallIds = new Set(document.walls.map((wall) => wall.id));
  assert.ok(declared.every((opening) => wallIds.has(opening.hostWallId as string)), "chaque mur hôte existe vraiment");

  const { plan } = canonicalToProjectPlan(document, { filename: FIXTURE, mimeType: "model/ifc" });
  const openings = [...plan.doors, ...plan.windows];
  assert.equal(openings.filter((opening) => opening.hostWallId).length, openings.length);
  // Les dimensions viennent des attributs du fichier (OverallWidth/OverallHeight), pas d'un défaut.
  assert.ok(openings.every((opening) => (opening.width ?? 0) > 0 && (opening.height ?? 0) > 0));
  // La baie est posée SUR l'axe de son mur, et le dit.
  const sample = openings.find((opening) => opening.hostWallId);
  assert.equal(sample?.positionStatus, "derived-from-host-wall");
  assert.ok((sample?.positionOnWall ?? -1) >= 0 && (sample?.positionOnWall ?? 2) <= 1);
});

test("les IfcSpace deviennent des pièces nommées, avec leur surface et leur niveau", async () => {
  const document = await readFixture();
  const { plan, warnings } = canonicalToProjectPlan(document, { filename: FIXTURE, mimeType: "model/ifc" });
  assert.equal(plan.rooms.length, 21);
  const names = plan.rooms.map((room) => room.name);
  assert.ok(names.includes("Foyer") && names.includes("Bathroom 1"), `noms lus dans le fichier : ${names.slice(0, 4).join(", ")}`);
  assert.ok(plan.rooms.every((room) => room.levelId), "chaque pièce connaît son étage");
  const foyer = plan.rooms.find((room) => room.name === "Foyer");
  assert.ok((foyer?.estimatedArea ?? 0) > 17 && (foyer?.estimatedArea ?? 0) < 18, `surface déclarée par le BIM : ${foyer?.estimatedArea}`);

  // PROVENANCE : chaque objet reste relié à son élément IFC d'origine.
  assert.equal(foyer?.provenance?.provider, "ifc");
  assert.equal(foyer?.provenance?.bim?.ifcType, "IFCSPACE");
  assert.ok((foyer?.provenance?.bim?.globalId ?? "").length > 10);
  assert.equal(foyer?.provenance?.bim?.storey, "Level 1");
  const wall = plan.walls[0];
  assert.equal(wall.thicknessStatus, "known", "l'épaisseur vient du IfcMaterialLayerSet, pas d'un défaut");
  assert.equal(wall.heightStatus, "known");
  assert.ok((wall.provenance?.bim?.material ?? "").length > 0, "le matériau déclaré suit le mur");
  assert.ok(warnings.some((warning) => warning.includes("sémantique lue directement")));
  // Les objets non structurels sont conservés AVEC leur provenance, jamais transformés en murs.
  assert.ok(plan.stairs.length > 0 && plan.stairs.every((stair) => stair.provenance?.bim?.ifcType));
  assert.ok(plan.detectedElements.some((element) => element.metadata?.categorie === "slab"));
});

test("une maquette IFC traverse le dossier, la reconstruction et enrichit le DAT", async () => {
  // Le fichier rejoint le MÊME dossier architectural que les PDF/DWG/DXF, avec son propre rôle :
  // une maquette porte tous ses niveaux, la ranger comme « plan de niveau » les écraserait.
  const guess = guessDocumentRole("Duplex_A.ifc", "model/ifc");
  assert.deepEqual([guess.type, guess.level], ["bim_model", null]);
  const document: ProjectDocument = {
    id: "d1", projectId: "p1", filename: FIXTURE, mimeType: "model/ifc", byteSize: 2_380_763,
    type: "bim_model", level: null, confirmedByUser: false, confidence: guess.confidence, source: "filename",
    order: 0, analysisStatus: "pending", createdAt: "2026-09-03T10:00:00.000Z",
  };
  assert.equal(documentSetReadiness([document]).ready, true, "une maquette se suffit à elle-même");
  assert.ok(describeDocumentSet(summariseDocuments([document])).includes("1 maquette BIM"));

  let savedPlan: ProjectPlan | undefined;
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents: [document] }),
    getFile: async () => Buffer.from(new Uint8Array(bytesOf(FIXTURE))),
    analyze: async () => { throw new Error("aucun appel de vision ne doit partir pour une maquette BIM"); },
    isCad: isCADFile,
    readCad: async (input) => canonicalToProjectPlan(await readCADDocument(input), { filename: input.filename, mimeType: input.mimeType }).plan,
    savePlan: async (_id, _userId, plan) => { savedPlan = plan; },
    saveDocuments: async () => {},
  })(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) });

  assert.equal(response.status, 201);
  const payload = await response.json();
  // Le bâtiment n'est PAS aplati sur un seul étage par l'assemblage multi-niveaux.
  assert.equal(payload.levels.length, 4);
  assert.equal(payload.bim.walls, 57);
  assert.equal(payload.bim.rooms, 21);
  assert.equal(savedPlan?.levels.length, 4);

  // DAT : les informations BIM FIABLES enrichissent le dossier, sans rien inventer.
  const facts = collectBimFacts(savedPlan as ProjectPlan);
  assert.ok(facts, "le DAT reçoit une planche de données BIM");
  assert.equal(facts!.levels.length, 4);
  assert.equal(facts!.rooms.length, 21);
  assert.ok(facts!.materials.length > 0 && facts!.materials.every((material) => material.name.length > 0));
  assert.ok(facts!.ifcTypes.some((entry) => entry.type === "IFCWALLSTANDARDCASE"));
  // Un plan sans provenance BIM ne produit AUCUNE planche : rien n'est fabriqué pour faire complet.
  assert.equal(collectBimFacts({ ...(savedPlan as ProjectPlan), walls: [], rooms: [], doors: [], windows: [], stairs: [], detectedElements: [], levels: [] }), null);
});
