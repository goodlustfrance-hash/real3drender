// Quotas simples et persistants par utilisateur (étape "FINAL LAUNCH BLOCKERS — Auth utilisateurs +
// quotas") — DISTINCTS des rate-limiters existants (ai-guard/rate-limiter.ts) : ceux-ci restent un
// frein anti-abus HORAIRE, en mémoire, perdu à chaque redémarrage (voir leurs commentaires) ; ce
// module ajoute un budget MENSUEL, persistant sur disque, qui survit aux redémarrages — "empêcher
// une dépense IA incontrôlée" sur la durée, pas seulement les rafales. Même principe de stockage que
// project-store.ts/render-store.ts/video-store.ts/user-store.ts : un fichier JSON par utilisateur,
// écriture atomique tmp+rename, aucune base de données externe.
//
// Limite connue (documentée, comme rate-limiter.ts) : lecture-puis-écriture non verrouillée entre
// DEUX CAPACITÉS DIFFÉRENTES du même utilisateur exécutées en parallèle (ex. plan-analysis et video
// simultanément) peut perdre un incrément dans de rares cas — chaque capacité individuelle reste
// protégée par maxConcurrent=1 (voir les handlers), donc jamais de course sur LA MÊME capacité.
// Acceptable pour un frein anti-abus mensuel simple, pas pour un ledger de facturation exact —
// aucune facturation n'existe à ce stade (voir l'étape).
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { QuotaCapability } from "./quota-types.ts";
import { QUOTA_LIMIT_DEFAULTS } from "./quota-types.ts";
import { getPlatformSettings } from "../ai-guard/provider-config-store.ts";
import { resolveQuotaLimit } from "../admin/platform-settings.ts";

// Ré-exportés depuis quota-types.ts (voir son en-tête : rupture du cycle d'import avec
// platform-settings.ts). Tous les imports existants de ce module restent valides.
export type { QuotaCapability } from "./quota-types.ts";

export interface QuotaConsumeResult { allowed: boolean; used: number; limit: number; remaining: number; period: string; }
export interface QuotaCapabilityUsage { used: number; limit: number; remaining: number; }
export interface QuotaUsageSummary { period: string; capabilities: Record<QuotaCapability, QuotaCapabilityUsage>; }

export interface QuotaStore {
  /** Incrémente et renvoie la décision APRÈS incrément si `allowed`, sans jamais dépasser `limit` —
   *  n'incrémente PAS si le quota est déjà atteint (`allowed: false`, aucune mutation). */
  consume(userId: string, capability: QuotaCapability, limit: number): Promise<QuotaConsumeResult>;
  getUsage(userId: string, limits: Record<QuotaCapability, number>): Promise<QuotaUsageSummary>;
}

interface QuotaRecord { period: string; counts: Partial<Record<QuotaCapability, number>>; }

// Période calendaire mensuelle UTC ("2026-08") : suffisant pour un quota simple, jamais un ledger de
// facturation qui exigerait un fuseau/une date de renouvellement par abonnement.
function currentPeriod(clock: () => number): string {
  const d = new Date(clock());
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function createFileQuotaStore(dataDir: string, clock: () => number = Date.now): QuotaStore {
  async function readRecord(userId: string): Promise<QuotaRecord> {
    const period = currentPeriod(clock);
    try {
      const raw = JSON.parse(await readFile(join(dataDir, `${userId}.json`), "utf8")) as QuotaRecord;
      // Nouvelle période : repart de zéro, jamais un report du mois précédent (même principe de
      // "reset paresseux à la lecture" que le bucket de fenêtre du rate-limiter).
      return raw.period === period ? raw : { period, counts: {} };
    } catch {
      return { period, counts: {} };
    }
  }

  async function writeRecord(userId: string, record: QuotaRecord): Promise<void> {
    await mkdir(dataDir, { recursive: true });
    const path = join(dataDir, `${userId}.json`);
    const tmp = `${path}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify(record));
    await rename(tmp, path);
  }

  return {
    async consume(userId, capability, limit) {
      const record = await readRecord(userId);
      const used = record.counts[capability] ?? 0;
      if (used >= limit) return { allowed: false, used, limit, remaining: 0, period: record.period };
      record.counts[capability] = used + 1;
      await writeRecord(userId, record);
      return { allowed: true, used: used + 1, limit, remaining: limit - used - 1, period: record.period };
    },
    async getUsage(userId, limits) {
      const record = await readRecord(userId);
      const capabilities = {} as Record<QuotaCapability, QuotaCapabilityUsage>;
      for (const capability of Object.keys(limits) as QuotaCapability[]) {
        const used = record.counts[capability] ?? 0;
        const limit = limits[capability];
        capabilities[capability] = { used, limit, remaining: Math.max(0, limit - used) };
      }
      return { period: record.period, capabilities };
    },
  };
}

function resolveQuotaDataDir(): string { return process.env.QUOTA_DATA_DIR || join(process.cwd(), "data", "quotas"); }

// Instance réelle utilisée par les routes. Les tests construisent leur propre store via
// createFileQuotaStore(tmpDir, clock) pour rester isolés du disque de développement ET du temps réel
// (voir tests/quota-store.test.ts, changement de mois simulé via une horloge injectée).
export const quotaStore: QuotaStore = createFileQuotaStore(resolveQuotaDataDir());

// Fonction "à plat" injectée dans chaque handler (même principe que `rateLimit` exporté par
// rate-limiter.ts) : chaque handler fournit sa propre capacité/limite, jamais le QuotaStore complet
// (interface minimale, comme RenderSaver/ProjectPlanSaver ailleurs dans le projet).
export interface ConsumeQuotaParams { userId: string; capability: QuotaCapability; limit: number; }
export const consumeQuota = ({ userId, capability, limit }: ConsumeQuotaParams): Promise<QuotaConsumeResult> => quotaStore.consume(userId, capability, limit);

// Limites mensuelles simples, volontairement prudentes tant qu'aucun palier d'abonnement/facturation
// n'existe (voir l'étape : "aucune facturation/paiement pour l'instant") — un futur système de plans
// remplacera ces constantes par une limite résolue par utilisateur, sans changer QuotaStore.
export const QUOTA_LIMITS: Record<QuotaCapability, number> = QUOTA_LIMIT_DEFAULTS;

/** Limite RÉELLEMENT appliquée à un appel : la surcharge enregistrée depuis /admin/systeme si elle
 *  existe, sinon la valeur par défaut. Lecture synchrone du cache mémoire (voir
 *  provider-config-store.ts) — jamais d'E/S sur le chemin chaud d'un appel IA. */
export function quotaLimit(capability: QuotaCapability): number {
  return resolveQuotaLimit(getPlatformSettings(), capability);
}

/** Les 5 limites effectives, pour les écrans qui les AFFICHENT (Paramètres, Usage IA, Système). */
export function currentQuotaLimits(): Record<QuotaCapability, number> {
  const settings = getPlatformSettings();
  return Object.fromEntries((Object.keys(QUOTA_LIMIT_DEFAULTS) as QuotaCapability[]).map((capability) => [capability, resolveQuotaLimit(settings, capability)])) as Record<QuotaCapability, number>;
}

// Quota de STOCKAGE (Go) — vérifié séparément via account-usage.ts (déjà en lecture seule sur le
// disque réellement écrit par render-store.ts/video-store.ts), pas via QuotaStore : le stockage
// consommé ne peut pas être "consommé puis rendu", il EST déjà le fait accompli sur disque.
export const STORAGE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
