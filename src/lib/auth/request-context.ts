import { AsyncLocalStorage } from "node:async_hooks";

// Contexte de requête minimal (étape "PASSE PRODUIT MAJEURE", point 1B : clé API personnelle par
// admin) — porte UNIQUEMENT le userId de la requête en cours, jamais un objet plus large. Permet à
// resolveProviderKey() (provider-config-store.ts) de retrouver la clé PERSONNELLE de l'utilisateur
// courant SANS changer la signature `providerFactory: () => Provider | null` utilisée par les 5
// handlers IA existants (render-handler.ts, video-handler.ts, etc.) ni leurs très nombreux tests —
// une alternative aurait été de faire transiter `userId` en paramètre explicite de chaque factory,
// ce qui aurait cascadé en changement de type sur chaque handler ET chaque test déjà écrit pour ces
// 5 capacités. `enterWith` (et non `run`) : requireUser()/requireVerifiedUser() (session.ts)
// l'appellent juste avant de RETOURNER le userId résolu, sans jamais englober le reste du handler
// dans un callback — le contexte reste actif pour toute la suite de la chaîne asynchrone de CETTE
// requête (Next.js maintient déjà un contexte asynchrone par requête, c'est ainsi que `cookies()`
// fonctionne en interne).
const storage = new AsyncLocalStorage<{ userId: string }>();

export function setCurrentUserId(userId: string): void { storage.enterWith({ userId }); }
export function currentUserId(): string | undefined { return storage.getStore()?.userId; }
