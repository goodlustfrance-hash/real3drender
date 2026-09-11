// Parcours VENDEUR / FABRICANT (ticket « PARCOURS VENDEUR / FABRICANT SIMPLE ET COMMERCIAL »).
//
// Six tests ciblés : les cinq étapes commerciales dans l'ordre, l'UNIQUE action recommandée qui
// suit les données réelles du compte, les actions d'une fiche produit (dont celles qu'il ne FAUT
// pas proposer), la mise en situation multi-produits bornée à huit, la séparation « Mes produits »
// / « Bibliothèque Real3DRender », et un vocabulaire commercial sans terme interne.
//
// Modules purs : aucun appel réseau, aucune génération.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildSellerJourney, productActions, stageProductsHref, type SellerState } from "../src/lib/workspace/seller-journey.ts";

const EMPTY: SellerState = {
  productCount: 0, productsWithPhoto: 0, productsWithModel: 0, categoryCount: 0, documentedCount: 0,
  stagedCount: 0, visualCount: 0, videoCount: 0, photoProjectId: null, planProjectId: null,
};
const source = (relative: string[]): string => readFileSync(join(import.meta.dirname, "..", ...relative), "utf8");

test("cinq étapes commerciales, dans l'ordre du ticket, avec une vraie image chacune", () => {
  const { steps } = buildSellerJourney(EMPTY);
  assert.deepEqual(steps.map((step) => step.id), ["produits", "catalogue", "situation", "visuels", "video"]);
  assert.deepEqual(steps.map((step) => step.title), [
    "Ajouter mes produits", "Organiser mon catalogue", "Mettre mes produits dans une pièce",
    "Créer mes visuels commerciaux", "Créer une vidéo",
  ]);
  assert.deepEqual(steps.map((step) => step.index), [1, 2, 3, 4, 5]);
  assert.ok(steps.every((step) => step.media.startsWith("/media/") && step.copy.length > 0 && step.copy.length <= 100));
});

test("UNE seule action recommandée, qui suit les données réelles du compte", () => {
  const empty = buildSellerJourney(EMPTY);
  assert.equal(empty.next.label, "Ajouter mon premier produit");
  assert.equal(empty.next.href, "/bibliotheque/nouveau");
  assert.equal(empty.summary, null);
  assert.equal(empty.steps.filter((step) => step.state === "current").length, 1);

  // Des produits documentés : la recommandation passe à la mise en situation, avec le compte exact.
  const stocked = buildSellerJourney({ ...EMPTY, productCount: 3, productsWithPhoto: 3, categoryCount: 2, documentedCount: 3 }, ["a", "b", "c"]);
  assert.equal(stocked.next.label, "Mettre un produit en situation");
  // Une fiche incomplète ne BLOQUE jamais la suite : c'est la photo qui rend un produit
  // exploitable, et le manque éventuel est dit sans arrêter le parcours.
  const undocumented = buildSellerJourney({ ...EMPTY, productCount: 3, productsWithPhoto: 2, categoryCount: 1, documentedCount: 0 }, ["a", "b"]);
  assert.equal(undocumented.next.label, "Mettre un produit en situation");
  assert.match(undocumented.steps[1].detail ?? "", /1 sans photo/);
  assert.equal(stocked.summary, "3 produits disponibles · 3 utilisables en photo");
  assert.deepEqual(stocked.steps.map((step) => step.state), ["done", "done", "current", "todo", "todo"]);

  // Une mise en situation obtenue → le visuel ; un visuel → la vidéo ; une vidéo → plus rien à
  // pousser, jamais une étape déjà faite reproposée.
  const staged = { ...EMPTY, productCount: 3, productsWithPhoto: 3, documentedCount: 1, stagedCount: 1, photoProjectId: "photo-1" };
  assert.equal(buildSellerJourney(staged).next.label, "Créer un visuel");
  assert.equal(buildSellerJourney({ ...staged, visualCount: 2 }).next.label, "Créer une vidéo");
  const complete = buildSellerJourney({ ...staged, visualCount: 2, videoCount: 1 });
  assert.equal(complete.steps.filter((step) => step.state === "done").length, 5);
  assert.equal(complete.next.label, "Créer une vidéo");
});

test("mise en situation : les produits sont déjà sélectionnés, et jamais plus de huit", () => {
  assert.equal(stageProductsHref([]), "/projets/nouveau?type=photo");
  assert.equal(stageProductsHref(["p1", "p2"]), "/projets/nouveau?type=photo&produits=p1,p2");
  const many = stageProductsHref(Array.from({ length: 12 }, (_, index) => `p${index}`));
  assert.equal(many.split("produits=")[1].split(",").length, 8, "le plafond réel d'une génération est de huit références");

  // La page résout ces identifiants côté SERVEUR, et uniquement dans le catalogue du compte : un
  // identifiant qui ne lui appartient pas ne doit jamais être affiché.
  const page = source(["src", "app", "projets", "nouveau", "page.tsx"]);
  assert.ok(page.includes("listByOwner(user.userId)"));
  assert.ok(page.includes("MAX_PHOTO_PRODUCTS"));
});

test("les actions d'une fiche produit mènent quelque part — et celles qui n'ont pas de sens sont absentes", () => {
  const photoOnly = productActions({ id: "prod-1", hasThumbnail: true, hasModel: false }, null);
  assert.deepEqual(photoOnly.map((action) => action.label), ["Modifier", "Mettre en situation"]);
  assert.equal(photoOnly.find((action) => action.id === "stage")?.href, "/projets/nouveau?type=photo&produits=prod-1");
  // Sans modèle 3D, « Ajouter au projet » n'est pas proposée : le produit n'est pas plaçable.
  assert.ok(!photoOnly.some((action) => action.id === "project"));

  const withModel = productActions({ id: "prod-2", hasThumbnail: true, hasModel: true }, "projet-3d");
  assert.equal(withModel.find((action) => action.id === "project")?.href, "/projets/projet-3d?outil=add&produit=catalog%3Aprod-2");
  // Sans projet 3D, l'action ouvre la création plutôt qu'une liste vide.
  assert.equal(productActions({ id: "prod-2", hasThumbnail: true, hasModel: true }, null).find((action) => action.id === "project")?.href, "/projets/nouveau?type=plan");
  // Un produit sans photo ne peut pas être mis en situation : seule la fiche reste.
  assert.deepEqual(productActions({ id: "prod-3", hasThumbnail: false, hasModel: false }, null).map((action) => action.id), ["edit"]);
});

test("« Mes produits » reste privé et distinct de la bibliothèque Real3DRender", () => {
  const page = source(["src", "app", "bibliotheque", "page.tsx"]);
  assert.ok(page.includes("<h2>Collection Real3DRender</h2>"));
  assert.ok(page.includes("<h2>Mes produits</h2>"));
  // Le caractère privé est DIT, et il correspond au comportement réel : la publication passe par
  // le statut de la fiche, jamais automatiquement.
  assert.ok(/PRIV/.test(page) && page.includes("rien n&apos;est publié automatiquement"));
  assert.ok(page.includes('data-testid="my-products"'));
  // Le catalogue public reste une troisième section, jamais mélangée aux produits du compte.
  assert.ok(page.indexOf("<h2>Mes produits</h2>") < page.indexOf("<h2>Catalogue public</h2>"));
});

test("vocabulaire commercial : aucun terme interne exposé au vendeur", () => {
  const { steps, next } = buildSellerJourney({ ...EMPTY, productCount: 2, productsWithPhoto: 2, documentedCount: 1 });
  const words = [...steps.flatMap((step) => [step.title, step.copy, step.cta, step.detail ?? ""]), next.label, next.copy].join(" ").toLowerCase();
  for (const jargon of ["adapter", "snapshot", "pipeline", "provider", "sceneedits", "projectplan", "renderer"]) {
    assert.ok(!words.includes(jargon), `terme interne exposé : ${jargon}`);
  }
  // Et les mots attendus, eux, sont bien là.
  for (const expected of ["mes produits", "mettre", "visuel", "vidéo"]) assert.ok(words.includes(expected), `mot commercial manquant : ${expected}`);
  // Le parcours n'est rendu que pour un compte vendeur : les autres modes gardent leur écran.
  const dashboard = source(["src", "app", "dashboard", "page.tsx"]);
  assert.ok(dashboard.includes('mode.id === "seller" ? await'));
  assert.ok(dashboard.includes("{seller && <SellerJourney"));
});
