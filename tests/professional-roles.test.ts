import assert from "node:assert/strict";
import test from "node:test";
import { PROFESSIONAL_ROLES, isProfessionalRole, deriveAccountType } from "../src/lib/auth/professional-roles.ts";

// Étape "MASTER PRODUCT PASS", point 12 (inscription Particulier/Professionnel) : ces fonctions
// pures pilotent à la fois SignupForm (étape 1 de l'inscription) et AccountTypeForm (/parametres) —
// une seule source de vérité pour la liste de profils, jamais deux listes qui pourraient diverger.
test("isProfessionalRole accepte uniquement les valeurs réellement listées dans PROFESSIONAL_ROLES", () => {
  for (const role of PROFESSIONAL_ROLES) assert.equal(isProfessionalRole(role.value), true);
  assert.equal(isProfessionalRole("profil-invente"), false);
  assert.equal(isProfessionalRole(""), false);
});

test("deriveAccountType : seuls vendeur-marque et fabricant rejoignent le bucket vendeur (gestion catalogue)", () => {
  assert.equal(deriveAccountType("vendeur-marque"), "vendeur");
  assert.equal(deriveAccountType("fabricant"), "vendeur");
  assert.equal(deriveAccountType("architecte"), "architecte");
  assert.equal(deriveAccountType("decorateur"), "architecte");
  assert.equal(deriveAccountType("autre"), "architecte");
  assert.equal(deriveAccountType(undefined), "architecte");
});
