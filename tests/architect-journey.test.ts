// Parcours ARCHITECTE (ticket « PARCOURS ARCHITECTE SIMPLE ET LUDIQUE »).
//
// Six tests ciblés sur ce qui rend le parcours compréhensible pour quelqu'un qui découvre le
// produit : l'ORDRE des six étapes, l'état calculé sur des PREUVES (et non sur des clics), la
// prochaine action recommandée, des destinations qui fonctionnent à chaque moment du parcours, le
// résumé du dossier tel que le ticket le demande, et l'absence d'écran qui annonce « bientôt
// disponible » pour une capacité déjà livrée.
//
// Aucun appel réseau, aucun appel IA : le module de parcours est pur.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildArchitectJourney, documentChipLabel, type ArchitectProjectState } from "../src/lib/workspace/architect-journey.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";

const document = (id: string, filename: string, patch: Partial<ProjectDocument> = {}): ProjectDocument => ({
  id, projectId: "p1", filename, mimeType: "application/dxf", byteSize: 1024,
  type: "floor_plan", level: 0, confirmedByUser: true, confidence: 0.9, source: "filename",
  order: 0, analysisStatus: "analyzed", createdAt: "2026-09-03T10:00:00.000Z", ...patch,
});

const EMPTY: ArchitectProjectState = {
  projectId: null, projectName: null, documents: [], hasPlan: false, levelCount: 0,
  renderCount: 0, videoCount: 0, tourPointCount: 0, datCount: 0, documentsReady: false,
};

test("le parcours est TOUJOURS les six mêmes étapes, dans l'ordre du ticket", () => {
  const journey = buildArchitectJourney(EMPTY);
  assert.deepEqual(journey.steps.map((step) => step.id), ["creer", "verifier", "batir", "modifier", "presenter", "documenter"]);
  assert.deepEqual(journey.steps.map((step) => step.title), [
    "Créer mon projet", "Vérifier mon dossier", "Créer la 3D", "Modifier mon projet", "Présenter", "Documenter",
  ]);
  assert.deepEqual(journey.steps.map((step) => step.index), [1, 2, 3, 4, 5, 6]);
  // Un texte par étape, une ligne : on ne remplace pas un menu illisible par un pavé illisible.
  assert.ok(journey.steps.every((step) => step.copy.length > 0 && step.copy.length <= 90));
  assert.ok(journey.steps.every((step) => step.media.startsWith("/media/") && step.cta.length > 0));
});

test("un compte NEUF est dirigé vers la seule action qui a du sens : créer son projet", () => {
  const journey = buildArchitectJourney(EMPTY);
  assert.equal(journey.next.label, "Créer mon projet");
  assert.equal(journey.next.href, "/projets/nouveau?type=plan");
  assert.equal(journey.steps[0].state, "current");
  // Aucune étape n'est cochée sans preuve, et aucune ne prétend être en cours en même temps.
  assert.equal(journey.steps.filter((step) => step.state === "done").length, 0);
  assert.equal(journey.steps.filter((step) => step.state === "current").length, 1);
  // Rien ne renvoie vers une liste vide (« Mes rendus », « Mes vidéos ») tant qu'aucun projet
  // n'existe : c'était le cul-de-sac le plus visible du tableau de bord.
  assert.ok(journey.steps.every((step) => step.href === "/projets/nouveau?type=plan"));
  assert.equal(journey.summary, null);
  assert.deepEqual(journey.chips, []);
});

test("l'état des étapes se déduit du DOSSIER RÉEL, jamais d'un clic", () => {
  const documents = [
    document("d1", "PLAN_RDC.dxf", { level: 0, order: 0 }),
    document("d2", "PLAN_R1.dxf", { level: 1, order: 1 }),
    document("d3", "PLAN_TOITURE.dxf", { type: "roof_plan", level: "roof", order: 2 }),
  ];
  const deposited = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documents, documentsReady: true });
  // Documents déposés et classés : les deux premières étapes sont faites, la 3D devient l'action.
  assert.deepEqual(deposited.steps.map((step) => step.state), ["done", "done", "current", "todo", "todo", "todo"]);
  assert.equal(deposited.next.label, "Créer mon bâtiment 3D");
  assert.equal(deposited.steps[0].detail, "3 documents déposés");
  assert.equal(deposited.steps[1].detail, "Classement confirmé");

  // Un classement encore incertain BLOQUE l'étape de vérification, et le dit.
  const unsure = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documents: [...documents, document("d4", "scan.pdf", { type: "other", level: null, confirmedByUser: false, confidence: 0.2 })], documentsReady: false });
  assert.equal(unsure.steps[1].state, "current");
  assert.equal(unsure.steps[1].detail, "Un rôle reste à confirmer");

  // Une planche CAD découpée n'est PAS comptée en double : seules ses vues comptent.
  const withSource = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documentsReady: true, documents: [...documents, document("d5", "PLANCHE.dwg", { type: "other", level: null, isViewSource: true, order: 3 })] });
  assert.equal(withSource.steps[0].detail, "3 documents déposés");
});

test("une fois la 3D créée, chaque étape ouvre le BON panneau du Studio", () => {
  const built = buildArchitectJourney({
    ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documentsReady: true, hasPlan: true, levelCount: 3,
    documents: [document("d1", "PLAN_RDC.dxf")],
  });
  assert.deepEqual(built.steps.map((step) => step.state), ["done", "done", "done", "done", "current", "todo"]);
  assert.equal(built.next.label, "Créer un rendu photoréaliste");
  // Des destinations réelles : le Studio ouvert sur le panneau attendu, et le DAT là où il se
  // produit vraiment — jamais une page de présentation d'outil.
  assert.equal(built.steps[1].href, "/projets/p1?outil=sources");
  assert.equal(built.steps[2].href, "/projets/p1");
  assert.equal(built.steps[3].href, "/projets/p1?outil=structure");
  assert.equal(built.steps[4].href, "/projets/p1?outil=render");
  assert.equal(built.steps[5].href, "/cabinet");
  assert.equal(built.steps[2].detail, "3 niveaux");

  // Avec un rendu déjà produit, la recommandation avance : visite et vidéo.
  const presented = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documentsReady: true, hasPlan: true, documents: [document("d1", "PLAN_RDC.dxf")], renderCount: 2, videoCount: 1 });
  assert.equal(presented.steps[4].cta, "Créer une visite ou une vidéo");
  // Un rendu existe déjà : la recommandation passe à l'étape suivante, jamais à une déjà faite.
  assert.equal(presented.next.label, "Générer le DAT");
  assert.equal(presented.steps[4].href, "/projets/p1?outil=tour");
  assert.equal(presented.steps[4].detail, "2 rendus · 1 vidéo");
  assert.equal(presented.steps[5].state, "current");

  // Tout fait : la dernière étape reste l'action proposée, jamais un écran sans issue.
  const complete = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documentsReady: true, hasPlan: true, documents: [document("d1", "PLAN_RDC.dxf")], renderCount: 1, datCount: 2 });
  assert.equal(complete.steps.filter((step) => step.state === "done").length, 6);
  assert.equal(complete.next.label, "Générer le DAT");
  assert.equal(complete.steps[5].detail, "2 versions générées");
});

test("le dossier est résumé comme le demande le ticket : « 5 documents » puis RDC ✓ · Étage 1 ✓ …", () => {
  const documents = [
    document("d1", "PLAN_RDC.dxf", { level: 0, order: 0 }),
    document("d2", "PLAN_R1.dxf", { level: 1, order: 1 }),
    document("d3", "TOITURE.dxf", { type: "roof_plan", level: "roof", order: 2 }),
    document("d4", "COUPE_AA.pdf", { type: "section", level: null, order: 3 }),
    document("d5", "FACADE_SUD.jpg", { type: "elevation", level: null, order: 4 }),
  ];
  const journey = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documents, documentsReady: true });
  assert.equal(journey.summary, "Villa Aurore — 5 documents");
  assert.deepEqual(journey.chips.map((chip) => chip.label), ["RDC", "Étage 1", "Toiture", "Coupe", "Façade"]);
  assert.ok(journey.chips.every((chip) => chip.confirmed));
  // Un document dont le rôle n'est pas tranché est marqué comme tel — pas coché par optimisme.
  const doubtful = buildArchitectJourney({ ...EMPTY, projectId: "p1", projectName: "Villa Aurore", documentsReady: false, documents: [document("d1", "scan.pdf", { type: "other", level: null, confirmedByUser: false, confidence: 0.2 })] });
  assert.equal(doubtful.chips[0].confirmed, false);
  assert.equal(documentChipLabel(document("d9", "x.dxf", { type: "floor_plan", level: -1 })), "Sous-sol 1");
});

test("plus aucun écran n'annonce « bientôt disponible » une capacité déjà livrée", () => {
  // La page d'un projet SANS plan est l'écran où arrive un architecte qui vient de créer son
  // dossier. Elle affichait dix étapes dont huit en « Bientôt disponible » — 3D, matériaux, rendu,
  // visite, vidéo — toutes réellement livrées. Garde structurelle : ce texte ne doit pas revenir.
  const source = readFileSync(join(import.meta.dirname, "..", "src", "app", "projets", "[id]", "page.tsx"), "utf8");
  // Les commentaires du fichier RACONTENT ce défaut : seul le code rendu est vérifié ici.
  const page = source.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n");
  assert.ok(!page.includes("Bientôt disponible"), "aucune capacité livrée ne doit être annoncée comme à venir");
  assert.ok(!page.includes("En préparation"));
  assert.ok(page.includes("Créer mon bâtiment 3D"), "l'écran porte l'action réelle du moment");
  assert.ok(page.includes("/dashboard"), "et un retour vers le parcours");
});
