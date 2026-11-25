// Accès RÉELLEMENT interdit tant que l'email n'est pas vérifié (ticket « FINITION PRODUIT —
// EMAIL OBLIGATOIREMENT VÉRIFIÉ »).
//
// Avant ce ticket, un compte non vérifié voyait son tableau de bord avec un simple avertissement :
// seules les cinq routes IA à coût réel étaient bloquées (requireVerifiedUser, session.ts). Ce
// module transforme cet avertissement en RÈGLE : il décrit, en une seule liste, ce qu'un compte non
// vérifié n'a pas le droit d'ouvrir — pages ET routes d'API. Il est PUR (aucun import next/*, aucun
// accès disque) pour rester testable en Node nu et être partagé sans duplication entre le
// middleware (pages) et les routes d'API.
//
// La décision se prend sur le CHEMIN, jamais sur ce que l'interface affiche : une URL tapée à la
// main tombe exactement sur la même règle qu'un clic. Le contrôle est appliqué côté serveur, dans
// le middleware (voir src/middleware.ts), avant que la page ne soit rendue.

/** Écran unique autorisé à un compte connecté mais non vérifié : vérification, renvoi du lien,
 *  correction de l'adresse, déconnexion. Tout le reste de l'espace y est renvoyé. */
export const VERIFICATION_REQUIRED_ROUTE = "/verification-requise";

/** Pages de l'espace connecté. Un compte non vérifié n'en ouvre AUCUNE : Studio et Photo Studio
 *  vivent sous /projets, la bibliothèque privée sous /bibliotheque, les rendus, les vidéos, la
 *  visite 360° (route /projets/[id]/visite) et le DAT (/cabinet) sous leurs propres racines. */
export const VERIFIED_PAGE_PREFIXES = [
  "/dashboard",
  "/projets",
  "/bibliotheque",
  "/rendus",
  "/videos",
  "/cabinet",
  "/livrables",
  "/decouvrir",
  "/outils",
  "/inspirations",
  "/parametres",
  "/admin",
] as const;

/** Routes d'API qui créent, lisent ou transforment les données d'un compte — la même règle que les
 *  pages, appliquée à ce que le navigateur appelle ensuite. Sans elles, un compte non vérifié
 *  bloqué sur l'écran de vérification pourrait encore piloter l'application à la main. */
export const VERIFIED_API_PREFIXES = [
  "/api/projects",
  "/api/plans",
  "/api/catalog/products",
  "/api/account/cabinet",
  "/api/account/presentation",
  "/api/demo",
] as const;

function startsWithSegment(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

/** `true` si CE chemin exige un email vérifié. Le chemin est comparé par SEGMENT : « /projetsxyz »
 *  n'est pas « /projets », et « /verification-requise » n'est jamais capturé par la règle qu'il
 *  sert lui-même à expliquer. */
export function requiresVerifiedEmail(pathname: string): boolean {
  if (startsWithSegment(pathname, VERIFICATION_REQUIRED_ROUTE)) return false;
  return [...VERIFIED_PAGE_PREFIXES, ...VERIFIED_API_PREFIXES].some((prefix) => startsWithSegment(pathname, prefix));
}

/** `true` pour une route d'API : la réponse à un accès refusé doit alors rester du JSON (contrat
 *  existant des handlers, voir video-handler.ts et consorts), jamais une redirection HTML qui
 *  arriverait dans un `response.json()` côté client. */
export function isApiPath(pathname: string): boolean {
  return startsWithSegment(pathname, "/api");
}

export const EMAIL_NOT_VERIFIED_BODY = { error: "Adresse email non vérifiée.", code: "EMAIL_NOT_VERIFIED" } as const;
