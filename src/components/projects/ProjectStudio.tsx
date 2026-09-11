"use client";
import type { ProjectPlan } from "@/types";
import type { SceneEditsDocument } from "@/lib/3d/types";
import { Real3DScene } from "@/components/3d/Real3DScene";
import type { SceneActionId } from "@/components/3d/SceneActionBar";
import { useSceneEditsAutosave } from "@/components/projects/use-scene-edits-autosave";
import { demoFurnitureCatalog } from "@/lib/3d/furniture-catalog";

// Rendu plein écran d'un projet déjà analysé et sauvegardé (voir /projets/[id]/page.tsx,
// saved.plan truthy). Contrairement à PlanAnalysisResult (utilisé par PlanAnalysisPanel pour le
// parcours d'import/analyse encore en cours), ce composant ne réaffiche ni le résumé d'analyse ni
// la liste "Pièces détectées" : cette information vit désormais dans le résumé du projet affiché
// par l'inspecteur (EntityPropertiesPanel) quand rien n'est sélectionné (voir Real3DScene.tsx,
// planSummary). Réutilise exactement le même hook d'autosave et le même Real3DScene que le
// parcours d'import — jamais un second pipeline d'édition.
export function ProjectStudio({ plan, projectId, projectName, initialEdits, initialAction, initialAssetId }: { plan: ProjectPlan; projectId: string; projectName: string; initialEdits?: SceneEditsDocument | null; initialAction?: SceneActionId | null; initialAssetId?: string }) {
  const { status: editsSaveStatus, notify: notifyEdits, retry } = useSceneEditsAutosave(projectId);
  return <Real3DScene plan={plan} catalog={demoFurnitureCatalog} initialEdits={initialEdits?.edits} onEditsChange={notifyEdits} projectId={projectId} projectName={projectName} saveStatus={editsSaveStatus === "idle" && initialEdits ? "saved" : editsSaveStatus} onRetrySave={retry} backHref="/projets" initialAction={initialAction} initialAssetId={initialAssetId} />;
}
