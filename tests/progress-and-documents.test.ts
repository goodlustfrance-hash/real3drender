// Ticket « PROGRESSION RÉELLE + MULTI-DOCUMENTS » — 6 tests ciblés sur les deux règles qui doivent
// tenir : ne jamais afficher un pourcentage qui n'a pas été mesuré, et compter un dossier
// exactement pour ce qu'il contient.
import assert from "node:assert/strict";
import test from "node:test";
import { displayablePercent, formatElapsed, stepStates, PIPELINE_STEPS } from "../src/lib/ui/operation-progress.ts";
import { summariseDocuments, describeDocumentSet } from "../src/lib/projects/document-summary.ts";
import { documentSetReadiness, guessDocumentRole, needsConfirmation, type ProjectDocument } from "../src/lib/projects/project-document.ts";

const document = (filename: string, over: Partial<ProjectDocument> = {}): ProjectDocument => {
  const guess = guessDocumentRole(filename, filename.endsWith(".pdf") ? "application/pdf" : "image/jpeg");
  return {
    id: `doc-${filename}`, projectId: "p1", filename, mimeType: filename.endsWith(".pdf") ? "application/pdf" : "image/jpeg",
    byteSize: 120_000, type: guess.type, level: guess.level, confirmedByUser: false, confidence: guess.confidence,
    source: "filename", order: 0, analysisStatus: "pending", createdAt: new Date().toISOString(), ...over,
  };
};

test("aucun pourcentage n'est inventé : seule une valeur réelle et plausible est affichable", () => {
  assert.equal(displayablePercent(0), 0);
  assert.equal(displayablePercent(66.6), 67);
  assert.equal(displayablePercent(100), 100);
  // Rien de mesuré, ou une valeur aberrante : PAS de pourcentage — l'interface passe alors en
  // barre indéterminée + chronomètre, jamais en progression estimée.
  for (const value of [null, undefined, NaN, Infinity, -1, 101]) {
    assert.equal(displayablePercent(value as number), null, String(value));
  }
});

test("sans avancement réel, aucune étape n'est déclarée faite ni en cours", () => {
  assert.deepEqual(stepStates(3, null), ["unknown", "unknown", "unknown"]);
  // Avec un état RÉEL (statut d'un job vidéo), les étapes se positionnent vraiment.
  assert.deepEqual(stepStates(3, 0), ["current", "upcoming", "upcoming"]);
  assert.deepEqual(stepStates(3, 1), ["done", "current", "upcoming"]);
  // Les étapes vidéo suivent les 3 états réels du VideoJob.
  assert.deepEqual([...PIPELINE_STEPS.video], ["En file d'attente", "Traitement", "Terminé"]);
});

test("le chronomètre affiche le temps réellement écoulé, jamais un temps restant estimé", () => {
  assert.equal(formatElapsed(0), "0:00");
  assert.equal(formatElapsed(7_400), "0:07");
  assert.equal(formatElapsed(95_000), "1:35");
  assert.equal(formatElapsed(3_725_000), "1:02:05");
  assert.equal(formatElapsed(-500), "0:00");
});

test("un dossier complet est résumé par ce qu'il contient RÉELLEMENT", () => {
  const documents = [
    document("PLAN_RDC.pdf"), document("PLAN_R1.pdf"), document("PLAN_TOITURE.pdf"),
    document("COUPE_AA.pdf"), document("FACADE_SUD.jpg"),
  ];
  const summary = summariseDocuments(documents);
  assert.equal(summary.total, 5);
  assert.equal(summary.levels, 2, "RDC et étage 1 sont deux niveaux distincts");
  assert.equal(summary.roofPlans, 1);
  assert.equal(summary.sections, 1);
  assert.equal(summary.elevations, 1);
  assert.equal(describeDocumentSet(summary).join(" · "), "5 documents détectés · 2 niveaux · 1 toiture · 1 coupe · 1 façade");
  // Une catégorie absente n'est jamais listée : pas de « 0 plan de masse ».
  assert.ok(!describeDocumentSet(summary).some((line) => line.startsWith("0 ")));
});

test("les cinq documents forment UN dossier prêt à analyser, sans confirmation superflue", () => {
  const documents = [
    document("PLAN_RDC.pdf"), document("PLAN_R1.pdf"), document("PLAN_TOITURE.pdf"),
    document("COUPE_AA.pdf"), document("FACADE_SUD.jpg"),
  ];
  assert.deepEqual(documents.filter(needsConfirmation).map((entry) => entry.filename), []);
  assert.equal(documentSetReadiness(documents).ready, true);
  // Deux plans sur le même niveau ne doivent JAMAIS partir en analyse : ils s'empileraient au même
  // endroit. Le dossier reste un seul projet, mais l'utilisateur doit trancher.
  const conflicting = [...documents, document("PLAN_RDC_bis.pdf", { id: "doc-bis" })];
  const readiness = documentSetReadiness(conflicting);
  assert.equal(readiness.ready, false);
  assert.match(readiness.reason ?? "", /même niveau/);
});

test("un document au rôle incertain bloque l'analyse et est compté comme à confirmer", () => {
  const documents = [document("PLAN_RDC.pdf"), document("scan-2024-03.pdf")];
  const summary = summariseDocuments(documents);
  assert.equal(summary.unsure, 1, "un PDF sans indice de nom n'est pas classé d'office");
  const readiness = documentSetReadiness(documents);
  assert.equal(readiness.ready, false);
  assert.equal(readiness.pending.length, 1);
  // Une fois le rôle confirmé par l'utilisateur, le dossier redevient analysable.
  const confirmed = [documents[0], { ...documents[1], type: "section" as const, confirmedByUser: true }];
  assert.equal(documentSetReadiness(confirmed).ready, true);
  assert.equal(summariseDocuments(confirmed).sections, 1);
});
