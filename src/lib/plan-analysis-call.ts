// OBSERVABILITÉ DES APPELS D'ANALYSE DE PLAN (ticket « IMPORT IMAGE RASTER FIABLE », point 1).
//
// Un import raster a échoué en production après 123 s sans qu'aucune trace ne dise pourquoi : la
// reconstruction avalait l'erreur, et rien ne journalisait la requête au fournisseur. Chaque requête
// produit désormais UNE ligne structurée — réussie ou non — et un échec remonte avec sa cause.
//
// LISTE BLANCHE : une ligne ne porte que des identifiants, des mesures et des codes. Jamais la clé
// API, l'image, le prompt, la réponse du modèle ni le message d'erreur du fournisseur (qui peut
// citer la requête).

export type PlanAnalysisPhase = "geometry" | "semantic" | "single";
/** `initial` : première lecture ; `repair` : reprise contrôlée après un résultat rejeté ;
 *  `format-fallback` : même demande en JSON libre, après un refus du schéma structuré (400/422). */
export type PlanAnalysisStrategy = "initial" | "repair" | "format-fallback";
export type PlanAnalysisCallOutcome = "ok" | "timeout" | "network_error" | "http_error" | "empty_result" | "invalid_json";

/** Ce qui a réellement été envoyé comme image — mesures seulement. */
export interface AnalysisImageInfo {
  width?: number;
  height?: number;
  bytes: number;
  originalWidth?: number;
  originalHeight?: number;
  normalized: boolean;
}

export interface PlanAnalysisCallContext {
  phase: PlanAnalysisPhase;
  attempt?: number;
  strategy: PlanAnalysisStrategy;
  provider: string;
  model: string;
  timeoutMs: number;
  image: AnalysisImageInfo;
}

export interface PlanAnalysisCallRecord extends PlanAnalysisCallContext {
  type: "plan_analysis_call";
  durationMs: number;
  outcome: PlanAnalysisCallOutcome;
  httpStatus?: number;
  providerCode?: string;
  finishReason?: string;
  promptTokens?: number;
  completionTokens?: number;
  costUsd?: number;
}

/** Détail d'un échec, transportable jusqu'au job de reconstruction. */
export interface PlanAnalysisFailureDetails {
  phase?: PlanAnalysisPhase;
  attempt?: number;
  strategy?: PlanAnalysisStrategy;
  provider?: string;
  model?: string;
  durationMs?: number;
  timeoutMs?: number;
  httpStatus?: number;
  providerCode?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageBytes?: number;
}

export class PlanAnalysisCallError extends Error {
  readonly outcome: Exclude<PlanAnalysisCallOutcome, "ok">;
  readonly details: PlanAnalysisFailureDetails;
  constructor(outcome: Exclude<PlanAnalysisCallOutcome, "ok">, message: string, details: PlanAnalysisFailureDetails) {
    super(message);
    this.name = "PlanAnalysisCallError";
    this.outcome = outcome;
    this.details = details;
  }
}

export type PlanAnalysisCallSink = (record: PlanAnalysisCallRecord) => void;
let sink: PlanAnalysisCallSink = (record) => console.log(JSON.stringify(record));

/** Remplace la destination des lignes (tests) ; renvoie la précédente pour la restaurer. */
export function setPlanAnalysisCallSink(next: PlanAnalysisCallSink): PlanAnalysisCallSink {
  const previous = sink;
  sink = next;
  return previous;
}

export interface CallUsage { finishReason?: string; promptTokens?: number; completionTokens?: number; costUsd?: number }

const isTimeout = (error: unknown) => error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
const finite = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** Code d'erreur du fournisseur, s'il est court et sans contenu (OpenRouter : `error.code`, un
 *  nombre ; OpenAI : `error.code` ou `error.type`, un identifiant). Jamais `error.message`. */
export function providerErrorCode(body: unknown): string | undefined {
  const error = body && typeof body === "object" ? (body as { error?: unknown }).error : undefined;
  if (!error || typeof error !== "object") return undefined;
  for (const candidate of [(error as { code?: unknown }).code, (error as { type?: unknown }).type]) {
    const text = typeof candidate === "number" ? String(candidate) : typeof candidate === "string" ? candidate : "";
    if (/^[A-Za-z0-9_.-]{1,40}$/.test(text)) return text;
  }
  return undefined;
}

const detailsOf = (context: PlanAnalysisCallContext, durationMs: number, extra: { httpStatus?: number; providerCode?: string } = {}): PlanAnalysisFailureDetails => ({
  phase: context.phase,
  ...(context.attempt !== undefined ? { attempt: context.attempt } : {}),
  strategy: context.strategy,
  provider: context.provider,
  model: context.model,
  durationMs,
  timeoutMs: context.timeoutMs,
  ...extra,
  ...(context.image.width !== undefined ? { imageWidth: context.image.width } : {}),
  ...(context.image.height !== undefined ? { imageHeight: context.image.height } : {}),
  imageBytes: context.image.bytes,
});

/** UNE requête au fournisseur, mesurée et journalisée. `read` interprète la réponse réussie ; il
 *  lève `ANALYSIS_PROVIDER_EMPTY_RESULT` ou `ANALYSIS_PROVIDER_INVALID_JSON` pour une réponse
 *  inexploitable. Tout échec ressort en PlanAnalysisCallError, avec les messages historiques. */
export async function performPlanAnalysisCall<T>(
  context: PlanAnalysisCallContext,
  send: () => Promise<Response>,
  read: (response: Response) => Promise<{ value: T; usage?: CallUsage }>,
): Promise<T> {
  const startedAt = Date.now();
  const emit = (outcome: PlanAnalysisCallOutcome, extra: Partial<PlanAnalysisCallRecord> = {}) => {
    const record: PlanAnalysisCallRecord = { type: "plan_analysis_call", ...context, durationMs: Date.now() - startedAt, outcome, ...extra };
    try { sink(record); } catch { /* la journalisation ne fait jamais échouer l'analyse */ }
    return record.durationMs;
  };
  let response: Response;
  try { response = await send(); }
  catch (error) {
    const outcome = isTimeout(error) ? "timeout" : "network_error";
    const durationMs = emit(outcome);
    throw new PlanAnalysisCallError(outcome, outcome === "timeout" ? "ANALYSIS_PROVIDER_TIMEOUT" : "ANALYSIS_PROVIDER_NETWORK_ERROR", detailsOf(context, durationMs));
  }
  if (!response.ok) {
    const providerCode = providerErrorCode(await response.json().catch(() => null));
    const durationMs = emit("http_error", { httpStatus: response.status, ...(providerCode ? { providerCode } : {}) });
    throw new PlanAnalysisCallError("http_error", `ANALYSIS_PROVIDER_FAILED_${response.status}`, detailsOf(context, durationMs, { httpStatus: response.status, ...(providerCode ? { providerCode } : {}) }));
  }
  try {
    const { value, usage } = await read(response);
    emit("ok", {
      httpStatus: response.status,
      ...(usage?.finishReason ? { finishReason: usage.finishReason } : {}),
      ...(finite(usage?.promptTokens) !== undefined ? { promptTokens: usage!.promptTokens } : {}),
      ...(finite(usage?.completionTokens) !== undefined ? { completionTokens: usage!.completionTokens } : {}),
      ...(finite(usage?.costUsd) !== undefined ? { costUsd: usage!.costUsd } : {}),
    });
    return value;
  } catch (error) {
    // Le corps d'une réponse longue peut lui aussi dépasser le délai : c'est un timeout, pas un JSON invalide.
    const outcome = isTimeout(error) ? "timeout" : error instanceof Error && error.message === "ANALYSIS_PROVIDER_EMPTY_RESULT" ? "empty_result" : "invalid_json";
    const durationMs = emit(outcome, { httpStatus: response.status });
    const streamCode = error instanceof Error && /^ANALYSIS_PROVIDER_(STREAM_(ERROR|INVALID|INCOMPLETE)|TRUNCATED|REFUSED)$/.test(error.message) ? error.message : undefined;
    const message = outcome === "timeout" ? "ANALYSIS_PROVIDER_TIMEOUT" : outcome === "empty_result" ? "ANALYSIS_PROVIDER_EMPTY_RESULT" : streamCode ?? "ANALYSIS_PROVIDER_INVALID_JSON";
    throw new PlanAnalysisCallError(outcome, message, detailsOf(context, durationMs, { httpStatus: response.status }));
  }
}
