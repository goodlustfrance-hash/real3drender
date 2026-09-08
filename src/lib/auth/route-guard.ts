import { verifySessionToken } from "./session-token.ts";

// Décision pure de protection de route (finalisation "protéger toutes les routes privées") —
// isolée de next/server (middleware.ts, non résolvable par `node --test`, voir tests/*-handler.ts
// pour le même principe déjà appliqué aux routes API) pour rester testable en Node nu. Le jeton
// falsifié/expiré est traité exactement comme absent (même principe que verifySessionToken lui-même
// : aucune distinction qui renseignerait un attaquant sur la cause du rejet).
export function isSessionValid(token: string | undefined, secret: string | undefined): boolean {
  if (!token || !secret) return false;
  return verifySessionToken(token, secret) !== null;
}

/** Identifiant du compte porté par un jeton VALIDE, ou `null` — même décision que isSessionValid
 *  ci-dessus, mais en conservant ce que le jeton dit du compte. Utilisé par le middleware pour
 *  aller lire l'état de vérification de CE compte (voir verified-gate.ts) : il ne doit surtout pas
 *  refaire sa propre vérification de signature, ni faire confiance à un identifiant non vérifié. */
export function sessionUserId(token: string | undefined, secret: string | undefined): { userId: string; email: string } | null {
  if (!token || !secret) return null;
  const payload = verifySessionToken(token, secret);
  return payload ? { userId: payload.userId, email: payload.email } : null;
}
