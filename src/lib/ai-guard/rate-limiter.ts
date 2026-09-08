// Limitation d'appel IA, transversale et indépendante de tout provider (aucune mention
// d'OpenAI ici). Ne stocke jamais de contenu de fichier ou de prompt : uniquement un
// identifiant utilisateur (fourni par requireUser(), voir src/lib/auth/session.ts), une clé de
// capacité (ex: "plan-analysis") et des compteurs numériques.
//
// Choix de stockage (à surveiller lors d'une évolution d'infrastructure) : en mémoire du
// process, sur le modèle déjà utilisé par src/lib/3d/geometry-cache.ts (Map + éviction par
// taille). Ce choix est correct et suffisant tant que le déploiement PM2 reste une seule
// instance en fork_mode (vérifié : `pm2 jlist` -> instances: 1, exec_mode: "fork_mode", au
// moment de l'étape 10b). Deux limites explicites à ce choix :
//   1) Le compteur est perdu à chaque redémarrage du process (déploiement, crash-loop PM2) :
//      un utilisateur repart avec un quota neuf. Acceptable pour un frein anti-abus, pas pour
//      un ledger de facturation.
//   2) Si real3drender passe un jour en mode cluster PM2 (plusieurs instances) ou derrière
//      plusieurs serveurs, CHAQUE instance tient son propre compteur : une limite de N
//      requêtes/fenêtre devient alors N × (nombre d'instances), donc contournable. Le jour où
//      ce passage à plusieurs instances est décidé, ce module doit être remplacé par un
//      stockage partagé (Redis typiquement) AVANT d'activer le scaling horizontal — pas après.
// Installer Redis maintenant serait prématuré : aucune route IA n'est encore branchée à
// l'interface (10c), le déploiement est mono-instance, et cela ajouterait un service à
// exploiter sans bénéfice actuel.

export interface RateLimitParams {
  userId: string;
  /** Capacité protégée (ex: "plan-analysis"), pour des quotas indépendants par fonctionnalité IA. */
  key: string;
  /** Nombre maximal de requêtes acceptées par fenêtre. */
  limit: number;
  /** Durée de la fenêtre, en millisecondes. */
  window: number;
  /** Nombre maximal d'appels simultanés (en cours, non encore libérés) ; illimité si omis. */
  maxConcurrent?: number;
}

export type RateLimitDecision =
  | { allowed: true; limit: number; remaining: number; resetAt: number; release: () => void }
  | { allowed: false; reason: "RATE_LIMITED"; limit: number; remaining: 0; resetAt: number; retryAfterMs: number }
  | { allowed: false; reason: "CONCURRENCY_LIMITED"; limit: number; retryAfterMs: number };

interface WindowBucket { windowStart: number; count: number; }

const MAX_TRACKED_BUCKETS = 10_000;

function bucketKey(userId: string, key: string): string { return `${userId}::${key}`; }

function evictOldestIfFull(store: Map<string, unknown>): void {
  if (store.size < MAX_TRACKED_BUCKETS) return;
  const oldest = store.keys().next().value;
  if (oldest !== undefined) store.delete(oldest);
}

export interface RateLimiter { rateLimit(params: RateLimitParams): RateLimitDecision; size(): number; clear(): void; }

// Fabrique isolée (même principe que createGeometryCache) : chaque appelant obtient son propre
// état, ce qui permet aux tests de ne jamais partager de compteurs entre eux.
export function createRateLimiter(clock: () => number = Date.now): RateLimiter {
  // Deux registres volontairement séparés : le compteur de fenêtre et le compteur de
  // concurrence n'ont pas le même cycle de vie (un appel en cours peut survivre au
  // basculement d'une fenêtre à l'autre) ; les fusionner ferait perdre le suivi de concurrence
  // au moment précis d'un renouvellement de fenêtre.
  const windows = new Map<string, WindowBucket>();
  const inFlight = new Map<string, number>();

  function rateLimit({ userId, key, limit, window, maxConcurrent }: RateLimitParams): RateLimitDecision {
    if (!Number.isInteger(limit) || limit <= 0) throw new RangeError("limit doit être un entier strictement positif.");
    if (!Number.isFinite(window) || window <= 0) throw new RangeError("window doit être strictement positive.");
    const now = clock();
    const id = bucketKey(userId, key);
    let bucket = windows.get(id);
    if (!bucket || now - bucket.windowStart >= window) {
      bucket = { windowStart: now, count: 0 };
      evictOldestIfFull(windows);
      windows.set(id, bucket);
    }
    const resetAt = bucket.windowStart + window;
    if (bucket.count >= limit) return { allowed: false, reason: "RATE_LIMITED", limit, remaining: 0, resetAt, retryAfterMs: Math.max(0, resetAt - now) };
    const currentInFlight = inFlight.get(id) ?? 0;
    if (maxConcurrent !== undefined && currentInFlight >= maxConcurrent) return { allowed: false, reason: "CONCURRENCY_LIMITED", limit, retryAfterMs: 1000 };
    bucket.count += 1;
    inFlight.set(id, currentInFlight + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const next = (inFlight.get(id) ?? 1) - 1;
      if (next <= 0) inFlight.delete(id); else inFlight.set(id, next);
    };
    return { allowed: true, limit, remaining: limit - bucket.count, resetAt, release };
  }

  return { rateLimit, size: () => windows.size, clear: () => { windows.clear(); inFlight.clear(); } };
}

// Instance réelle destinée aux futures routes IA (non encore branchée : voir 10c).
export const aiRateLimiter: RateLimiter = createRateLimiter();
export const rateLimit = aiRateLimiter.rateLimit;

// Instance DISTINCTE pour /api/contact (étape "PASSE FONCTIONNELLE UX", page 14) : un visiteur
// anonyme n'a pas de userId (voir contact-handler.ts, qui utilise l'IP comme clé) — même mécanisme
// générique que rateLimit ci-dessus, mais un état séparé pour ne jamais mélanger le anti-abus IA
// (par utilisateur authentifié) et le anti-spam du formulaire public (par IP).
export const contactRateLimiter: RateLimiter = createRateLimiter();
export const contactRateLimit = contactRateLimiter.rateLimit;

// Limiteur des actions d'AUTHENTIFICATION à effet externe (ticket « FINITION PRODUIT ») : renvoi du
// lien de vérification. Instance séparée pour la même raison que contactRateLimiter — un renvoi
// d'email n'a rien à voir avec un appel IA et ne doit ni consommer, ni être bloqué par, le
// compteur d'une capacité payante.
export const authRateLimiter: RateLimiter = createRateLimiter();
export const authRateLimit = authRateLimiter.rateLimit;
