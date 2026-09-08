// Identité du compte en tête du tableau de bord (ticket « FINITION PRODUIT »).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACCOUNT_MODE_IDENTITY_LABELS, accountIdentity } from "../src/lib/workspace/account-identity.ts";
import { ACCOUNT_MODES } from "../src/lib/auth/account-mode.ts";

test("les trois formes du ticket sont écrites exactement comme demandé", () => {
  assert.deepEqual(
    accountIdentity({ email: "sophie@atelier-horizon.fr", mode: "architecture", displayName: "Sophie Martin", company: "Atelier Horizon" }),
    { title: "Bienvenue, Sophie Martin", subtitle: "Architecte / Cabinet — Atelier Horizon", modeLabel: "Architecte / Cabinet", organisation: "Atelier Horizon", isFallback: false },
  );
  assert.deepEqual(
    accountIdentity({ email: "marc@exemple.fr", mode: "individual", displayName: "Marc" }),
    { title: "Bienvenue, Marc", subtitle: "Particulier", modeLabel: "Particulier", organisation: null, isFallback: false },
  );
  // Sans nom mais avec une société : c'est la société qui signe, sans « Bienvenue, ».
  const seller = accountIdentity({ email: "contact@maison-nova.fr", mode: "seller", company: "Maison Nova" });
  assert.equal(seller.title, "Maison Nova");
  assert.equal(seller.subtitle, "Vendeur / Fabricant");
});

test("aucun nom n'est jamais inventé : sans profil, l'adresse est affichée telle quelle", () => {
  const identity = accountIdentity({ email: "j.durand@exemple.fr", mode: "real_estate" });
  assert.equal(identity.title, "Bienvenue, j.durand");
  assert.equal(identity.subtitle, "Promoteur / Immobilier");
  assert.equal(identity.isFallback, true, "l'appelant doit pouvoir proposer de compléter le profil");
  // Un champ rempli d'espaces n'est pas un nom.
  assert.equal(accountIdentity({ email: "a@b.fr", mode: "design", displayName: "   ", company: "  " }).title, "Bienvenue, a");
  // Le cabinet (celui qui signe les DAT) prime sur la société déclarative.
  assert.equal(accountIdentity({ email: "a@b.fr", mode: "architecture", company: "SARL A", cabinetName: "Atelier Nord" }).organisation, "Atelier Nord");
});

test("les cinq modes ont leur libellé, et AUCUN rôle de sécurité n'entre dans cette identité", () => {
  for (const mode of ACCOUNT_MODES) assert.ok(ACCOUNT_MODE_IDENTITY_LABELS[mode].length > 0, `libellé manquant : ${mode}`);
  assert.deepEqual(Object.values(ACCOUNT_MODE_IDENTITY_LABELS), ["Particulier", "Architecte / Cabinet", "Designer / Décorateur", "Promoteur / Immobilier", "Vendeur / Fabricant"]);
  // Le module ne peut structurellement pas afficher « admin » : il n'en parle nulle part.
  const source = readFileSync(join(import.meta.dirname, "..", "src", "lib", "workspace", "account-identity.ts"), "utf8");
  const code = source.split("\n").filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*") && !line.trim().startsWith("/*")).join("\n");
  assert.ok(!/role|admin/i.test(code), "le mode d'utilisation ne doit jamais être mêlé au rôle de sécurité");
});
