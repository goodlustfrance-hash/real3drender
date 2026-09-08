import { destroySession } from "@/lib/auth/session.ts";
import { resolveAppUrl } from "@/lib/app-url.ts";

// Bug corrigé (étape "PASSE FONCTIONNELLE UX") : `new URL("/", request.url)` redirigeait vers
// l'origine perçue par Next.js DERRIÈRE le reverse proxy (observé : http://localhost:3001), jamais
// le domaine public réel — voir resolveAppUrl (app-url.ts), seule source de vérité pour toute URL
// absolue construite côté serveur.
export async function POST() {
  await destroySession();
  return Response.redirect(`${resolveAppUrl()}/`, 303);
}
