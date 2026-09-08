import { useCallback, useRef, useState } from "react";
import type { PlanAnalysisStatus, ProjectPlan } from "@/types";

const ACCEPTED_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 20 * 1024 * 1024;
// SVG/DXF/DWG/IFC (étape "LAST FUNCTIONAL GAP", point 4 ; IFC ajouté au ticket « FINITION
// PRODUIT ») : passent par /api/plans/import-geometry (conversion géométrique déterministe, jamais
// un appel IA) plutôt que /api/plans/analyze. Un fichier .dxf n'a pas de mimeType fiable dans la
// plupart des navigateurs (souvent une chaîne vide) : détection par extension en complément du
// type déclaré, comme le fait déjà cadImportAdapter.supports() côté serveur — lequel accepte tout
// format que le registre CAD sait traiter, IFC compris.
const GEOMETRY_EXTENSIONS = [".svg", ".dxf", ".dwg", ".ifc"];
function isGeometryFile(candidate: File): boolean {
  return candidate.type === "image/svg+xml" || GEOMETRY_EXTENSIONS.some((ext) => candidate.name.toLowerCase().endsWith(ext));
}

// Garde-fou anti-double-soumission, volontairement indépendant de React : un verrou binaire
// simple, testable sans framework de rendu (voir tests/use-plan-analysis.test.ts).
export interface InFlightGuard { tryEnter(): boolean; exit(): void; }
export function createInFlightGuard(): InFlightGuard {
  let active = false;
  return { tryEnter: () => { if (active) return false; active = true; return true; }, exit: () => { active = false; } };
}

// Message générique pour tout échec d'analyse survenant après les tentatives internes (retry
// Phase A, appel provider, reconstruction du plan) : ne mentionne jamais un code technique
// (PLAN_SCHEMA_INVALID, INVALID_RESULT, TypeError, un statut HTTP) — l'utilisateur n'a besoin que
// de savoir que l'automatisation a échoué et de connaître ses deux options. Le détail technique
// reste exclusivement dans les logs serveur (voir ai-guard/ai-call-log.ts et les diagnostics
// PLAN_VALIDATION_DEBUG de plan-analysis-provider.ts), jamais dans la réponse HTTP affichée ici.
const GENERIC_ANALYSIS_FAILURE_MESSAGE = "Nous n'avons pas réussi à reconstruire ce plan automatiquement. Vous pouvez réessayer ou utiliser un autre fichier.";

// Traduit une réponse HTTP de /api/plans/analyze en message utilisateur, sans jamais répéter de
// détail interne (le corps de la réponse est déjà expurgé côté serveur, voir plan-analyze-handler.ts).
export function messageForAnalysisResponse(status: number, code: string | undefined, fallback: string): string {
  if (status === 401) return "Vous devez être connecté pour lancer une analyse IA.";
  if (status === 429) return "Trop de demandes d'analyse pour le moment. Réessayez dans quelques minutes.";
  if (code === "PROVIDER_NOT_CONFIGURED") return "L'analyse IA n'est pas encore configurée sur cet environnement.";
  // INVALID_RESULT (échec de validation après les 2 tentatives Phase A), PROVIDER_FAILED,
  // PROVIDER_TIMEOUT, et tout autre statut serveur inattendu (>=500, ex. une exception non
  // catégorisée) : même message simple, jamais le code ni le statut technique.
  if (code === "INVALID_RESULT" || code === "PROVIDER_FAILED" || code === "PROVIDER_TIMEOUT" || status >= 500) return GENERIC_ANALYSIS_FAILURE_MESSAGE;
  return fallback;
}

// "idle" : aucune sauvegarde demandée (pas de projet, ou projet pas encore créé) ou pas encore
// tentée. "saved"/"failed" ne sont renseignés qu'après une réponse du serveur pour un appel qui
// portait un projectId — voir analyze() ci-dessous.
export type PlanSaveStatus = "idle" | "saved" | "failed";

// Extrait de analyze() pour rester testable sans rendu React (même principe que
// messageForAnalysisResponse) : aucune sauvegarde n'a été demandée pour cet appel si aucun
// projectId n'a été transmis, quel que soit le contenu de la réponse.
export function resolveSaveStatus(projectIdProvided: boolean, saved: boolean | undefined): PlanSaveStatus {
  if (!projectIdProvided) return "idle";
  return saved ? "saved" : "failed";
}

export interface UsePlanAnalysisOptions {
  // Plan déjà sauvegardé pour ce projet (rechargement de /projets/[id]) : seed l'état initial du
  // hook directement en "completed", sans appel réseau — c'est ce qui fait qu'un refresh navigateur
  // conserve la scène.
  initialPlan?: ProjectPlan | null;
}

export interface PlanAnalysisApi {
  status: PlanAnalysisStatus;
  file: File | null;
  plan: ProjectPlan | null;
  error: string;
  saveStatus: PlanSaveStatus;
  selectFile: (candidate: File | undefined) => void;
  analyze: (projectId?: string) => Promise<void>;
  reset: () => void;
}

// Logique partagée par NewProjectForm et PlanAnalysisPanel : un seul endroit pour la validation
// client, l'appel à /api/plans/analyze et la traduction des erreurs métier, pour ne pas dupliquer
// ce comportement entre les deux formulaires.
export function usePlanAnalysis(options: UsePlanAnalysisOptions = {}): PlanAnalysisApi {
  const [status, setStatus] = useState<PlanAnalysisStatus>(options.initialPlan ? "completed" : "none");
  const [file, setFile] = useState<File | null>(null);
  const [plan, setPlan] = useState<ProjectPlan | null>(options.initialPlan ?? null);
  const [error, setError] = useState("");
  const [saveStatus, setSaveStatus] = useState<PlanSaveStatus>("idle");
  const guard = useRef<InFlightGuard>(createInFlightGuard());

  const selectFile = useCallback((candidate: File | undefined) => {
    if (!candidate) return;
    if (!ACCEPTED_TYPES.includes(candidate.type) && !isGeometryFile(candidate)) {
      setError("Choisissez un PDF, PNG, JPG, WEBP, SVG, DXF, DWG ou IFC de moins de 20 MB.");
      setStatus("failed");
      return;
    }
    if (candidate.size === 0 || candidate.size > MAX_BYTES) {
      setError("Choisissez un fichier de moins de 20 MB.");
      setStatus("failed");
      return;
    }
    setError("");
    setFile(candidate);
    setPlan(null);
    setStatus("imported");
  }, []);

  const analyze = useCallback(async (projectId?: string) => {
    if (!file || !guard.current.tryEnter()) return;
    setStatus("analyzing");
    setError("");
    setSaveStatus("idle");
    try {
      const form = new FormData();
      form.append("file", file);
      if (projectId) form.append("projectId", projectId);
      const endpoint = isGeometryFile(file) ? "/api/plans/import-geometry" : "/api/plans/analyze";
      const response = await fetch(endpoint, { method: "POST", body: form });
      const payload = await response.json().catch(() => ({})) as { plan?: ProjectPlan; error?: string; code?: string; saved?: boolean };
      if (!response.ok || !payload.plan) throw new Error(messageForAnalysisResponse(response.status, payload.code, payload.error || "L'import a échoué."));
      setPlan(payload.plan);
      setStatus("completed");
      setSaveStatus(resolveSaveStatus(Boolean(projectId), payload.saved));
    } catch (analysisError) {
      setError(analysisError instanceof Error ? analysisError.message : "L'import a échoué.");
      setStatus("failed");
    } finally {
      guard.current.exit();
    }
  }, [file]);

  const reset = useCallback(() => { setFile(null); setPlan(null); setError(""); setStatus("none"); setSaveStatus("idle"); }, []);

  return { status, file, plan, error, saveStatus, selectFile, analyze, reset };
}
