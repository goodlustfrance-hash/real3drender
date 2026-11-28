// LA VÉRIFICATION DU DOSSIER EN TÂCHE DE FOND (ticket « LE CHARGEMENT NE MONTRE RIEN, ET ÉCHOUE »).
//
// MESURÉ EN PRODUCTION, sur le dossier Villa Mimoun (16 pages) : le clic sur « Analyser et créer mon
// projet 3D » lançait UNE requête qui relit réellement chaque plan du dossier — exactement les
// lectures de la reconstruction, environ 130 secondes sur ce dossier. Le serveur en amont coupe à
// 150 s : avec la lecture locale d'une page par son image, la requête était coupée, l'écran
// affichait « Vérification du dossier impossible », et pendant plus de deux minutes l'utilisateur
// n'avait eu qu'un bouton grisé.
//
// La vérification devient donc une TÂCHE : le clic la démarre et rend la main tout de suite, le
// navigateur la suit par de courtes requêtes, et l'écran dit quel document est en cours de lecture.
// Rien n'est persisté : c'est une lecture seule de quelques minutes. Un redémarrage du serveur la
// fait disparaître — le navigateur le voit (404) et le dit, au lieu d'attendre indéfiniment.
import { randomUUID } from "node:crypto";
import type { RebuildPreflightProgress } from "./rebuild-preflight.ts";

export interface PreflightCheck<Result> {
  id: string;
  userId: string;
  projectId: string;
  status: "processing" | "completed" | "failed";
  /** Documents déjà lus, documents à lire, et celui qui est en cours. */
  done: number;
  total: number;
  label: string | null;
  createdAt: string;
  updatedAt: string;
  result?: Result;
  error?: string;
}

export interface PreflightChecks<Result> {
  /** Démarre la vérification de ce projet — ou rend celle qui tourne déjà pour lui : un double clic
   *  ne lit jamais deux fois le dossier. */
  start(input: { userId: string; projectId: string; run: (onProgress: (progress: RebuildPreflightProgress) => void) => Promise<Result> }): { check: PreflightCheck<Result>; started: boolean };
  get(input: { userId: string; projectId: string; id: string }): PreflightCheck<Result> | null;
}

/** Durée pendant laquelle une vérification terminée reste lisible (le temps que le navigateur la relève). */
export const PREFLIGHT_CHECK_TTL_MS = 15 * 60 * 1000;

export function createPreflightChecks<Result>(options: { now?: () => number; ttlMs?: number; failureMessage?: string; onFailure?: (error: unknown) => void } = {}): PreflightChecks<Result> {
  const now = options.now ?? (() => Date.now());
  const ttl = options.ttlMs ?? PREFLIGHT_CHECK_TTL_MS;
  const checks = new Map<string, PreflightCheck<Result>>();
  const stamp = () => new Date(now()).toISOString();
  const sweep = () => { for (const [id, check] of checks) if (check.status !== "processing" && now() - Date.parse(check.updatedAt) > ttl) checks.delete(id); };
  return {
    start({ userId, projectId, run }) {
      sweep();
      const running = [...checks.values()].find((check) => check.userId === userId && check.projectId === projectId && check.status === "processing");
      if (running) return { check: running, started: false };
      const check: PreflightCheck<Result> = { id: randomUUID(), userId, projectId, status: "processing", done: 0, total: 0, label: null, createdAt: stamp(), updatedAt: stamp() };
      checks.set(check.id, check);
      // Le traitement vit dans le processus serveur : la requête qui l'a démarré est déjà repartie.
      void Promise.resolve()
        .then(() => run((progress) => { check.done = progress.done; check.total = progress.total; check.label = progress.label; check.updatedAt = stamp(); }))
        .then((result) => { check.result = result; check.status = "completed"; check.done = check.total; check.label = null; check.updatedAt = stamp(); })
        // L'utilisateur lit une phrase ; la cause réelle part au journal du serveur (`onFailure`),
        // sans quoi une vérification qui échoue en tâche de fond ne laisserait aucune trace.
        .catch((error: unknown) => { check.status = "failed"; check.error = options.failureMessage ?? "Vérification du dossier impossible."; check.updatedAt = stamp(); options.onFailure?.(error); });
      return { check, started: true };
    },
    get({ userId, projectId, id }) {
      const check = checks.get(id);
      return check && check.userId === userId && check.projectId === projectId ? check : null;
    },
  };
}
