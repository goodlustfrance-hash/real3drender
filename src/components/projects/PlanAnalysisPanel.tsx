"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { DragEvent } from "react";
import type { ProjectPlan } from "@/types";
import type { SceneEditsDocument } from "@/lib/3d/types";
import { PlanAnalysisResult } from "@/components/projects/PlanAnalysisResult";
import { AnalysisProgressSteps } from "@/components/projects/AnalysisProgressSteps";
import { usePlanAnalysis } from "@/components/projects/use-plan-analysis";

// projectId/initialPlan/initialEdits sont fournis par /projets/[id]/page.tsx pour un projet
// réellement sauvegardé (voir src/lib/projects/project-store.ts) : initialPlan+initialEdits
// restituent immédiatement la scène ET ses modifications au chargement (un refresh navigateur ne
// perd donc plus ni le résultat ni les éditions), et projectId permet à une nouvelle analyse
// lancée depuis cette page de mettre à jour le même projet plutôt que d'en créer un autre. Les 4
// projets de démonstration statiques n'ont pas d'équivalent réel dans le store : ils passent ce
// composant sans ces props, et aucune sauvegarde n'est alors tentée.
export function PlanAnalysisPanel({ projectId, initialPlan, initialEdits }: { projectId?: string; initialPlan?: ProjectPlan | null; initialEdits?: SceneEditsDocument | null }) {
  const ui = useTranslations();

  const { status, file, plan, error, saveStatus, selectFile, analyze } = usePlanAnalysis({ initialPlan });
  const dropFile = (event: DragEvent<HTMLLabelElement>) => { event.preventDefault(); selectFile(event.dataTransfer.files[0]); };
  const statusLabel = { none: "Aucun plan", imported: "Plan importé", analyzing: "Analyse en cours", completed: "Analyse terminée", failed: "Analyse échouée" }[status];
  return <section className="analysis-panel"><div className="analysis-panel-header"><div><p className="eyebrow">{ui("Étape 02 / Vision structurée")}</p><h2>{ui("Analyse du plan")}</h2><p className="page-description">{ui("Le fichier sera transmis uniquement au service d'analyse configuré. Aucune génération 3D ou image n'est simulée.")}</p></div><span className={`analysis-status status-${status}`}>{ui(statusLabel)}</span></div><div className="analysis-progress"><span className={`analysis-progress-fill progress-${status}`} /></div>{!file && <label className="analysis-dropzone" htmlFor="analysis-file" onDragOver={(event) => event.preventDefault()} onDrop={dropFile}><span className="upload-icon">↑</span><h3>{ui("Déposez votre plan ici")}</h3><p>{ui("PDF · PNG · JPG · WEBP · SVG · DXF · DWG · IFC — 20 MB maximum")}</p><input id="analysis-file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.svg,.dxf,.dwg,.ifc" hidden onChange={(event) => selectFile(event.target.files?.[0])} /></label>}{file && !plan && <div className="analysis-file"><div><strong>{file.name}</strong><p>{ui((file.size / 1024 / 1024).toFixed(2))} {ui(" MB · ")}{ui(statusLabel)}</p></div>{status !== "analyzing" && <button className="button button-primary" onClick={() => analyze(projectId)}>{ui("Lancer l'analyse ↗")}</button>}</div>}{status === "analyzing" && <AnalysisProgressSteps active persist={Boolean(projectId)} />}{error && <div className="analysis-error" role="alert">{ui(error)}</div>}{saveStatus === "saved" && <span className="analysis-status status-completed" style={{ display: "inline-block", marginTop: 12 }}>{ui("Enregistré")}</span>}{saveStatus === "failed" && <div className="analysis-error" role="alert">{ui("La sauvegarde de votre projet a échoué. Vos résultats restent affichés mais ne seront pas conservés si vous quittez la page.")}</div>}{plan && <PlanAnalysisResult plan={plan} projectId={projectId} initialEdits={initialEdits} />}</section>;
}