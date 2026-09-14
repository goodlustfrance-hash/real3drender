// Détection des VUES et filtrage des CALQUES d'un DWG professionnel
// (ticket « DWG PROFESSIONNEL : DÉTECTION DES VUES / CALQUES »).
//
// Six tests ciblés, tous sur une PLANCHE RÉELLE : un DWG AutoCAD 2018 d'agence portant, côte à
// côte, le plan du rez-de-chaussée, celui de l'étage et une façade. C'est le fichier qui, avant ce
// ticket, produisait un seul « plan » mélangé.
//
// Aucun appel réseau, aucun appel IA, aucun service externe : la lecture est locale (LibreDWG +
// lecteur DXF natif) et tout le reste est pur.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyLayerName, keepBuildingGeometry, layerFilterFor } from "../src/lib/cad/cad-layers.ts";
import { detectCADViews, extractCADView, plainCadText, roleFromTitle } from "../src/lib/cad/cad-views.ts";
import { viewPreviewSvg } from "../src/lib/cad/cad-view-preview.ts";
import { canonicalToProjectPlan } from "../src/lib/cad/canonical-to-plan.ts";
import { createCanonicalDocument, type CanonicalCADDocument } from "../src/lib/cad/canonical-cad.ts";
import { readCADDocument, isCADFile } from "../src/lib/cad/cad-registry.ts";
import { createListDocumentViewsHandler, createCreateDocumentViewsHandler } from "../src/lib/projects/document-views-handler.ts";
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { documentSetReadiness, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import type { ProjectPlan } from "../src/types";

// Le moteur DWG de CE serveur, celui de la production (voir docs/DEPENDANCE-LIBREDWG.md).
const converterLine = readFileSync(join(import.meta.dirname, "..", ".env"), "utf8").split("\n").find((row) => row.startsWith("DWG_LOCAL_CONVERTER="));
process.env.DWG_LOCAL_CONVERTER = converterLine ? converterLine.slice("DWG_LOCAL_CONVERTER=".length).trim() : "";

const PLANCHE = "autocad-2018-planche.dwg";
const bytesOf = (name: string): ArrayBuffer => {
  const bytes = readFileSync(join(import.meta.dirname, "fixtures", name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};
let planche: CanonicalCADDocument | null = null;
const readPlanche = async (): Promise<CanonicalCADDocument> => {
  planche ??= await readCADDocument({ bytes: bytesOf(PLANCHE), filename: PLANCHE, mimeType: "application/acad" });
  return planche;
};

test("cotations, hachures, textes, axes et mobilier ne deviennent JAMAIS des murs", async () => {
  assert.equal(classifyLayerName("1.WALL"), "wall", "le préfixe d'ordre d'affichage n'empêche pas de reconnaître le calque");
  assert.equal(classifyLayerName("A-GLAZ"), "opening");
  assert.equal(classifyLayerName("12.DIMENSIONS"), "annotation");
  assert.equal(classifyLayerName("A-WALL-PATT"), "hatch", "une hachure DE mur reste une hachure");
  assert.equal(classifyLayerName("Defpoints"), "axis");
  assert.equal(classifyLayerName("9.FURNITURE"), "furniture");

  // Fichier qui NOMME ses murs : ce sont eux qui font foi, les calques non reconnus sont écartés.
  const named = layerFilterFor(["A-WALL", "A-GLAZ", "A-ANNO-DIMS", "MOBILIER", "divers"]);
  assert.equal(named.prefersNamedLayers, true);
  assert.deepEqual(named.kept.map((entry) => entry.layer), ["A-WALL", "A-GLAZ"]);
  // Fichier SANS calque nommé : on ne retire rien sur une intuition.
  const plain = layerFilterFor(["0", "divers"]);
  assert.equal(plain.prefersNamedLayers, false);
  assert.deepEqual(plain.kept.map((entry) => entry.layer), ["0", "divers"]);

  const document = await readPlanche();
  const { filter, removed } = keepBuildingGeometry(document);
  assert.ok(removed > 0, "la planche réelle porte bien des traits d'annotation et de mobilier");
  // Les blocs étant désormais DÉVELOPPÉS, les calques qui ne portaient de géométrie qu'à l'intérieur
  // de blocs apparaissent aussi : le mobilier des blocs (FURNITURE) reste écarté, et le calque non
  // reconnu 4.CHAJJA l'est aussi puisque le fichier nomme ses calques de murs.
  assert.deepEqual(filter.excluded.map((entry) => entry.layer).sort(), ["12.DIMENSIONS", "4.CHAJJA", "8.TEXT", "9.FURNITURE", "FURNITURE"]);
  assert.ok(filter.kept.some((entry) => entry.layer === "1.WALL" && entry.role === "wall"));
});

test("la planche réelle est reconnue comme TROIS dessins, pas comme un plan géant", async () => {
  const views = detectCADViews(await readPlanche());
  assert.equal(views.length, 3);
  // Les noms viennent des titres RÉELLEMENT écrits sur la planche.
  const byName = new Map(views.map((view) => [view.name, view] as const));
  assert.deepEqual([...byName.keys()].sort(), ["FIRST FLOOR", "FRONT ELEVATION", "GROUND FLOOR"]);
  assert.equal(byName.get("GROUND FLOOR")?.role, "floor_plan");
  assert.equal(byName.get("GROUND FLOOR")?.level, 0);
  assert.equal(byName.get("FIRST FLOOR")?.level, 1);
  assert.equal(byName.get("FRONT ELEVATION")?.role, "elevation");
  for (const view of views) {
    assert.ok(view.confidence >= 0.85, "un titre lu dans le fichier est une proposition sûre");
    assert.match(view.reason, /Titre lu sur la planche/);
  }
  // Les emprises sont DISJOINTES : c'est ce qui prouve que les dessins n'ont pas été mélangés.
  const [a, b, c] = views.map((view) => view.bounds);
  const overlaps = (first: typeof a, second: typeof a) => first.minX < second.maxX && second.minX < first.maxX && first.minY < second.maxY && second.minY < first.maxY;
  assert.equal(overlaps(a, b) || overlaps(a, c) || overlaps(b, c), false);
});

test("un fichier qui ne porte qu'UN dessin reste un parcours simple et automatique", () => {
  const single = createCanonicalDocument({
    sourceFormat: "dwg", producedBy: "dwg-local", units: "m",
    lines: [
      { id: "l1", layer: "A-WALL", start: { x: 0, y: 0 }, end: { x: 8, y: 0 } },
      { id: "l2", layer: "A-WALL", start: { x: 8, y: 0 }, end: { x: 8, y: 6 } },
      { id: "l3", layer: "A-WALL", start: { x: 8, y: 6 }, end: { x: 0, y: 6 } },
      { id: "l4", layer: "A-WALL", start: { x: 0, y: 6 }, end: { x: 0, y: 0 } },
      { id: "l5", layer: "A-WALL", start: { x: 4, y: 0 }, end: { x: 4, y: 6 } },
      { id: "l6", layer: "A-WALL", start: { x: 0, y: 3 }, end: { x: 4, y: 3 } },
    ],
  });
  const views = detectCADViews(single);
  assert.equal(views.length, 1, "une seule vue : l'interface ne doit rien demander");
  assert.equal(views[0].origin, "document");

  // Les titres sont lus tels qu'écrits, formatage MTEXT compris.
  assert.equal(plainCadText("\\pxqc;GROUND FLOOR\\P11' x 15'"), "GROUND FLOOR 11' x 15'");
  assert.deepEqual(roleFromTitle("COUPE A-A"), { role: "section", level: null, confidence: 0.9 });
  assert.deepEqual(roleFromTitle("PLAN DE MASSE"), { role: "site_plan", level: null, confidence: 0.88 });
  assert.equal(roleFromTitle("dessin sans titre reconnaissable"), null);
});

test("chaque vue extraite donne SON plan, et garde sa provenance", async () => {
  const document = await readPlanche();
  const views = detectCADViews(document);
  const ground = views.find((view) => view.name === "GROUND FLOOR");
  const first = views.find((view) => view.name === "FIRST FLOOR");
  assert.ok(ground && first);

  const extracted = extractCADView(document, ground);
  // Provenance : rien n'est perdu — la vue, l'espace et les calques d'origine restent écrits.
  assert.equal(extracted.metadata.viewName, "GROUND FLOOR");
  assert.equal(extracted.metadata.viewSpace, "model");
  assert.match(String(extracted.metadata.viewLayers), /1\.WALL/);
  assert.ok(extracted.warnings.some((warning) => warning.includes("GROUND FLOOR")));
  assert.ok(extracted.lines.length > 0 && extracted.lines.length < document.lines.length);

  const groundPlan = canonicalToProjectPlan(extracted, { filename: "planche.dwg", mimeType: "application/acad" });
  const firstPlan = canonicalToProjectPlan(extractCADView(document, first), { filename: "planche.dwg", mimeType: "application/acad" });
  const whole = canonicalToProjectPlan(document, { filename: "planche.dwg", mimeType: "application/acad" });
  assert.ok(groundPlan.plan.walls.length > 0 && firstPlan.plan.walls.length > 0);
  // Le critère du ticket : une vue seule est BEAUCOUP plus petite que la planche entière — le
  // « plan géant mélangé » n'existe plus.
  assert.ok(groundPlan.plan.walls.length < whole.plan.walls.length / 2);
  // Le filtrage des calques est bien appliqué à la conversion, et il est DIT.
  // La vue extraite ne contient DÉJÀ plus que des calques de bâtiment : c'est la géométrie
  // d'annotation qui a servi à découper la planche, jamais à la remplir.
  assert.ok(groundPlan.warnings.some((warning) => warning.includes("GROUND FLOOR")));
  assert.ok(!groundPlan.warnings.some((warning) => warning.includes("9.FURNITURE")));
  // Sur la planche ENTIÈRE, en revanche, le filtrage s'applique et il est dit en clair.
  assert.ok(whole.warnings.some((warning) => warning.includes("écarté") && warning.includes("9.FURNITURE") && warning.includes("mobilier")));
  // Un aperçu réel est produit pour la carte de sélection.
  const preview = viewPreviewSvg(extracted);
  assert.match(preview ?? "", /^<svg xmlns/);
  assert.ok((preview ?? "").includes("<polyline"));
});

test("les vues cochées deviennent des documents du MÊME projet, sans rien supprimer", async () => {
  const source: ProjectDocument = {
    id: "src1", projectId: "p1", filename: PLANCHE, mimeType: "application/acad", byteSize: 1_326_268,
    type: "floor_plan", level: null, confirmedByUser: false, confidence: 0.4, source: "filename",
    order: 0, analysisStatus: "pending", createdAt: "2026-09-03T10:00:00.000Z",
  };
  let documents: ProjectDocument[] = [source];
  let counter = 0;
  const deps = {
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents }),
    getFile: async () => Buffer.from(new Uint8Array(bytesOf(PLANCHE))),
    readCad: (input: { bytes: ArrayBuffer; filename: string; mimeType: string }) => readCADDocument(input),
    isCad: isCADFile,
    saveDocuments: async (_id: string, _userId: string, next: ProjectDocument[]) => { documents = next; },
    newId: () => `view-doc-${(counter += 1)}`,
    now: () => "2026-09-03T10:05:00.000Z",
  };

  const listed = await createListDocumentViewsHandler(deps)(new Request("http://x"), { params: Promise.resolve({ id: "p1", documentId: "src1" }) });
  const payload = await listed.json();
  assert.equal(payload.multiple, true);
  assert.equal(payload.views.length, 3);
  // Chaque carte est réellement montrable : un aperçu, un rôle proposé, et de quoi le corriger.
  for (const card of payload.views) assert.match(card.preview, /^data:image\/svg\+xml;base64,/);
  assert.deepEqual(payload.views.map((card: { type: string }) => card.type).sort(), ["elevation", "floor_plan", "floor_plan"]);
  assert.ok(payload.layers.excluded.some((entry: { layer: string }) => entry.layer === "12.DIMENSIONS"));

  const chosen = payload.views.filter((card: { role: string }) => card.role === "floor_plan").map((card: { id: string }) => ({ id: card.id }));
  const created = await createCreateDocumentViewsHandler(deps)(
    new Request("http://x", { method: "POST", body: JSON.stringify({ views: chosen }) }),
    { params: Promise.resolve({ id: "p1", documentId: "src1" }) },
  );
  assert.equal(created.status, 200);
  const after = (await created.json()).documents as ProjectDocument[];
  // Le fichier d'origine est TOUJOURS là — rien n'est supprimé — mais il n'est plus analysé seul.
  const parent = after.find((entry) => entry.id === "src1");
  assert.equal(parent?.isViewSource, true);
  assert.equal(parent?.analysisStatus, "skipped");
  const views = after.filter((entry) => entry.sourceDocumentId === "src1");
  // Deux vues COCHÉES = deux documents logiques exploités ; la façade non cochée reste ATTACHÉE
  // (même règle que les pages d'une liasse) : visible, jamais analysée, jamais extrudée.
  const exploited = views.filter((entry) => entry.analysisStatus !== "skipped");
  assert.equal(exploited.length, 2, "deux vues cochées = deux documents logiques");
  assert.deepEqual(exploited.map((entry) => entry.level).sort(), [0, 1]);
  const attached = views.filter((entry) => entry.analysisStatus === "skipped");
  assert.equal(attached.length, 1, "la vue non cochée reste attachée au dossier");
  assert.equal(attached[0].type, "other");
  assert.equal(attached[0].level, null);
  assert.ok(views.every((entry) => entry.projectId === "p1"), "toutes dans le MÊME projet");
  assert.ok(views.every((entry) => entry.viewProvenance?.layers?.includes("1.WALL")), "provenance des calques conservée");
  // Le dossier devient exploitable : deux niveaux distincts, aucune incertitude restante.
  assert.equal(documentSetReadiness(after).ready, true);

  // Et surtout : le lien vers le fichier d'origine doit SURVIVRE à l'écriture puis à la relecture.
  // Sans lui, la vue n'a plus rien à lire au moment de la reconstruction — ce qui ne se voit pas
  // dans un test à store simulé, seulement en production.
  const store = createFileProjectStore(await mkdtemp(join(tmpdir(), "r3d-views-")));
  const project = await store.create({ userId: "u1", name: "Planche", sourceType: "plan-analysis" });
  await store.saveDocumentsIfOwned(project.id, "u1", after.map((entry) => ({ ...entry, projectId: project.id })));
  const reloaded = await store.getForUser(project.id, "u1");
  const reloadedView = reloaded!.documents.find((entry) => entry.viewId === views[0].viewId);
  assert.equal(reloadedView?.sourceDocumentId, "src1");
  assert.equal(reloadedView?.viewName, views[0].viewName);
  assert.equal(reloaded!.documents.find((entry) => entry.id === "src1")?.isViewSource, true);
});

test("RDC + coupe + façade d'un même DWG alimentent le workflow validé : XY, Z, contrôle", async () => {
  // Les trois vues viennent de LA MÊME planche (un seul fichier, un seul projet). La coupe et la
  // façade sont lues par le workflow existant : ici ses fournisseurs sont remplacés par des lecteurs
  // de test — aucun appel payant n'est émis, et c'est le BRANCHEMENT qui est vérifié.
  const view = (id: string, viewId: string, type: ProjectDocument["type"], level: ProjectDocument["level"]): ProjectDocument => ({
    id, projectId: "p1", filename: `${PLANCHE} — ${viewId}`, mimeType: "application/acad", byteSize: 10,
    type, level, confirmedByUser: true, confidence: 1, source: "user", order: 0,
    analysisStatus: "pending", createdAt: "2026-09-03T10:00:00.000Z", sourceDocumentId: "src1", viewId, viewName: viewId,
  });
  const documents = [
    { ...view("d1", "view-model-2", "floor_plan", 0) },
    { ...view("d2", "view-model-4", "section", null) },
    { ...view("d3", "view-model-1", "elevation", null) },
  ];
  const requestedFiles: string[] = [];
  const readViews: Array<string | undefined> = [];
  const rasterized: Array<string | undefined> = [];
  let savedPlan: ProjectPlan | null = null;
  let savedArchitecture: unknown = null;

  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents }),
    getFile: async ({ documentId }) => { requestedFiles.push(documentId); return Buffer.from([1, 2, 3]); },
    analyze: async () => { throw new Error("aucun appel de vision ne doit partir pour un document CAD"); },
    isCad: () => true,
    readCad: async (input) => {
      readViews.push(input.viewId);
      return {
        schemaVersion: "1.0", unit: "m", provenance: { source: "imported" },
        coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "up", documentOrientation: "landscape" },
        levels: [{ id: "level-0", name: "Niveau 0", index: 0, elevationZ: 0, height: 2.5, unit: "m", heightStatus: "preview-default" }],
        rooms: [], doors: [], windows: [], openings: [], stairs: [], detectedElements: [], confidence: 0.5,
        walls: [
          { id: "w1", start: { x: 0, y: 0, space: "plan" }, end: { x: 8, y: 0, space: "plan" }, height: 2.5, heightStatus: "preview-default", estimatedThickness: 0.15, thicknessStatus: "unknown", baseElevationZ: 0, confidence: 0.5, provenance: { source: "imported" } },
          { id: "w2", start: { x: 8, y: 0, space: "plan" }, end: { x: 8, y: 6, space: "plan" }, height: 2.5, heightStatus: "preview-default", estimatedThickness: 0.15, thicknessStatus: "unknown", baseElevationZ: 0, confidence: 0.5, provenance: { source: "imported" } },
        ],
        source: { filename: input.filename, mimeType: input.mimeType, page: 1, pdfFirstPageOnly: false },
      } as unknown as ProjectPlan;
    },
    // La coupe/façade CAD est RENDUE en image avant lecture : sans cela le fournisseur recevrait un
    // binaire DWG illisible.
    rasterizeCad: async (input) => { rasterized.push(input.viewId); return { bytes: new Uint8Array([137, 80, 78, 71]).buffer as ArrayBuffer, mimeType: "image/png" }; },
    readSection: async (input) => {
      assert.equal(input.mimeType, "image/png", "la coupe est lue comme une image, jamais comme un DWG brut");
      return { documentId: input.documentId, documentName: input.documentName, levels: [{ level: "0", ceilingHeight: 2.95, slabThickness: 0.22 }], openings: [], confidence: 0.9 };
    },
    readElevation: async (input) => {
      assert.equal(input.mimeType, "image/png");
      return { documentId: input.documentId, documentName: input.documentName, orientation: "sud", floorCount: 1, openings: [], confidence: 0.85 };
    },
    savePlan: async (_id, _userId, plan) => { savedPlan = plan as ProjectPlan; },
    saveDocuments: async () => {},
    saveArchitecture: async (_id, _userId, architecture) => { savedArchitecture = architecture; },
  })(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) });

  assert.equal(response.status, 201);
  // Les trois documents lisent le MÊME fichier source : une planche, pas trois copies.
  assert.deepEqual([...new Set(requestedFiles)], ["src1"]);
  // Chaque document a demandé SA vue.
  assert.deepEqual(readViews, ["view-model-2"]);
  assert.deepEqual(rasterized.sort(), ["view-model-1", "view-model-4"]);
  // XY vient du plan ; la hauteur appliquée vient de la COUPE, pas de la valeur par défaut.
  assert.equal(savedPlan!.levels.length, 1);
  assert.equal(savedPlan!.levels[0].height, 2.95);
  assert.equal(savedPlan!.levels[0].heightStatus, "known");
  assert.ok(savedArchitecture, "la traçabilité de l'analyse croisée est enregistrée");
});

test('source review exposes located annotations only when requested, without executable markup', () => {
  const document = createCanonicalDocument({sourceFormat:"dxf",producedBy:"test"});
  document.lines.push({ id: 'wall', layer: '0', start: { x: 0, y: 0 }, end: { x: 4000, y: 0 } });
  document.texts.push({ id: 'datum', layer: 'notes', position: { x: 1000, y: 200 }, height: 120, value: '3.200' },
    { id: 'untrusted', layer: 'notes', position: { x: 2000, y: 200 }, height: 120, value: '</text><script>alert(1)</script>&' });
  const ordinary = viewPreviewSvg(document)!;
  assert.ok(!ordinary.includes('<text'));
  const reviewed = viewPreviewSvg(document, { annotations: true, width: 1400, height: 1000 })!;
  assert.match(reviewed, /<text x="[\d.]+" y="[\d.]+" font-size="[\d.]+">3\.200<\/text>/);
  assert.ok(!reviewed.includes('<script>'));
  assert.match(reviewed, /&lt;script&gt;/);
  assert.match(reviewed, /&amp;/);
  assert.equal(document.texts[0].value, '3.200');
});
