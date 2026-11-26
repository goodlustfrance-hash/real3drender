// Import multi-plans et reconstruction multi-étages (ticket « PATCH PRODUIT COMPLET », points 4 à
// 7). Tests ciblés sur les deux règles qui décident si la fonctionnalité tient debout :
// l'ensemble des documents est compris COMME UN DOSSIER, et les niveaux forment UN bâtiment.
import assert from "node:assert/strict";
import test from "node:test";
import { guessDocumentRole, needsConfirmation, orderedFloorDocuments, documentSetReadiness, type ProjectDocument } from "../src/lib/projects/project-document.ts";
import { assembleMultiLevelPlan, levelDisplayName, DEFAULT_LEVEL_HEIGHT_M, DEFAULT_SLAB_M } from "../src/lib/projects/multi-level-plan.ts";
import type { ProjectPlan } from "../src/types/index.ts";

function planWith(walls: Array<[number, number, number, number]>, height?: number): ProjectPlan {
  return {
    schemaVersion: "1.0", unit: "m", confidence: 0.9,
    coordinateSystem: { unit: "m", origin: { x: 0, y: 0 }, axisX: { x: 1, y: 0 }, axisY: { x: 0, y: 1 }, positiveX: "right", positiveY: "down", documentOrientation: "landscape" },
    levels: [{ id: "level-0", name: "Niveau 0", index: 0, elevationZ: 0, height: height ?? 2.5, heightStatus: height ? "known" : "preview-default", unit: "m" }],
    rooms: [{ id: "room-0", name: "Séjour", type: "living", position: { x: 1, y: 1 }, polygon: [{ x: 0, y: 0 }, { x: 2, y: 0 }], confidence: 1 }],
    walls: walls.map(([x1, y1, x2, y2], index) => ({ id: `wall-${index}`, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thicknessStatus: "known", thickness: 0.2, height: height ?? 2.5, baseElevationZ: 0, confidence: 1 })),
    doors: [{ id: "door-0", type: "door", hostWallId: "wall-0", position: { x: 1, y: 0 }, confidence: 1 }],
    windows: [], openings: [], stairs: [{ id: "stair-0", position: { x: 3, y: 3 }, confidence: 1 }], detectedElements: [],
  } as unknown as ProjectPlan;
}

function doc(id: string, filename: string, over: Partial<ProjectDocument> = {}): ProjectDocument {
  const guess = guessDocumentRole(filename, "application/pdf");
  return { id, projectId: "p", filename, mimeType: "application/pdf", byteSize: 10, type: guess.type, level: guess.level, confidence: guess.confidence, confirmedByUser: false, source: "filename", order: 0, analysisStatus: "pending", createdAt: "", ...over };
}

test("les noms de fichiers d'un vrai dossier d'architecte sont reconnus", () => {
  const cases: Array<[string, string, unknown]> = [
    ["PLAN_RDC.pdf", "floor_plan", 0],
    ["R+1 - etage.pdf", "floor_plan", 1],
    ["Niveau 2.pdf", "floor_plan", 2],
    ["plan-toiture.pdf", "roof_plan", "roof"],
    ["terrasse de toit.pdf", "roof_plan", "roof_terrace"],
    ["PLAN DE MASSE.pdf", "site_plan", null],
    ["facade-nord.jpg", "elevation", null],
    ["Coupe AA.pdf", "section", null],
    ["sous-sol.pdf", "floor_plan", -1],
  ];
  for (const [filename, type, level] of cases) {
    const guess = guessDocumentRole(filename, "application/pdf");
    assert.equal(guess.type, type, filename);
    assert.deepEqual(guess.level, level, filename);
  }
  // Une image sans indice est une référence d'ambiance, pas un plan : la deviner comme plan
  // enverrait une photo de salon dans la reconstruction du bâtiment.
  assert.equal(guessDocumentRole("IMG_4821.jpg", "image/jpeg").type, "reference_image");
});

test("l'incertitude est déclarée, jamais résolue en silence", () => {
  // Point 7 : « Nous pensons que… » plutôt qu'une invention.
  assert.equal(needsConfirmation(doc("d", "IMG_4821.jpg", { mimeType: "image/jpeg", confidence: 0.3 })), true);
  // Un plan de niveau dont on ignore LEQUEL empilerait deux étages au même endroit.
  assert.equal(needsConfirmation(doc("d", "plan.pdf")), true);
  assert.equal(needsConfirmation(doc("d", "PLAN_RDC.pdf")), false);
  // Une correction de l'utilisateur clôt la question.
  assert.equal(needsConfirmation(doc("d", "plan.pdf", { confirmedByUser: true })), false);
});

test("le dossier n'est reconstruit que lorsqu'il est réellement exploitable", () => {
  const rdc = doc("1", "PLAN_RDC.pdf");
  const etage = doc("2", "R+1.pdf");
  assert.equal(documentSetReadiness([rdc, etage]).ready, true);
  // Deux documents sur le même niveau : deux étages superposés au même endroit.
  assert.match(documentSetReadiness([rdc, doc("3", "rez-de-chaussee.pdf")]).reason ?? "", /même niveau/);
  // Aucun plan de niveau : rien à empiler.
  assert.match(documentSetReadiness([doc("4", "facade-sud.jpg")]).reason ?? "", /Aucun plan de niveau/);
  // Une incertitude non levée bloque la génération plutôt que de produire un bâtiment faux.
  assert.match(documentSetReadiness([rdc, doc("5", "plan.pdf")]).reason ?? "", /à confirmer/);
});

test("les niveaux sont empilés dans l'ordre vertical réel, toiture au-dessus des étages", () => {
  const documents = [doc("a", "toiture.pdf", { order: 0 }), doc("b", "R+1.pdf", { order: 1 }), doc("c", "PLAN_RDC.pdf", { order: 2 }), doc("d", "facade.jpg", { order: 3 })];
  // La façade n'est pas un niveau : elle ne doit pas entrer dans l'empilement.
  assert.deepEqual(orderedFloorDocuments(documents).map((item) => item.filename), ["PLAN_RDC.pdf", "R+1.pdf", "toiture.pdf"]);
});

test("plusieurs plans forment UN bâtiment : identifiants distincts, niveaux empilés, étages recalés", () => {
  // L'étage est volontairement décalé de +10 m en X : c'est le cas réel de deux scans qui ne
  // partagent pas leur origine. Sans recalage, il flotterait à côté du bâtiment.
  const rdc = planWith([[0, 0, 8, 0], [8, 0, 8, 6], [8, 6, 0, 6], [0, 6, 0, 0]], 2.8);
  const etage = planWith([[10, 0, 18, 0], [18, 0, 18, 6], [18, 6, 10, 6], [10, 6, 10, 0]]);
  const assembled = assembleMultiLevelPlan([
    { level: 0, name: "RDC", plan: rdc },
    { level: 1, name: "Étage 1", plan: etage },
  ]);

  assert.deepEqual(assembled.levels.map((level) => level.name), ["RDC", "Étage 1"]);
  // Empilement : l'étage commence au-dessus du RDC, hauteur réelle + plancher.
  assert.equal(assembled.levels[0].elevationZ, 0);
  assert.equal(assembled.levels[1].elevationZ, 2.8 + DEFAULT_SLAB_M);
  // Hauteur inconnue = valeur par défaut, mais DÉCLARÉE comme telle.
  assert.equal(assembled.levels[0].heightStatus, "known");
  assert.equal(assembled.levels[1].height, DEFAULT_LEVEL_HEIGHT_M);
  assert.equal(assembled.levels[1].heightStatus, "preview-default");

  // Aucune collision d'identifiants entre les deux analyses.
  const ids = assembled.plan.walls.map((wall) => wall.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(assembled.plan.walls.filter((wall) => wall.levelId === "level-1").length, 4);

  // Recalage : l'étage est ramené sur les MURS COMMUNS du RDC (ticket « RECALAGE RDC / ÉTAGE
  // EXACT » — auparavant sur les centres d'emprise, ce qui ne vaut que si les deux niveaux ont la
  // même emprise, et c'est justement le cas ici : quatre murs identiques, translatés de +10 m).
  assert.equal(assembled.alignment[1].alignedOn, "axes");
  assert.equal(assembled.alignment[1].offset.x, -10);
  const upper = assembled.plan.walls.filter((wall) => wall.levelId === "level-1");
  assert.equal(Math.min(...upper.map((wall) => Math.min(wall.start.x, wall.end.x))), 0);
  // L'altitude d'un étage est portée par SON NIVEAU (Level.elevationZ, vérifié plus haut), pas
  // répétée sur chaque mur : la scène place déjà chaque niveau à sa hauteur (voir LevelGroup).
  // La reporter aussi sur `baseElevationZ` l'ajoutait deux fois et faisait flotter l'étage.
  assert.ok(upper.every((wall) => wall.baseElevationZ === 0));

  // Une porte suit son mur hôte : sinon elle s'ouvrirait dans le vide.
  const door = assembled.plan.doors.find((item) => item.levelId === "level-1");
  assert.equal(door?.hostWallId, "level-1:wall-0");
  assert.ok(assembled.plan.walls.some((wall) => wall.id === door?.hostWallId));
  assert.equal(assembled.plan.stairs.filter((stair) => stair.levelId === "level-1").length, 1);

  // Recoller des analyses n'ajoute aucune certitude.
  assert.equal(assembled.plan.confidence, 0.9);
  assert.equal(levelDisplayName("roof_terrace"), "Terrasse toiture");
  assert.equal(levelDisplayName(0), "RDC");
});

// --- Routes du dossier (points 4, 5, 7) -----------------------------------------------------------
import { createUploadDocumentsHandler, createUpdateDocumentsHandler, createDeleteDocumentHandler, createListDocumentsHandler } from "../src/lib/projects/project-document-handler.ts";

function fakeStore() {
  const state: { documents: ProjectDocument[] } = { documents: [] };
  const files = new Set<string>();
  let counter = 0;
  const deps = {
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async (id: string, userId: string) => (id === "p1" && userId === "u1" ? { id, documents: state.documents } : null),
    saveDocuments: async (_id: string, _userId: string, documents: ProjectDocument[]) => {
      state.documents = documents.map((document, index) => ({ ...document, order: index }));
      return { documents: state.documents };
    },
    putFile: async ({ documentId }: { documentId: string }) => { files.add(documentId); },
    removeFile: async ({ documentId }: { documentId: string }) => { files.delete(documentId); },
    newId: () => `doc${++counter}`,
    now: () => "2026-09-02T00:00:00.000Z",
  };
  return { deps, state, files };
}

function upload(names: Array<[string, string]>) {
  const form = new FormData();
  for (const [name, type] of names) form.append("documents", new File([new Uint8Array([1, 2, 3])], name, { type }));
  return new Request("http://x/api/projects/p1/documents", { method: "POST", body: form });
}

test("un dépôt multiple crée le dossier entier d'un coup, chaque document classé et ordonné", async () => {
  const { deps, files } = fakeStore();
  const response = await createUploadDocumentsHandler(deps)(
    upload([["PLAN_RDC.pdf", "application/pdf"], ["R+1.pdf", "application/pdf"], ["plan-toiture.pdf", "application/pdf"], ["facade-sud.jpg", "image/jpeg"]]),
    { params: Promise.resolve({ id: "p1" }) },
  );
  assert.equal(response.status, 201);
  const payload = await response.json();
  assert.equal(payload.documents.length, 4);
  assert.deepEqual(payload.documents.map((d: ProjectDocument) => d.type), ["floor_plan", "floor_plan", "roof_plan", "elevation"]);
  assert.deepEqual(payload.documents.map((d: ProjectDocument) => d.order), [0, 1, 2, 3]);
  assert.equal(files.size, 4, "chaque fichier doit être écrit sur disque");
  // Les quatre documents appartiennent au MÊME projet : c'est toute la différence avec quatre
  // projets séparés (point 5).
  assert.ok(payload.documents.every((d: ProjectDocument) => d.projectId === "p1"));
  assert.equal(payload.readiness.ready, true);
});

test("une correction de l'utilisateur prime définitivement sur la devinette", async () => {
  const { deps, state } = fakeStore();
  await createUploadDocumentsHandler(deps)(upload([["scan001.pdf", "application/pdf"]]), { params: Promise.resolve({ id: "p1" }) });
  assert.equal(state.documents[0].confirmedByUser, false);
  const patched = await createUpdateDocumentsHandler(deps)(
    new Request("http://x", { method: "PATCH", body: JSON.stringify({ documents: [{ id: "doc1", type: "floor_plan", level: 2 }] }) }),
    { params: Promise.resolve({ id: "p1" }) },
  );
  const payload = await patched.json();
  assert.equal(payload.documents[0].level, 2);
  assert.equal(payload.documents[0].confirmedByUser, true);
  assert.equal(payload.documents[0].source, "user");
  assert.equal(payload.readiness.ready, true);
});

test("un dossier d'un autre compte est introuvable, et supprimer efface aussi le fichier", async () => {
  const { deps, files } = fakeStore();
  await createUploadDocumentsHandler(deps)(upload([["PLAN_RDC.pdf", "application/pdf"]]), { params: Promise.resolve({ id: "p1" }) });
  const foreign = { ...deps, requireUser: async () => ({ userId: "autre", email: "x@test" }) };
  assert.equal((await createListDocumentsHandler(foreign)(new Request("http://x"), { params: Promise.resolve({ id: "p1" }) })).status, 404);
  assert.equal((await createDeleteDocumentHandler(foreign)(new Request("http://x"), { params: Promise.resolve({ id: "p1", documentId: "doc1" }) })).status, 404);
  assert.equal(files.size, 1, "le fichier d'un autre compte ne doit surtout pas être supprimé");
  const deleted = await createDeleteDocumentHandler(deps)(new Request("http://x"), { params: Promise.resolve({ id: "p1", documentId: "doc1" }) });
  assert.equal((await deleted.json()).documents.length, 0);
  assert.equal(files.size, 0);
});

// --- Reconstruction (points 6 et 28) ---------------------------------------------------------------
import { createRebuildProjectHandler } from "../src/lib/projects/project-rebuild-handler.ts";

test("les plans ne sont PAS analysés chacun dans son coin : ils forment un seul bâtiment", async () => {
  // C'est le critère de validation n°1 du point 28. Chaque document est bien analysé séparément
  // (c'est le seul moyen de lire un plan), mais le résultat est UN bâtiment à trois niveaux.
  const documents: ProjectDocument[] = [
    doc("d1", "PLAN_RDC.pdf", { order: 0 }),
    doc("d2", "R+1.pdf", { order: 1 }),
    doc("d3", "terrasse de toit.pdf", { order: 2 }),
    doc("d4", "facade-sud.jpg", { order: 3, mimeType: "image/jpeg" }),
  ];
  let savedPlan: ProjectPlan | null = null;
  let savedDocuments: ProjectDocument[] = [];
  const analysed: string[] = [];
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents }),
    getFile: async () => Buffer.from([1, 2, 3]),
    analyze: async (file) => { analysed.push(file.name); return planWith([[0, 0, 8, 0], [8, 0, 8, 6], [8, 6, 0, 6], [0, 6, 0, 0]], 2.6); },
    savePlan: async (_id, _userId, plan) => { savedPlan = plan as ProjectPlan; },
    saveDocuments: async (_id, _userId, next) => { savedDocuments = next as ProjectDocument[]; },
  })(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) });

  assert.equal(response.status, 201);
  const payload = await response.json();
  // La façade n'est PAS analysée comme un niveau : ce n'est pas de la géométrie de plancher.
  assert.deepEqual(analysed, ["PLAN_RDC.pdf", "R+1.pdf", "terrasse de toit.pdf"]);
  assert.deepEqual(payload.levels.map((level: { name: string }) => level.name), ["RDC", "Étage 1", "Terrasse toiture"]);
  // Un seul plan enregistré, contenant les trois niveaux — pas trois plans séparés.
  assert.equal(savedPlan!.levels.length, 3);
  assert.equal(new Set(savedPlan!.walls.map((wall) => wall.levelId)).size, 3);
  assert.ok(payload.levels[1].elevationZ > payload.levels[0].elevationZ);
  assert.ok(payload.levels[2].elevationZ > payload.levels[1].elevationZ);
  // La façade est marquée « ignorée », pas laissée en attente pour toujours.
  assert.equal(savedDocuments.find((d) => d.id === "d4")?.analysisStatus, "skipped");
  assert.equal(savedDocuments.find((d) => d.id === "d1")?.analysisStatus, "analyzed");
});

test("un dossier incertain refuse la reconstruction AVANT tout appel payant", async () => {
  let called = 0;
  const response = await createRebuildProjectHandler({
    requireUser: async () => ({ userId: "u1", email: "u@test" }),
    getProject: async () => ({ id: "p1", documents: [doc("d1", "PLAN_RDC.pdf"), doc("d2", "scan002.pdf")] }),
    getFile: async () => Buffer.from([1]),
    analyze: async () => { called += 1; return planWith([[0, 0, 1, 0]]); },
    savePlan: async () => {}, saveDocuments: async () => {},
  })(new Request("http://x", { method: "POST" }), { params: Promise.resolve({ id: "p1" }) });
  assert.equal(response.status, 409);
  assert.equal((await response.json()).code, "DOCUMENTS_NOT_READY");
  assert.equal(called, 0, "aucune analyse ne doit partir sur un dossier non confirmé");
});

test("un élément détecté sans position n'empêche pas d'assembler les niveaux", () => {
  // Rendu par une analyse d'image IA : un élément « vu », sans coordonnées. Il faisait échouer toute
  // la reconstruction sur « Cannot read properties of undefined (reading 'x') ».
  const square = (): Array<[number, number, number, number]> => [[0, 0, 8, 0], [8, 0, 8, 6], [8, 6, 0, 6], [0, 6, 0, 0]];
  const sousSol = planWith(square());
  const rdc = planWith(square());
  (sousSol as unknown as { detectedElements: unknown[] }).detectedElements = [
    { id: "el-0", type: "other", name: "gaine", confidence: 0.4 },
    { id: "el-1", type: "other", name: "poteau", position: { x: 2, y: 2 }, confidence: 0.6 },
  ];
  const assembled = assembleMultiLevelPlan([{ level: -1, name: "Sous-sol", plan: sousSol }, { level: 0, name: "RDC", plan: rdc }]);
  const plan = (assembled as unknown as { plan?: ProjectPlan }).plan ?? (assembled as unknown as ProjectPlan);
  assert.equal(plan.levels.length, 2);
  assert.deepEqual(plan.detectedElements.map((element) => element.name), ["poteau"]);
});
