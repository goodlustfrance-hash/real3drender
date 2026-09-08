import assert from "node:assert/strict";
import test from "node:test";
import { resolveAppUrl } from "../src/lib/app-url.ts";

// Non-régression du bug "après déconnexion, redirection vers http://localhost:3001/" (étape
// "PASSE FONCTIONNELLE UX", point 4) : la cause exacte était `new URL("/", request.url)` /
// `new URL("/connexion", request.url)`, qui reflètent l'origine perçue par Next.js DERRIÈRE le
// reverse proxy plutôt que le domaine public réel — resolveAppUrl() ne lit JAMAIS request.url/un
// en-tête Host, seulement APP_URL (ou son repli fixe), ce qui rend ce bug structurellement
// impossible tant que logout/middleware l'utilisent (voir route.ts/middleware.ts).
test("resolveAppUrl : par défaut (sans APP_URL), renvoie le domaine de production réel, jamais localhost", () => {
  assert.equal(resolveAppUrl({}), "https://real3drender.com");
});

test("resolveAppUrl : ne contient jamais \"localhost\" ni le port interne 3001, quel que soit l'environnement fourni", () => {
  const withoutAppUrl = resolveAppUrl({ NODE_ENV: "production", PORT: "3001" });
  assert.equal(withoutAppUrl.includes("localhost"), false);
  assert.equal(withoutAppUrl.includes("3001"), false);
});

test("resolveAppUrl : respecte APP_URL si défini explicitement, sans slash final", () => {
  assert.equal(resolveAppUrl({ APP_URL: "https://staging.real3drender.com/" }), "https://staging.real3drender.com");
  assert.equal(resolveAppUrl({ APP_URL: "https://staging.real3drender.com" }), "https://staging.real3drender.com");
});
