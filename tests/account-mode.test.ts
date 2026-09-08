// Mode d'utilisation du compte (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR »).
//
// Six tests ciblés sur ce qui doit tenir : les cinq modes existent avec de vrais visuels et de
// vraies destinations, le mode personnalise sans jamais restreindre, il se change et se conserve,
// et — le point le plus important — aucun choix public ne peut approcher un rôle d'administration.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ACCOUNT_MODES, ACCOUNT_MODE_CATALOG, ACCOUNT_MODE_CHOICES, accountModeDefinition, accountModeOrDefault, isAccountMode, resolveShortcutHref } from "../src/lib/auth/account-mode.ts";
import { createFileUserStore } from "../src/lib/auth/user-store.ts";
import { resolveToolAction } from "../src/lib/workspace/tool-catalog.ts";

const PUBLIC_DIR = new URL("../public", import.meta.url).pathname;

test("les cinq modes du ticket existent, avec un vrai visuel et un texte propre", async () => {
  assert.deepEqual(ACCOUNT_MODES, ["individual", "architecture", "design", "real_estate", "seller"]);
  assert.equal(ACCOUNT_MODE_CHOICES.length, 5);
  for (const mode of ACCOUNT_MODE_CHOICES) {
    assert.ok(mode.label.length > 0 && mode.tagline.length > 10, mode.id);
    // Une VRAIE image, pas une icône : le fichier doit exister dans public/.
    assert.match(mode.image, /^\/media\/.+\.(webp|jpg|png)$/, mode.id);
    await access(join(PUBLIC_DIR, mode.image));
    assert.ok(mode.imageAlt.length > 10, `alt descriptif attendu pour ${mode.id}`);
    assert.ok(mode.shortcuts.length >= 6, `${mode.id} : au moins 6 raccourcis`);
  }
  // Les intitulés exigés par le ticket.
  assert.equal(ACCOUNT_MODE_CATALOG.individual.label, "Particulier");
  assert.equal(ACCOUNT_MODE_CATALOG.architecture.label, "Architecte / Cabinet");
  assert.equal(ACCOUNT_MODE_CATALOG.seller.label, "Vendeur / Fabricant");
});

test("chaque raccourci pointe vers une destination RÉELLE", async () => {
  for (const mode of ACCOUNT_MODE_CHOICES) {
    for (const shortcut of mode.shortcuts) {
      // Un outil de scène doit être un panneau que le Studio sait réellement ouvrir.
      if (shortcut.tool) assert.equal(resolveToolAction(shortcut.tool), shortcut.tool, `${mode.id}/${shortcut.id}`);
      assert.match(shortcut.route, /^\/[a-z]/, `${mode.id}/${shortcut.id}`);
      await access(join(PUBLIC_DIR, shortcut.media));
      // Sans projet ouvert, jamais une URL de projet inventée.
      assert.equal(resolveShortcutHref(shortcut, null), shortcut.route);
    }
  }
  const tourShortcut = ACCOUNT_MODE_CATALOG.architecture.shortcuts.find((shortcut) => shortcut.id === "tour");
  assert.equal(resolveShortcutHref(tourShortcut!, "abc"), "/projets/abc?outil=tour");
});

test("le mode personnalise sans jamais restreindre", () => {
  // Les mises en avant demandées par le ticket, mode par mode.
  const labels = (id: (typeof ACCOUNT_MODES)[number]) => ACCOUNT_MODE_CATALOG[id].shortcuts.map((shortcut) => shortcut.label);
  assert.ok(labels("individual").includes("Transformer une pièce") && labels("individual").includes("Jardin"));
  assert.ok(labels("architecture").includes("DAT") && labels("architecture").includes("Visite virtuelle 360°"));
  assert.ok(labels("design").includes("Mobilier") && labels("design").includes("Lumière"));
  assert.ok(labels("real_estate").includes("Portfolio projet") && labels("real_estate").includes("Paysages"));
  assert.ok(labels("seller").includes("Ma bibliothèque") && labels("seller").includes("Ajouter un produit"));
  // Aucun mode n'est enfermé : Photo Studio reste proposé à l'architecte comme au vendeur, et le
  // particulier garde une entrée vers les plans — le mode ORDONNE, il ne supprime pas.
  const routes = (id: (typeof ACCOUNT_MODES)[number]) => ACCOUNT_MODE_CATALOG[id].shortcuts.map((shortcut) => shortcut.route);
  assert.ok(routes("individual").some((route) => route.includes("type=plan")));
  assert.ok(routes("seller").some((route) => route.includes("type=photo")));
  assert.ok(routes("architecture").some((route) => route.includes("/rendus") || route.includes("/videos")));
});

test("une valeur inconnue ne devient jamais un mode, et surtout jamais un rôle", () => {
  for (const forged of ["admin", "super_admin", "user", "", "INDIVIDUAL", null, undefined, 1, { id: "seller" }]) {
    assert.equal(isAccountMode(forged), false, String(forged));
    assert.equal(accountModeOrDefault(forged), "individual", String(forged));
  }
  // Aucune définition de mode ne porte, de près ou de loin, un rôle de sécurité.
  const serialized = JSON.stringify(ACCOUNT_MODE_CATALOG);
  assert.ok(!/super_admin|"admin"|role/i.test(serialized), "aucun rôle ne doit apparaître dans le catalogue des modes");
  assert.equal(accountModeDefinition("seller").id, "seller");
});

test("le mode est enregistré, relu, et modifiable — sans jamais toucher au rôle", async () => {
  const directory = await mkdtemp(join(tmpdir(), "account-mode-"));
  try {
    const users = createFileUserStore(directory);
    const created = await users.register("mode-qa@example.com", "MotDePasse!2026");
    assert.equal(created.ok, true);
    const userId = created.ok ? created.userId : "";
    // À l'inscription : le mode choisi est persisté tel quel.
    await users.updateProfile(userId, { accountMode: "architecture" });
    assert.equal((await users.getProfile(userId))?.accountMode, "architecture");
    assert.equal(await users.isAdmin(userId), false);
    // Changement depuis les paramètres : la nouvelle valeur remplace l'ancienne.
    await users.updateProfile(userId, { accountMode: "seller" });
    assert.equal((await users.getProfile(userId))?.accountMode, "seller");
    // Une tentative d'injection de rôle par le même chemin n'a aucun effet : ProfileUpdate ne
    // porte pas ce champ, et le store repart toujours de l'utilisateur stocké.
    await users.updateProfile(userId, { accountMode: "seller", role: "super_admin", accountType: "vendeur" } as never);
    assert.equal(await users.isAdmin(userId), false, "aucun mode ne peut promouvoir un compte");
    assert.equal((await users.getProfile(userId))?.accountMode, "seller");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("chaque mode a la bonne première étape, proposée et jamais imposée", () => {
  assert.equal(ACCOUNT_MODE_CATALOG.architecture.nextStep?.href, "/cabinet");
  assert.match(ACCOUNT_MODE_CATALOG.architecture.nextStep?.label ?? "", /Configurer mon cabinet/);
  assert.equal(ACCOUNT_MODE_CATALOG.seller.nextStep?.href, "/bibliotheque/nouveau");
  assert.match(ACCOUNT_MODE_CATALOG.seller.nextStep?.label ?? "", /Ajouter mon premier produit/);
  // Les autres modes n'ont aucune étape supplémentaire : rien n'est inventé pour remplir l'écran.
  assert.equal(ACCOUNT_MODE_CATALOG.individual.nextStep, null);
  assert.equal(ACCOUNT_MODE_CATALOG.design.nextStep, null);
  assert.equal(ACCOUNT_MODE_CATALOG.real_estate.nextStep, null);
});
