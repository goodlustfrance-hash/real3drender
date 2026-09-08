// Verrou EXCLUSIF par compte (ticket « CRÉDITS ATOMIQUES / CONCURRENCE UNIQUEMENT »).
//
// Le problème corrigé : le ledger lisait le fichier d'un compte, décidait, puis le réécrivait. Deux
// requêtes simultanées lisaient donc le MÊME solde et pouvaient réserver deux fois les mêmes
// crédits, ou perdre une ligne d'historique en écrasant l'écriture de l'autre. L'écriture était
// atomique (tmp + rename), mais pas la SÉQUENCE lire → décider → écrire.
//
// Deux étages, pour deux dangers différents :
//
//   1. UNE CHAÎNE EN MÉMOIRE par compte. Dans un même process Node, dix requêtes concurrentes sont
//      simplement mises à la queue leu leu : c'est immédiat, sans attente ni sondage disque, et
//      c'est le cas réel de Real3DRender (PM2 en fork_mode, une seule instance — voir
//      rate-limiter.ts pour le même constat).
//   2. UN VERROU FICHIER par compte, pris à l'intérieur de la chaîne. Il protège contre ce que la
//      mémoire ne voit pas : un second process (script de maintenance, déploiement pendant lequel
//      deux instances se chevauchent, futur passage en cluster). `mkdir` est l'opération atomique
//      la plus portable pour cela — elle réussit chez UN seul appelant, échoue en EEXIST chez tous
//      les autres, et ne laisse aucun descripteur ouvert derrière elle.
//
// Reprise après crash : un process tué garde son répertoire de verrou sur disque. Sans garde-fou,
// le compte serait bloqué pour toujours. Un verrou dont la date de modification dépasse `staleMs`
// est donc considéré comme ABANDONNÉ et retiré par le suivant — la section critique réelle dure
// quelques millisecondes (lire un petit JSON, le réécrire), un verrou vieux de trente secondes ne
// peut appartenir qu'à un process mort.
//
// Ce module ne connaît rien aux crédits : il ne fait qu'exclure. C'est ce qui le rend testable seul.
import { mkdir, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";

export class AccountLockTimeoutError extends Error {
  readonly lockPath: string;
  constructor(lockPath: string) {
    super("Compte occupé par une autre opération de crédits.");
    this.name = "AccountLockTimeoutError";
    this.lockPath = lockPath;
  }
}

export interface AccountLockOptions {
  /** Au-delà, un verrou est tenu pour abandonné par un process mort et retiré. */
  staleMs?: number;
  /** Durée maximale d'attente avant d'abandonner — jamais une attente infinie. */
  timeoutMs?: number;
}

export const ACCOUNT_LOCK_DEFAULTS = { staleMs: 30_000, timeoutMs: 10_000 } as const;
const RETRY_MIN_MS = 4;
const RETRY_MAX_MS = 25;

/** Chaînes d'attente EN MÉMOIRE, une par chemin de verrou (donc par compte et par répertoire de
 *  données). Volontairement au niveau du module : deux instances de store créées sur le même
 *  répertoire dans le même process doivent partager la file, sinon elles se marcheraient dessus. */
const chains = new Map<string, Promise<unknown>>();

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

async function acquire(lockPath: string, options: Required<AccountLockOptions>): Promise<void> {
  const deadline = Date.now() + options.timeoutMs;
  // Le répertoire PARENT doit exister avant la première prise de verrou : `mkdir` du verrou échoue
  // en ENOENT sinon. Le cas se produit sur un déploiement neuf, où data/<domaine>/ n'a encore
  // jamais été écrit — la toute première opération échouerait alors sans raison lisible.
  await mkdir(dirname(lockPath), { recursive: true }).catch(() => undefined);
  for (;;) {
    try {
      await mkdir(lockPath);
      return;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const info = await stat(lockPath).catch(() => null);
      if (info && Date.now() - info.mtimeMs > options.staleMs) {
        // Verrou orphelin (process tué au milieu d'une opération) : on le retire et on retente
        // immédiatement. `force` : un autre appelant peut l'avoir retiré entre-temps, ce n'est pas
        // une erreur.
        await rm(lockPath, { recursive: true, force: true }).catch(() => undefined);
        continue;
      }
      if (Date.now() >= deadline) throw new AccountLockTimeoutError(lockPath);
      await sleep(RETRY_MIN_MS + Math.random() * (RETRY_MAX_MS - RETRY_MIN_MS));
    }
  }
}

async function exclusive<T>(lockPath: string, fn: () => Promise<T>, options: Required<AccountLockOptions>): Promise<T> {
  await acquire(lockPath, options);
  try {
    return await fn();
  } finally {
    // Le verrou est TOUJOURS relâché, y compris si `fn` lève : une exception applicative ne doit
    // jamais laisser un compte bloqué jusqu'à l'expiration.
    await rm(lockPath, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** Exécute `fn` en exclusion mutuelle sur `lockPath`. Lève AccountLockTimeoutError si le verrou
 *  reste pris au-delà du délai — jamais une exécution « quand même », qui serait exactement la race
 *  que ce module supprime. */
export function withAccountLock<T>(lockPath: string, fn: () => Promise<T>, options: AccountLockOptions = {}): Promise<T> {
  const resolved = { staleMs: options.staleMs ?? ACCOUNT_LOCK_DEFAULTS.staleMs, timeoutMs: options.timeoutMs ?? ACCOUNT_LOCK_DEFAULTS.timeoutMs };
  const previous = chains.get(lockPath) ?? Promise.resolve();
  // `previous` ne rejette jamais (voir `settled` ci-dessous) : l'échec d'une opération ne doit pas
  // faire échouer la suivante, seulement la laisser passer à son tour.
  const run = previous.then(() => exclusive(lockPath, fn, resolved));
  const settled = run.then(() => undefined, () => undefined);
  chains.set(lockPath, settled);
  // La file se vide d'elle-même quand plus personne n'attend : sans cela, la table grandirait d'une
  // entrée par compte vu depuis le démarrage.
  void settled.then(() => { if (chains.get(lockPath) === settled) chains.delete(lockPath); });
  return run;
}

/** Nombre de comptes ayant une file d'attente en cours — utilisé par les tests pour vérifier que
 *  la table ne fuit pas. */
export function pendingAccountLocks(): number {
  return chains.size;
}
