import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reconcilePdfPages, type ReconcilablePage } from "../src/lib/projects/pdf-page-reconciliation.ts";
import { createFileProjectStore } from "../src/lib/projects/project-store.ts";
import type { PdfPageClassification, PdfPageType } from "../src/lib/projects/pdf-page-classification.ts";
import type { ProjectDocument } from "../src/lib/projects/project-document.ts";

// Ticket « PAGES MENUISERIE DÉTECTÉES MAIS ABSENTES DU PROJET ».
//
// MESURÉ SUR LE DOSSIER RÉEL. La décomposition d'une liasse est un instantané pris à l'import, et
// jamais revu. Le classificateur a appris depuis à reconnaître le repérage menuiserie et les coupes
// de faux plafond ; les liasses déjà importées, elles, sont restées telles quelles :
//   Maçonnerie (9 p.)     : p.7, p.8, p.9 « Repérage menuiserie »   ABSENTES
//   Façades/coupes (8 p.) : p.6 « Repérage menuiserie »             ABSENTE
//   Faux plafond (5 p.)   : p.4, p.5 « Coupes de faux plafond »     ABSENTES
// Toutes les pages manquantes, et elles seules, appartiennent aux deux familles apprises depuis —
// d'où 38 ouvertures génériques et aucune fiche de menuiserie dans la reconstruction.

const classification = (over: Partial<PdfPageClassification> & { type: PdfPageType }): PdfPageClassification => ({
  structure: null, level: null, scale: null, confidence: 0.9, sourceKind: "cartouche",
  contributionAllowed: ["openings_detail"], label: "Repérage menuiserie", reason: "cartouche", ...over,
});
const page = (pageNumber: number, over: Partial<PdfPageClassification> & { type: PdfPageType }): ReconcilablePage =>
  ({ pageId: `p${pageNumber}`, pageNumber, classification: classification(over) });

const source: ProjectDocument = {
  id: "liasse", projectId: "p1", filename: "Plan maconnerie.pdf", mimeType: "application/pdf", byteSize: 10,
  type: "other", level: null, confirmedByUser: true, confidence: 1, source: "user", order: 0,
  analysisStatus: "skipped", createdAt: "2026-09-06T00:00:00.000Z", isViewSource: true,
};
const derived = (viewId: string, over: Partial<ProjectDocument> = {}): ProjectDocument => ({
  ...source, id: `doc-${viewId}`, filename: `Plan maconnerie.pdf — ${viewId}`, type: "floor_plan", level: 0,
  analysisStatus: "pending", sourceDocumentId: "liasse", viewId, pageType: "plan_maconnerie", isViewSource: undefined, ...over,
});

/** La liasse du dossier réel : couverture, plans, puis les trois repérages menuiserie. */
const PAGES: ReconcilablePage[] = [
  page(1, { type: "cover", contributionAllowed: [], label: "Couverture" }),
  page(3, { type: "plan_maconnerie", level: 0, contributionAllowed: ["xy"], label: "Plan de maçonnerie — RDC" }),
  page(4, { type: "plan_maconnerie", level: 1, contributionAllowed: ["xy"], label: "Plan de maçonnerie — étage 1" }),
  page(7, { type: "menuiserie_schedule", level: 0 }),
  page(8, { type: "menuiserie_schedule", level: 0 }),
  page(9, { type: "menuiserie_schedule", level: 0 }),
];
let counter = 0;
const run = (documents: ProjectDocument[], pages: ReconcilablePage[] = PAGES) => reconcilePdfPages({
  documents, listPages: async () => pages, newId: () => `neuf-${counter += 1}`, now: () => "2026-09-06T20:00:00.000Z",
});

test("une page utile absente du dossier est rattachée, et une seconde passe n'en rattache aucune", async () => {
  const before = [source, derived("p3"), derived("p4", { level: 1 })];
  const { documents, attached } = await run(before);

  assert.deepEqual(attached.map((entry) => entry.viewId), ["p7", "p8", "p9"], "les trois repérages menuiserie rejoignent le dossier");
  assert.equal(documents.length, before.length + 3);
  const menuiserie = documents.filter((document) => document.pageType === "menuiserie_schedule");
  // Le RÔLE de la page voyage avec elle : c'est lui, et non le type de document, qui dit à
  // l'enrichissement d'aller y chercher les fiches.
  assert.deepEqual(menuiserie.map((document) => document.viewId), ["p7", "p8", "p9"]);
  assert.deepEqual(menuiserie.map((document) => document.sourceDocumentId), ["liasse", "liasse", "liasse"]);
  assert.equal(menuiserie.every((document) => document.level === 0), true, "le niveau lu est conservé");
  // « Annexe » n'est jamais « non importée » : un repérage menuiserie ne crée aucun mur et rejoint
  // pourtant le dossier. Mais une page qui n'apporte RIEN — couverture, rôle non reconnu — reste
  // dehors : la rattacher n'ajouterait que du bruit à décider.
  assert.equal(documents.some((document) => document.viewId === "p1"), false, "la couverture reste dehors");
  assert.equal((await run([source], [page(2, { type: "other", contributionAllowed: [], label: "Type à confirmer" })])).attached.length, 0);

  // IDEMPOTENCE : rien ne bouge plus. Sans cela, chaque chargement de page recréerait les mêmes
  // pages avec de nouveaux identifiants, et le dossier gonflerait à l'infini.
  const second = await run(documents);
  assert.deepEqual(second.attached, []);
  assert.equal(second.documents.length, documents.length);
});

test("une page écartée volontairement ne revient jamais", async () => {
  // Décochée à l'import, ou supprimée après coup : les deux s'écrivent au même endroit.
  const withExclusion = [{ ...source, excludedViewIds: ["p8", "p9"] }, derived("p3")];
  const { documents, attached } = await run(withExclusion);
  assert.deepEqual(attached.map((entry) => entry.viewId), ["p4", "p7"], "seules les pages jamais écartées sont rattachées");
  assert.equal(documents.some((document) => document.viewId === "p8"), false);
  assert.equal(documents.some((document) => document.viewId === "p9"), false);

  // Une page d'un AUTRE OUVRAGE n'est pas rattachée d'office : l'importer fusionnerait deux
  // bâtiments. Elle reste proposée à l'écran, jamais décidée à la place de l'utilisateur.
  const neighbour = await run([source], [page(6, { type: "structural_detail", structure: "Loge gardien", contributionAllowed: ["local_detail"] })]);
  assert.deepEqual(neighbour.attached, []);
});

test("les pages déjà présentes ne sont jamais retouchées", async () => {
  // Un type et un niveau corrigés à la main : la réconciliation complète le dossier, elle ne le
  // rejuge pas. Sans cette garantie, chaque chargement effacerait la correction de l'utilisateur.
  const corrected = derived("p3", { type: "roof_plan", level: "roof_terrace", confirmedByUser: true, source: "user", confidence: 1 });
  const { documents } = await run([source, corrected]);
  const again = documents.find((document) => document.viewId === "p3")!;
  assert.deepEqual(again, corrected);
  assert.equal(documents.filter((document) => document.viewId === "p3").length, 1, "aucune page en double");
  // Et la liasse elle-même reste la pièce jointe qu'elle est.
  assert.equal(documents.find((document) => document.id === "liasse")!.isViewSource, true);
});

test("après enregistrement et relecture, le dossier retrouve exactement les mêmes pages", async () => {
  const store = createFileProjectStore(await mkdtemp(join(tmpdir(), "r3d-docs-")));
  const project = await store.create({ userId: "u1", name: "Villa", sourceType: "plan-analysis" });
  const { documents } = await run([{ ...source, projectId: project.id, excludedViewIds: ["p9"] }, derived("p3", { projectId: project.id })]);
  await store.saveDocumentsIfOwned(project.id, "u1", documents);

  // RELECTURE COMPLÈTE, comme après un rechargement de page ou un redémarrage du serveur.
  const reloaded = await store.getForUser(project.id, "u1");
  assert.deepEqual(
    reloaded!.documents.map((document) => `${document.viewId ?? "source"}:${document.pageType ?? "-"}`),
    documents.map((document) => `${document.viewId ?? "source"}:${document.pageType ?? "-"}`),
    "mêmes pages, mêmes rôles",
  );
  // Ces deux champs ont déjà disparu à la relecture par le passé, chacun en silence : le rôle de la
  // page, et maintenant la liste des pages écartées. Une réconciliation qui les perdrait rattacherait
  // à chaque chargement une page que l'utilisateur a retirée.
  assert.deepEqual(reloaded!.documents.find((document) => document.id === "liasse")!.excludedViewIds, ["p9"]);
  assert.equal(reloaded!.documents.filter((document) => document.pageType === "menuiserie_schedule").length, 2);

  // Et une réconciliation relancée sur le dossier RELU ne change rien : c'est la garantie demandée.
  const stable = await run(reloaded!.documents);
  assert.deepEqual(stable.attached, []);
});
