// Email obligatoirement vérifié (ticket « FINITION PRODUIT »).
//
// Ce que ce test protège : la LISTE des chemins réellement fermés à un compte non vérifié, et le
// fait que le contrôle soit branché côté SERVEUR (middleware), pas seulement affiché. Le middleware
// lui-même importe next/server et n'est pas chargeable par `node --test` : sa source est donc lue
// et vérifiée textuellement, comme pour les composants JSX (voir brand-logo.test.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EMAIL_NOT_VERIFIED_BODY, VERIFICATION_REQUIRED_ROUTE, isApiPath, requiresVerifiedEmail } from "../src/lib/auth/verified-gate.ts";

const root = join(import.meta.dirname, "..");
const read = (...parts: string[]): string => readFileSync(join(root, ...parts), "utf8");

test("tout ce que le ticket exige de fermer l'est réellement — y compris une URL tapée à la main", () => {
  const closed = [
    "/dashboard",
    "/projets",
    "/projets/abc",                    // Studio et Photo Studio
    "/projets/abc/visite",             // visite 360°
    "/bibliotheque",                   // bibliothèque privée
    "/bibliotheque/nouveau",
    "/rendus",
    "/videos",
    "/cabinet",                        // DAT
    "/parametres",
    "/admin",
    "/decouvrir/villa-architecture",
    // Les routes appelées ensuite par le navigateur : sans elles, l'écran serait la seule barrière.
    "/api/projects/abc/edits",
    "/api/projects/abc/videos",
    "/api/projects/abc/dat",
    "/api/plans/analyze",
    "/api/catalog/products/mine",
    "/api/demo/villa-architecture/dupliquer",
  ];
  for (const path of closed) assert.equal(requiresVerifiedEmail(path), true, `chemin resté ouvert : ${path}`);
});

test("les seules issues restent ouvertes : vérifier, renvoyer, corriger, se déconnecter", () => {
  const open = [
    VERIFICATION_REQUIRED_ROUTE,       // l'écran lui-même, et ses Server Actions (renvoi, correction)
    "/verifier-email",                 // le lien reçu par email : c'est LUI qui débloque le compte
    "/api/auth/logout",                // déconnexion
    "/connexion",
    "/inscription",
    "/",                               // vitrine publique
    "/aide",
    "/contact",
    "/catalogue",
    "/demo/villa-architecture",        // la vitrine démo publique, distincte de /decouvrir (privé)
  ];
  for (const path of open) assert.equal(requiresVerifiedEmail(path), false, `chemin fermé à tort : ${path}`);
  // Comparaison par SEGMENT : un chemin qui commence par les mêmes lettres n'est pas le même chemin.
  assert.equal(requiresVerifiedEmail("/projetsxyz"), false);
  assert.equal(isApiPath("/api/projects/x"), true);
  assert.equal(isApiPath("/apidoc"), false);
});

test("le contrôle est appliqué par le middleware, avant tout rendu — et répond en JSON aux API", () => {
  const middleware = read("src", "middleware.ts");
  // La décision vient du module partagé, jamais d'une seconde liste recopiée dans le middleware.
  assert.ok(middleware.includes("requiresVerifiedEmail(pathname)"));
  assert.ok(middleware.includes("await isEmailVerified(session)"));
  // Une page part vers l'écran de vérification ; une API reçoit un 403 JSON, jamais une
  // redirection HTML qui casserait le `response.json()` du client.
  assert.ok(middleware.includes(`NextResponse.redirect(new URL(VERIFICATION_REQUIRED_ROUTE, resolveAppUrl()))`));
  assert.ok(middleware.includes("NextResponse.json(EMAIL_NOT_VERIFIED_BODY, { status: 403 })"));
  assert.equal(EMAIL_NOT_VERIFIED_BODY.code, "EMAIL_NOT_VERIFIED");
  // Le middleware doit être RÉELLEMENT exécuté sur chacun de ces chemins : une règle correcte sur
  // un chemin non matché ne protège rien.
  const matcher = middleware.slice(middleware.indexOf("matcher:"));
  for (const prefix of ["/dashboard", "/projets", "/bibliotheque", "/rendus", "/videos", "/cabinet", "/parametres", "/admin", "/decouvrir", "/api/projects", "/api/plans", "/api/catalog/products", "/api/demo"]) {
    assert.ok(matcher.includes(`"${prefix}/:path*"`), `chemin absent du matcher : ${prefix}`);
  }
  // Node requis : la vérification lit la fiche du compte sur disque.
  assert.ok(middleware.includes('export const runtime = "nodejs"'));
  // Et l'inscription comme la connexion mènent désormais à cet écran, pas au tableau de bord :
  // le middleware y renverrait de toute façon, mais la redirection d'une Server Action se poursuit
  // côté client et laissait la page de connexion à l'écran sous l'URL /dashboard.
  assert.ok(read("src", "app", "inscription", "actions.ts").includes('redirect("/verification-requise")'));
  assert.ok(read("src", "app", "connexion", "actions.ts").includes('if (!(await isEmailVerified(user))) redirect("/verification-requise");'));
});
