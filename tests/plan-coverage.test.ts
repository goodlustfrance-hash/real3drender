import assert from "node:assert/strict";
import test from "node:test";
import { planCoverage, coverageSentence, coverageLabel, PLAN_COVERAGE_LABELS } from "../src/lib/3d/plan-coverage.ts";
import type { ArchitecturalCompleteness, ArchitecturalEvidence, CompletionState } from "../src/lib/architecture/completeness.ts";

let counter = 0;
function evidence(state: CompletionState, kind: ArchitecturalEvidence["evidenceKind"] = "element"): ArchitecturalEvidence {
  counter += 1;
  return {
    id: `e${counter}`, category: "wall", label: "Mur", state, reason: "test",
    source: { documentId: "doc", page: 1 }, classification: "geometry", evidenceKind: kind,
  };
}
const report = (entries: ArchitecturalEvidence[]): ArchitecturalCompleteness => ({ entries, coverage: [], ready: false });

// --- LA RÈGLE QUI PRIME : « COMPLÈTE » NE SE PRONONCE QUE SI RIEN NE RESTE --------------------------

test("« Complète » exige zéro reste : un seul élément en attente l'interdit", () => {
  assert.equal(planCoverage(report([evidence("reconstructed"), evidence("reconstructed")])).grade, "complete");
  assert.equal(planCoverage(report([...Array.from({ length: 20 }, () => evidence("reconstructed")), evidence("requires_user_resolution")])).grade, "bonne");
});

test("un seul élément partiel interdit « Complète », même sans rien en attente", () => {
  assert.equal(planCoverage(report([...Array.from({ length: 20 }, () => evidence("reconstructed")), evidence("partially_reconstructed")])).grade, "bonne");
});

test("un seul élément absent interdit « Complète »", () => {
  assert.equal(planCoverage(report([...Array.from({ length: 20 }, () => evidence("reconstructed")), evidence("missing")])).grade, "bonne");
});

test("une décision utilisateur VAUT reconstruction : c'est tout l'objet du parcours assisté", () => {
  assert.equal(planCoverage(report([evidence("user_resolved"), evidence("reconstructed")])).grade, "complete");
});

test("majoritairement non reconstruit = « Partielle », jamais « Bonne »", () => {
  const entries = [evidence("reconstructed"), ...Array.from({ length: 9 }, () => evidence("missing"))];
  const coverage = planCoverage(report(entries));
  assert.equal(coverage.grade, "partielle");
  assert.equal(coverage.covered, 1);
  assert.equal(coverage.documented, 10);
});

// --- CE QUI NE DOIT PAS GONFLER LE CHIFFRE --------------------------------------------------------

test("une MENTION de texte ne compte jamais comme un élément reconstruit", () => {
  const coverage = planCoverage(report([evidence("reconstructed"), evidence("missing", "mention"), evidence("missing", "mention")]));
  assert.equal(coverage.documented, 1, "les mentions sortent du dénominateur");
  assert.equal(coverage.mentionsOnly, 2);
  assert.equal(coverage.grade, "complete", "le seul élément réel est reconstruit");
  assert.match(coverageSentence(coverage) as string, /2 mentions/, "les mentions restent dites, jamais effacées");
});

test("un dossier fait UNIQUEMENT de mentions n'est pas mesurable — aucun niveau n'est inventé", () => {
  const coverage = planCoverage(report([evidence("missing", "mention"), evidence("reconstructed", "mention")]));
  assert.equal(coverage.grade, null);
  assert.equal(coverageLabel(coverage), "non mesurée");
  assert.match(coverageSentence(coverage) as string, /pas mesurable/);
});

test("un élément volontairement non modélisé sort du dénominateur, sans être passé sous silence", () => {
  const coverage = planCoverage(report([evidence("reconstructed"), evidence("intentionally_not_modeled")]));
  assert.equal(coverage.documented, 1);
  assert.equal(coverage.excluded, 1);
  assert.equal(coverage.grade, "complete");
  assert.match(coverageSentence(coverage) as string, /volontairement non modélisé/);
});

// --- ABSENCE DE RAPPORT ---------------------------------------------------------------------------

test("aucun rapport, ou rapport vide : couverture NULLE et aucune phrase creuse", () => {
  for (const value of [undefined, null, report([])]) {
    const coverage = planCoverage(value);
    assert.equal(coverage.grade, null);
    assert.equal(coverage.documented, 0);
    assert.equal(coverageSentence(coverage), null);
    assert.equal(coverageLabel(coverage), "non mesurée");
  }
});

// --- LA PHRASE DU TICKET --------------------------------------------------------------------------

test("la phrase donne le compte réel et ce qui reste à confirmer — chaque nombre vient du rapport", () => {
  const entries = [
    ...Array.from({ length: 5 }, () => evidence("reconstructed")),
    evidence("requires_user_resolution"), evidence("requires_user_resolution"),
  ];
  const coverage = planCoverage(report(entries));
  const sentence = coverageSentence(coverage) as string;
  assert.match(sentence, /5 éléments documentés sur 7 sont reconstruits/);
  assert.match(sentence, /2 restent à confirmer/);
  assert.equal(coverage.grade, "partielle", "5 sur 7 ne fait pas 75 %");
});

test("le singulier est respecté : « 1 élément … est reconstruit », jamais « 1 éléments »", () => {
  const sentence = coverageSentence(planCoverage(report([evidence("reconstructed"), evidence("missing")]))) as string;
  assert.match(sentence, /1 élément documenté sur 2 est reconstruit\./);
  assert.match(sentence, /1 n'a pas été retrouvé/);
});

test("chaque niveau porte un libellé lisible, et « Complète » n'est qu'un des trois", () => {
  assert.deepEqual(Object.keys(PLAN_COVERAGE_LABELS).sort(), ["bonne", "complete", "partielle"]);
  assert.equal(coverageLabel(planCoverage(report([evidence("reconstructed")]))), "Complète");
});
