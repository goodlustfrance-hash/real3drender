"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useMemo } from "react";
import { countCutOpenings } from "@/lib/3d/opening-cut-count";
import type { ProjectPlan } from "@/types";
import type { SceneEditsDocument } from "@/lib/3d/types";
import { Real3DScene } from "@/components/3d/Real3DScene";
import { useSceneEditsAutosave } from "@/components/projects/use-scene-edits-autosave";
import { demoFurnitureCatalog } from "@/lib/3d/furniture-catalog";
import { ReconstructionAlert } from "@/components/projects/ReconstructionAlert";
import { certaintyGap, certaintyLabel, planCertainty } from "@/lib/3d/plan-certainty";

// Bloc de résultat partagé par PlanAnalysisPanel et NewProjectForm : le ProjectPlan réellement
// retourné par /api/plans/analyze est construit directement en scène 3D via Real3DScene/
// buildSceneModel (le même moteur que le reste de l'application, jamais une seconde représentation
// du plan) — aucune donnée mock ou de démonstration n'intervient ici. Le ProjectPlan est sauvegardé
// côté serveur pour un projet réel (voir src/lib/projects/project-store.ts) : un rechargement de
// /projets/[id] restitue la même scène. Les éditions manuelles faites dans Real3DScene (SceneEdits)
// sont désormais sauvegardées elles aussi, séparément, après chaque commit métier validé (voir
// use-scene-edits-autosave.ts) — jamais en modifiant le ProjectPlan lui-même.
export function PlanAnalysisResult({ plan, projectId, initialEdits }: { plan: ProjectPlan; projectId?: string; initialEdits?: SceneEditsDocument | null }) {
  const ui = useTranslations();

  const { status: editsSaveStatus, notify: notifyEdits, retry } = useSceneEditsAutosave(projectId);
  // Même règle que dans le Studio : le pourcentage porte son périmètre plutôt que d'affirmer une
  // certitude sur ce qui n'a pas été reconstruit (voir plan-certainty.ts).
  const certainty = planCertainty(plan);
  const cutOpenings = useMemo(() => countCutOpenings(plan), [plan]);
  return <div className="analysis-result">
    {/* Le bandeau vient AVANT les chiffres : lire « 0 ouverture · 85 % » puis découvrir plus bas que
        la lecture est fausse serait exactement la fausse assurance que le point 8 interdit. */}
    <ReconstructionAlert reliability={plan.reliability} projectId={projectId} />
    <div className="analysis-summary"><div><strong>{plan.rooms.length}</strong><span>{ui("pièces détectées")}</span></div><div><strong>{plan.walls.length}</strong><span>{ui("murs détectés")}</span></div><div><strong>{cutOpenings}</strong><span>{ui("ouvertures 3D du plan")}</span></div><div><strong>{ui(certainty.percent === null ? "—" : `${certainty.percent}%`)}</strong><span>{ui(certaintyLabel(certainty))}</span></div></div>
    {certaintyGap(certainty) && <p className="analysis-summary-gap">{ui(certaintyGap(certainty))}</p>}
    <div className="detected-rooms">
      <div className="subhead">
        <h3>{ui("Aperçu 3D")}</h3>
        <span>{ui("Construit à partir du plan analysé")}</span>
      </div>
      {projectId && editsSaveStatus === "saving" && <p className="page-description" style={{ margin: "0 0 12px" }}>{ui("Enregistrement…")}</p>}
      {projectId && editsSaveStatus === "saved" && <p className="page-description" style={{ margin: "0 0 12px" }}>{ui("Enregistré")}</p>}
      {projectId && editsSaveStatus === "failed" && <div className="analysis-error" role="alert">{ui("Impossible d'enregistrer les modifications. ")}<button type="button" onClick={retry}>{ui("Réessayer")}</button></div>}
      <Real3DScene plan={plan} catalog={demoFurnitureCatalog} initialEdits={initialEdits?.edits} onEditsChange={projectId ? notifyEdits : undefined} projectId={projectId} />
    </div>
    <div className="detected-rooms"><div className="subhead"><h3>{ui("Pièces détectées")}</h3><span>{ui(plan.source?.page === 1 && plan.source.mimeType === "application/pdf" ? "Première page du PDF" : "Données structurées")}</span></div>{plan.rooms.map((room) => <div className="detected-room" key={room.id}><span className="room-index">{room.id}</span><div><strong>{room.name}</strong><small>{ui(room.type)} · {ui(room.estimatedArea ? ui("{0} m² estimés", room.estimatedArea) : "Surface non déterminée")}</small></div><span className="room-confidence">{Math.round(room.confidence * 100)}%</span></div>)}</div>
  </div>;
}
