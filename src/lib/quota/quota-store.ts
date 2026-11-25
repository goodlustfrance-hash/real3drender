// Monthly account quotas, serialized across capabilities and server processes.
import { clientAiPolicyStore, validClientId } from '../ai-guard/client-ai-policy.ts';
import { withAccountLock } from '../credits/account-lock.ts';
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
    if (!validClientId(userId)) throw new Error("Invalid account");
    const period = currentPeriod(clock);
    try {
      const raw = JSON.parse(await readFile(join(dataDir, `${userId}.json`), "utf8")) as QuotaRecord;
      if (!raw || typeof raw.period !== "string" || !raw.counts || typeof raw.counts !== "object" || Object.values(raw.counts).some(count => !Number.isInteger(count) || (count as number) < 0)) throw new Error("Invalid quota record");
      // Nouvelle période : repart de zéro, jamais un report du mois précédent (même principe de
      // "reset paresseux à la lecture" que le bucket de fenêtre du rate-limiter).
      return raw.period === period ? raw : { period, counts: {} };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { period, counts: {} };
      throw error;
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
      if (!validClientId(userId) || !Number.isInteger(limit) || limit < 0) throw new Error("Invalid quota request");
      return withAccountLock(join(dataDir, `${userId}.lock`), async () => {
      const record = await readRecord(userId);
      const used = record.counts[capability] ?? 0;
      if (used >= limit) return { allowed: false, used, limit, remaining: 0, period: record.period };
      record.counts[capability] = used + 1;
      await writeRecord(userId, record);
      return { allowed: true, used: used + 1, limit, remaining: limit - used - 1, period: record.period };
      });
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

export const QUOTA_LIMITS: Record<QuotaCapability, number> = QUOTA_LIMIT_DEFAULTS;

/** Account overrides inherit platform defaults when a field is omitted. */
export function quotaLimit(capability: QuotaCapability, userId?: string): number {
  const override = userId ? clientAiPolicyStore.get(userId).limits[capability] : undefined;
  return override ?? resolveQuotaLimit(getPlatformSettings(), capability);
}
export function currentQuotaLimits(userId?: string): Record<QuotaCapability, number> {
  return Object.fromEntries((Object.keys(QUOTA_LIMIT_DEFAULTS) as QuotaCapability[]).map(capability => [capability, quotaLimit(capability, userId)])) as Record<QuotaCapability, number>;
}

// Quota de STOCKAGE (Go) — vérifié séparément via account-usage.ts (déjà en lecture seule sur le
// disque réellement écrit par render-store.ts/video-store.ts), pas via QuotaStore : le stockage
// consommé ne peut pas être "consommé puis rendu", il EST déjà le fait accompli sur disque.
export const STORAGE_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
