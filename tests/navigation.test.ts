import assert from "node:assert/strict";
import test from "node:test";
import { getAppNavigation, isAppNavigationActive } from "../src/config/navigation.ts";
import { getFeatureStatus } from "../src/lib/feature-status.ts";

function findItem(groups: ReturnType<typeof getAppNavigation>, label: string) {
  for (const group of groups) {
    const item = group.items.find((entry) => entry.label === label);
    if (item) return item;
  }
  return undefined;
}

// Étape "MASTER PRODUCT PASS", point 1/15 : une capacité indisponible n'est plus affichée grisée
// avec un badge "Bientôt" (getAppNavigation ne renvoie plus de champ `disabled`) — elle est
// simplement ABSENTE de la navigation tant que son provider n'est pas configuré.
test("getAppNavigation : une capacité désactivée (aucun provider configuré) est absente de la navigation, jamais affichée grisée", () => {
  const groups = getAppNavigation(getFeatureStatus({}));
  assert.equal(findItem(groups, "Rendus"), undefined);
  assert.equal(findItem(groups, "Photo Studio"), undefined);
  assert.equal(findItem(groups, "Produit → Pièce"), undefined);
  assert.equal(findItem(groups, "Vidéos"), undefined);
  assert.ok(findItem(groups, "Plan Studio"));
  // Étape "CONSOLIDATION PRODUIT", points 7/30/35 : ces trois destinations existent toujours,
  // quel que soit l'état des fournisseurs IA — ce sont des pages réelles, pas des capacités.
  assert.ok(findItem(groups, "Tous les outils"));
  assert.ok(findItem(groups, "Bibliothèque"));
  assert.ok(findItem(groups, "Inspirations"));
});

test("getAppNavigation : une capacité dont le provider est configuré apparaît réellement dans la navigation", () => {
  const status = getFeatureStatus({ DESIGN_SUGGESTION_PROVIDER: "openrouter", IMAGE_RENDER_PROVIDER: "openrouter", PHOTO_REDESIGN_PROVIDER: "openrouter", VIDEO_GENERATION_PROVIDER: "openrouter" });
  const groups = getAppNavigation(status);
  for (const label of ["Plan Studio", "Rendus", "Photo Studio", "Produit → Pièce", "Vidéos", "Tous les outils", "Inspirations"]) {
    assert.ok(findItem(groups, label), `${label} devrait être présent`);
  }
});

test("getAppNavigation : Matériaux n'a plus d'entrée dédiée (gestion réelle via /bibliotheque, jamais un lien mort)", () => {
  const groups = getAppNavigation(getFeatureStatus({}));
  assert.equal(findItem(groups, "Matériaux"), undefined);
});

test("getAppNavigation : Administration n'apparaît que pour un super_admin", () => {
  const status = getFeatureStatus({});
  assert.equal(findItem(getAppNavigation(status, false), "Administration"), undefined);
  assert.ok(findItem(getAppNavigation(status, true), "Administration"));
});

test("getAppNavigation : aucun élément ACTIVÉ ne pointe vers \"#\" (un lien affiché cliquable doit toujours avoir une vraie destination)", () => {
  const status = getFeatureStatus({ DESIGN_SUGGESTION_PROVIDER: "openrouter", IMAGE_RENDER_PROVIDER: "openrouter", PHOTO_REDESIGN_PROVIDER: "openrouter", VIDEO_GENERATION_PROVIDER: "openrouter" });
  const groups = getAppNavigation(status);
  for (const group of groups) {
    for (const item of group.items) {
      if (!item.disabled) assert.notEqual(item.href, "#", `${item.label} activé ne doit pas pointer vers #`);
    }
  }
});

test("les trois studios ouvrent leur intention propre et un seul est sélectionné", () => {
  const nav = getAppNavigation(getFeatureStatus({ PHOTO_REDESIGN_PROVIDER: "configured" }));
  const studios = ["Plan Studio", "Photo Studio", "Produit → Pièce"].map((name) => findItem(nav, name)!);
  assert.equal(new Set(studios.map((item) => item.href)).size, 3);
  for (const selected of studios) {
    const url = new URL(selected.href, "https://example.test");
    assert.deepEqual(studios.filter((item) => isAppNavigationActive(url.pathname, item.href, url.searchParams)).map((item) => item.label), [selected.label]);
    assert.equal(isAppNavigationActive(url.pathname, "/projets", url.searchParams), false);
    assert.equal(isAppNavigationActive(url.pathname, "/projets/nouveau", url.searchParams), true, "entrée mobile Créer active");
  }
  assert.equal(isAppNavigationActive("/projets/mon-projet", "/projets", new URLSearchParams()), true);
  assert.equal(isAppNavigationActive("/dashboard", "/projets", new URLSearchParams()), false);
  assert.ok(studios.every((item) => !isAppNavigationActive("/projets/nouveau", item.href, new URLSearchParams())), "aucun studio présélectionné sur le choix initial");
});
