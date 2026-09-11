// Journalisation minimale des appels IA (étape 10e). Volontairement générique (pas de mention
// de "plan-analysis" ni d'OpenAI ici) pour rester réutilisable par une future capacité IA.
//
// Liste blanche stricte : seuls les champs listés ci-dessous existent sur ce type. Aucun champ ne
// peut porter une clé API, un fichier, du base64, un prompt (complet ou partiel) ou un ProjectPlan
// — la sécurité vient de la FORME du type, pas d'une politique appliquée à l'usage. `resolution`
// et `costUsd` (étape "ImageRenderProvider", activation réelle) restent deux nombres/une chaîne
// courte ("1024x683") sans rapport avec le contenu généré ou transmis.
export interface AiCallLogEntry {
  capability: string;
  requestId?: string;
  /** Identifiant du dossier de preuves archivé pour CE rendu (voir render-handler.ts). Il relie une
   *  ligne de journal à la frame source et aux mesures réellement conservées — sans lui, une erreur
   *  de rendu n'est rattachable à rien. Un identifiant, jamais un contenu. */
  renderJobId?: string;
  architectureValidation?: { mode: "shadow" | "enforced"; potentialVerdict: "ACCEPTED" | "REJECTED" | null; status: "measured" | "unavailable"; archiveErrors: Array<"source" | "output" | "metrics"> };
  provider?: string;
  model?: string;
  durationMs: number;
  success: boolean;
  errorCode?: string;
  resolution?: string;
  referenceImageCount?: number;
  costUsd?: number;
  timings?: Record<string, number>;
  // `keySource` (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 2) : "personal" ou
  // "platform" — QUELLE clé a servi, jamais la clé elle-même ni un fragment de celle-ci. C'est la
  // seule trace serveur permettant de vérifier après coup qu'un rendu demandé avec « Ma clé API »
  // n'est pas parti sur la clé plateforme. Le type reste une liste blanche stricte.
  keySource?: "personal" | "platform";
  // `taskType` (ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA », point 13) : la TÂCHE demandée
  // ("photo-replace", "render-staging"…), pas ce que l'utilisateur a écrit. C'est elle qui a filtré
  // les modèles proposés ; sans elle, impossible de vérifier après coup que le modèle appelé était
  // bien capable de la tâche. Un identifiant court et fermé (voir model-capabilities.ts), jamais un
  // fragment de prompt.
  taskType?: string;
}

export type AiCallSink = (entry: AiCallLogEntry) => void;
export interface AiCallLogEnv { AI_CALL_LOG?: string; [key: string]: string | undefined; }

// Une ligne JSON structurée sur stdout : déjà capturée telle quelle par PM2 (voir `pm2 logs`),
// sans nouvelle base de données, sans Redis, sans dépendance externe.
function stdoutSink(entry: AiCallLogEntry): void { console.log(JSON.stringify({ type: "ai_call", ...entry })); }

function isEnabled(env: AiCallLogEnv): boolean { return env.AI_CALL_LOG === "1" || env.AI_CALL_LOG === "true"; }

// Silencieux par défaut : tant que AI_CALL_LOG n'est pas explicitement activé, aucune sortie
// n'est produite. Un déploiement qui ne configure rien reste donc inchangé et sans bruit.
export function createAiCallLogger(env: AiCallLogEnv = process.env, sink: AiCallSink = stdoutSink): AiCallSink {
  return isEnabled(env) ? sink : () => {};
}
