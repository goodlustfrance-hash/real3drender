import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { sessionUserId } from "@/lib/auth/route-guard";
import { COOKIE_NAME } from "@/lib/auth/session";
import { isEmailVerified } from "@/lib/auth/users";
import { EMAIL_NOT_VERIFIED_BODY, VERIFICATION_REQUIRED_ROUTE, isApiPath, requiresVerifiedEmail } from "@/lib/auth/verified-gate";
import { resolveAppUrl } from "@/lib/app-url";

// Garde-fou de route (finalisation "protéger toutes les routes privées") : /dashboard, /parametres
// et /projets (création et détail inclus) affichent des données propres à l'utilisateur connecté —
// jamais accessibles sans session valide. Vérifie le jeton directement (verifySessionToken,
// fonction pure) plutôt que d'appeler getSession() (next/headers, incompatible middleware) : même
// secret, même règle de validité, aucune logique dupliquée. `runtime: "nodejs"` requis :
// verifySessionToken dépend de node:crypto (HMAC), et la vérification d'email ci-dessous lit la
// fiche du compte sur disque — ni l'un ni l'autre n'existe dans le runtime Edge par défaut.
//
// DEUXIÈME RÈGLE, ticket « FINITION PRODUIT » : une session valide ne suffit plus. Tant que
// l'adresse email n'est pas confirmée, l'espace connecté est RÉELLEMENT fermé (voir
// verified-gate.ts pour la liste exacte) — pas seulement signalé par un bandeau. C'est ici, côté
// serveur, avant tout rendu, que la règle s'applique : taper l'URL à la main ne la contourne pas.
// Les routes /api/** matchées ci-dessous reçoivent un 403 JSON (contrat existant des handlers),
// jamais une redirection HTML qui casserait un `response.json()` côté client ; une session
// ABSENTE sur /api/** est laissée aux handlers eux-mêmes, qui répondent déjà 401 JSON.
export const runtime = "nodejs";

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(COOKIE_NAME)?.value;
  const session = sessionUserId(token, process.env.AUTH_SESSION_SECRET);

  if (!session) {
    if (isApiPath(pathname)) return NextResponse.next();
    // resolveAppUrl(), jamais request.url : voir app-url.ts (même bug que la redirection de
    // déconnexion, corrigé partout où une URL absolue est construite côté serveur).
    const loginUrl = new URL("/connexion", resolveAppUrl());
    loginUrl.searchParams.set("from", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (requiresVerifiedEmail(pathname) && !(await isEmailVerified(session))) {
    if (isApiPath(pathname)) return NextResponse.json(EMAIL_NOT_VERIFIED_BODY, { status: 403 });
    return NextResponse.redirect(new URL(VERIFICATION_REQUIRED_ROUTE, resolveAppUrl()));
  }

  return NextResponse.next();
}

// /admin et /bibliotheque ajoutés (étape "PASSE PRODUCT CREDIBILITY / PRO") : ce middleware ne
// vérifie qu'une session VALIDE (ligne 1 de défense) — la vérification du rôle super_admin pour
// /admin reste entièrement à la charge de requireAdmin() (ligne 2, voir session.ts), appelée en
// tout premier dans admin/layout.tsx : masquer /admin dans l'UI n'est jamais la protection réelle.
// /rendus, /videos, /outils et /inspirations ajoutés à l'étape "CONSOLIDATION PRODUIT" (points
// 7/29/30/35) : ces quatre pages vivent dans l'espace connecté (AppShell, sidebar, données du
// compte pour les deux premières). Sans elles dans ce matcher, un visiteur anonyme recevait le
// chrome de l'espace Studio — exactement le défaut déjà corrigé sur /catalogue. Constaté en
// production : /rendus et /videos répondaient 200 au lieu de rediriger.
// /decouvrir (ticket « MES PROJETS ≠ PROJETS DÉMO ») : les projets démo ouvrent le Studio réel,
// donc le chrome de l'espace connecté — un visiteur anonyme est renvoyé vers /connexion, la vitrine
// publique restant /demo/[slug].
// Ticket « FINITION PRODUIT » : /cabinet (le DAT) et /verification-requise rejoignent la liste des
// pages, et les routes d'API du compte y sont ajoutées pour que le blocage d'un email non vérifié
// ne s'arrête pas au premier écran (voir VERIFIED_API_PREFIXES). /api/auth/** en est volontairement
// absent : se déconnecter reste possible sans email vérifié.
export const config = {
  matcher: [
    "/dashboard/:path*",
    "/parametres/:path*",
    "/projets/:path*",
    "/admin/:path*",
    "/bibliotheque/:path*",
    "/rendus/:path*",
    "/videos/:path*",
    "/outils/:path*",
    "/inspirations/:path*",
    "/decouvrir/:path*",
    "/cabinet/:path*",
    "/livrables/:path*",
    "/verification-requise/:path*",
    "/api/projects/:path*",
    "/api/plans/:path*",
    "/api/catalog/products/:path*",
    "/api/account/cabinet/:path*",
    "/api/account/presentation/:path*",
    "/api/demo/:path*",
  ],
};
