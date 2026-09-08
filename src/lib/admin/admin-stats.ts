// Statistiques ADMIN en LECTURE SEULE (étape "PASSE PRODUCT CREDIBILITY / PRO", point 3) — même
// principe que account-usage.ts : ne fait que LIRE ce que les stores réels ont déjà écrit, jamais
// une seconde autorité ni un chiffre inventé. `costUsd` (AiCallLogEntry, ai-call-log.ts) n'est
// JAMAIS persisté nulle part (uniquement journalisé sur stdout si AI_CALL_LOG=1, éphémère) : cette
// page ne peut donc afficher que des COMPTEURS D'USAGE réels (quota-store.ts, qui EST persistant),
// jamais un coût — "ne jamais inventer un coût manquant" s'applique ici en ne l'affichant simplement
// pas, plutôt qu'en le simulant.
import { readdir, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { QUOTA_LIMITS, type QuotaCapability } from "../quota/quota-store.ts";
import { getPlatformSettings, resolvePlatformProviderKey, type ProviderCapability } from "../ai-guard/provider-config-store.ts";
import { isCapabilityEnabled } from "./platform-settings.ts";
import { adminListAllProjects } from "../projects/project-store.ts";
import { getAccountUsage } from "../account-usage.ts";
import { listUsersForAdmin } from "../auth/users.ts";

function currentPeriod(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export interface AdminUsageSummary { period: string; totals: Record<QuotaCapability, number>; }

export async function getAdminUsageSummary(): Promise<AdminUsageSummary> {
  const dataDir = process.env.QUOTA_DATA_DIR || join(process.cwd(), "data", "quotas");
  const period = currentPeriod();
  const totals = Object.fromEntries((Object.keys(QUOTA_LIMITS) as QuotaCapability[]).map((capability) => [capability, 0])) as Record<QuotaCapability, number>;
  let entries: string[];
  try { entries = await readdir(dataDir); } catch { return { period, totals }; }
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    try {
      const record = JSON.parse(await readFile(join(dataDir, entry), "utf8")) as { period: string; counts: Partial<Record<QuotaCapability, number>> };
      if (record.period !== period) continue;
      for (const capability of Object.keys(totals) as QuotaCapability[]) totals[capability] += record.counts[capability] ?? 0;
    } catch { /* fichier corrompu : ignoré, jamais une exception qui casserait le total */ }
  }
  return { period, totals };
}

export interface AdminOverview { userCount: number; projectCount: number; storageBytes: number; }

export async function getAdminOverview(): Promise<AdminOverview> {
  const [users, projects] = await Promise.all([listUsersForAdmin(), adminListAllProjects()]);
  let storageBytes = 0;
  for (const project of projects) {
    const usage = await getAccountUsage(project.userId, [project.id]);
    storageBytes += usage.bytesUsed;
  }
  return { userCount: users.length, projectCount: projects.length, storageBytes };
}

export interface SystemStatus { resendConfigured: boolean; planAnalysisConfigured: boolean; imagineConfigured: boolean; renderConfigured: boolean; photoStudioConfigured: boolean; videoConfigured: boolean; appVersion: string | null; }

function readAppVersion(): string | null {
  try { return (JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8")) as { version?: string }).version ?? null; } catch { return null; }
}

// Uniquement des BOOLÉENS — jamais la valeur d'une variable ni d'une clé : aucun secret ne transite
// par cette fonction ni par les pages qui l'affichent.
//
// Ticket « SUPER ADMIN CONFIGURATION ÉDITABLE » : une capacité est « configurée » dès qu'une clé
// PLATEFORME a été enregistrée depuis l'interface, pas seulement quand une variable
// d'environnement existe. Sans cela, un super_admin qui venait d'enregistrer une clé depuis
// /admin/providers voyait encore « Non configuré » sur le tableau de bord et sur /admin/systeme,
// alors que les appels réels partaient bel et bien — l'écran de statut contredisait le
// comportement du serveur. Une capacité DÉSACTIVÉE depuis /admin/systeme est signalée comme non
// configurée, ce qui est exactement ce que verra l'utilisateur final : elle n'appellera rien.
function capabilityLive(capability: ProviderCapability, envConfigured: boolean): boolean {
  if (!isCapabilityEnabled(getPlatformSettings(), capability)) return false;
  return Boolean(resolvePlatformProviderKey(capability)) || envConfigured;
}

export function getSystemStatus(env: Record<string, string | undefined> = process.env): SystemStatus {
  return {
    resendConfigured: capabilityLive("email", Boolean(env.EMAIL_PROVIDER === "resend" && env.RESEND_API_KEY)),
    planAnalysisConfigured: capabilityLive("plan-analysis", Boolean(env.OPENAI_API_KEY || env.OPENROUTER_API_KEY)),
    imagineConfigured: capabilityLive("design-suggestion", Boolean(env.DESIGN_SUGGESTION_PROVIDER)),
    renderConfigured: capabilityLive("image-render", Boolean(env.IMAGE_RENDER_PROVIDER)),
    photoStudioConfigured: capabilityLive("photo-redesign", Boolean(env.PHOTO_REDESIGN_PROVIDER)),
    videoConfigured: capabilityLive("video-generation", Boolean(env.VIDEO_GENERATION_PROVIDER)),
    appVersion: readAppVersion(),
  };
}
