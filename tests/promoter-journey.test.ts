// Parcours PROMOTEUR / IMMOBILIER (ticket « PARCOURS PROMOTEUR / IMMOBILIER »).
//
// Six tests ciblés : les cinq étapes dans l'ordre, l'unique action recommandée qui suit les
// données réelles, la prochaine étape de CHAQUE programme avec les mots du métier, les accès
// rapides qui mènent tous quelque part, les supports « prêts à montrer » qui n'apparaissent que
// s'ils existent (et aucun faux partage public), et un vocabulaire commercial sans jargon.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildPromoterJourney, nextStepForProgram, type PromoterProjectState } from "../src/lib/workspace/promoter-journey.ts";

const root = join(import.meta.dirname, "..");
const program = (patch: Partial<PromoterProjectState> = {}): PromoterProjectState => ({
  id: "prog-1", name: "Résidence Horizon", documentCount: 3, hasPlan: false, levelCount: 0,
  furnitureCount: 0, materialCount: 0, exteriorCount: 0, renderCount: 0, videoCount: 0, tourPointCount: 0, datCount: 0, ...patch,
});

test("cinq étapes dans l'ordre du ticket, avec une vraie image chacune", () => {
  const { steps } = buildPromoterJourney([]);
  assert.deepEqual(steps.map((step) => step.id), ["importer", "batir", "valoriser", "supports", "presenter"]);
  assert.deepEqual(steps.map((step) => step.title), [
    "Importer mon programme", "Créer les logements en 3D", "Valoriser le projet",
    "Créer les supports commerciaux", "Présenter aux clients",
  ]);
  for (const step of steps) {
    assert.ok(step.copy.length > 0 && step.copy.length <= 100, `texte trop long : ${step.title}`);
    assert.ok(existsSync(join(root, "public", step.media)), `image absente : ${step.media}`);
  }
});

test("une seule action recommandée, qui suit les vraies données du programme", () => {
  const empty = buildPromoterJourney([]);
  assert.equal(empty.next.label, "Importer mon programme");
  assert.equal(empty.next.href, "/projets/nouveau?type=plan");
  assert.equal(empty.summary, null);
  assert.equal(empty.steps.filter((step) => step.state === "current").length, 1);

  // La chaîne demandée, étape par étape.
  assert.equal(buildPromoterJourney([program()]).next.label, "Créer le bâtiment 3D");
  assert.equal(buildPromoterJourney([program({ hasPlan: true, levelCount: 3 })]).next.label, "Choisir les matériaux");
  assert.equal(buildPromoterJourney([program({ hasPlan: true, materialCount: 4 })]).next.label, "Générer les rendus");
  assert.equal(buildPromoterJourney([program({ hasPlan: true, materialCount: 4, renderCount: 2 })]).next.label, "Préparer la présentation client");
  const presented = buildPromoterJourney([program({ hasPlan: true, levelCount: 3, materialCount: 4, renderCount: 2, tourPointCount: 5 })]);
  assert.equal(presented.next.label, "Générer le DAT");
  assert.equal(presented.summary, "Résidence Horizon · 3 niveaux · 2 rendus");
  assert.deepEqual(presented.steps.map((step) => step.state), ["done", "done", "done", "done", "done"]);
});

test("la prochaine étape d'un programme est dite avec les mots du métier, et ouvre le bon écran", () => {
  assert.deepEqual(nextStepForProgram(program()), { title: "Plans reçus", cta: "Créer le bâtiment 3D", href: "/projets/prog-1" });
  assert.deepEqual(nextStepForProgram(program({ hasPlan: true })), { title: "3D créée", cta: "Choisir les matériaux", href: "/projets/prog-1?outil=materials" });
  assert.deepEqual(nextStepForProgram(program({ hasPlan: true, furnitureCount: 6 })), { title: "Projet aménagé", cta: "Générer les rendus", href: "/projets/prog-1?outil=render" });
  assert.deepEqual(nextStepForProgram(program({ hasPlan: true, exteriorCount: 4, renderCount: 3 })), { title: "Rendus disponibles", cta: "Préparer la présentation client", href: "/projets/prog-1?outil=tour" });
  // Un extérieur posé compte comme une valorisation : l'étape ne redemande jamais ce qui est fait.
  assert.notEqual(nextStepForProgram(program({ hasPlan: true, exteriorCount: 2 })).cta, "Choisir les matériaux");
  assert.equal(nextStepForProgram(program({ hasPlan: true, materialCount: 1, renderCount: 1, videoCount: 1, datCount: 2 })).cta, "Ouvrir le programme");
});

test("les accès rapides du métier mènent tous quelque part, à vide comme avec un bâtiment", () => {
  const empty = buildPromoterJourney([]);
  assert.deepEqual(empty.quickAccess.map((entry) => entry.label), [
    "Import multi-plans", "DWG", "IFC", "Rendu intérieur", "Rendu extérieur", "Paysages", "Visite 360°", "Vidéo", "DAT",
  ]);
  // Sans bâtiment, tout ramène à l'import — jamais vers une liste vide ni une page d'outil.
  for (const entry of empty.quickAccess) assert.equal(entry.href, "/projets/nouveau?type=plan", `${entry.label} sans issue`);
  // Avec un bâtiment, chaque entrée ouvre le panneau réel du Studio.
  const built = buildPromoterJourney([program({ hasPlan: true })]).quickAccess;
  const href = (id: string) => built.find((entry) => entry.id === id)?.href;
  assert.equal(href("render-interior"), "/projets/prog-1?outil=render");
  assert.equal(href("render-exterior"), "/projets/prog-1?outil=render");
  assert.equal(href("landscape"), "/projets/prog-1?outil=exterior");
  assert.equal(href("tour"), "/projets/prog-1?outil=tour");
  assert.equal(href("dat"), "/cabinet");
});

test("« Prêt à montrer » ne liste que ce qui EXISTE, et n'invente aucun partage public", () => {
  assert.deepEqual(buildPromoterJourney([program({ hasPlan: true })]).deliverables, []);
  const rich = buildPromoterJourney([program({ hasPlan: true, renderCount: 3, videoCount: 1, tourPointCount: 4, datCount: 2 })]);
  assert.deepEqual(rich.deliverables.map((item) => item.label), ["3 rendus", "1 vidéo", "4 points de visite", "2 DAT"]);
  assert.deepEqual(rich.deliverables.map((item) => item.href), ["/rendus", "/videos", "/projets/prog-1?outil=tour", "/cabinet"]);
  // Aucune notion de lien public/partagé : elle n'existe pas dans le produit.
  const source = readFileSync(join(root, "src", "lib", "workspace", "promoter-journey.ts"), "utf8");
  const code = source.split("\n").filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*")).join("\n");
  for (const fake of ["partage", "public", "share", "lien client"]) assert.ok(!code.toLowerCase().includes(fake), `faux partage exposé : ${fake}`);
});

test("vocabulaire commercial immobilier, et parcours réservé au mode promoteur", () => {
  const journey = buildPromoterJourney([program({ hasPlan: true, levelCount: 4 })]);
  const words = [...journey.steps.flatMap((step) => [step.title, step.copy, step.cta]), journey.next.label].join(" ").toLowerCase();
  for (const jargon of ["adapter", "snapshot", "pipeline", "provider", "sceneedits", "projectplan", "canonical", "ifc adapter"]) {
    assert.ok(!words.includes(jargon), `jargon exposé : ${jargon}`);
  }
  for (const expected of ["programme", "logements", "rendus", "visite"]) assert.ok(words.includes(expected), `mot métier manquant : ${expected}`);
  const dashboard = readFileSync(join(root, "src", "app", "dashboard", "page.tsx"), "utf8");
  assert.ok(dashboard.includes('mode.id === "real_estate" ? await'));
  assert.ok(dashboard.includes("{promoter && <PromoterJourney"));
});
