"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { CameraPresetTemplate } from "@/lib/3d/camera-catalog";
import type { CameraPreset } from "@/lib/3d/types";

// Panneau "Caméra" (étape "Lighting / Environment / Camera", points 2 et 7) : les 3 vues
// prédéfinies restent de simples boutons nommés ("Vue salon"/"Vue large"/"Vue rapprochée"), jamais
// de champ de coordonnées — "Enregistrer cette vue" capture la position réelle de la caméra à
// l'instant du clic (voir SceneControls.captureView) et l'ajoute à la liste, sans jamais demander
// de formulaire technique ni de nom à l'utilisateur (nommage automatique, voir Real3DScene.tsx).
export function CameraPanel({ templates, savedViews, activeId, onSelectTemplate, onSelectSaved, onDefault, onSave, onClose }: { templates: CameraPresetTemplate[]; savedViews: CameraPreset[]; activeId: string | null; onSelectTemplate: (id: string) => void; onSelectSaved: (id: string) => void; onDefault: () => void; onSave: () => void; onClose: () => void }) {
  const ui = useTranslations();

  return <aside className="entity-panel" aria-label={ui("Choisir ou enregistrer une vue caméra")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Vues de caméra")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    <div className="edit-actions" style={{ marginTop: 16, flexDirection: "column", alignItems: "stretch" }}>
      <button type="button" className={activeId === null ? "is-selected" : undefined} aria-pressed={activeId === null} onClick={onDefault}>{ui("Vue par défaut")}</button>
      {templates.map((template) => <button key={template.id} type="button" className={template.id === activeId ? "is-selected" : undefined} aria-pressed={template.id === activeId} onClick={() => onSelectTemplate(template.id)}>{template.name}</button>)}
    </div>
    {savedViews.length > 0 && <>
      <p className="eyebrow" style={{ marginTop: 18 }}>{ui("Vues enregistrées")}</p>
      <div className="edit-actions" style={{ marginTop: 8, flexDirection: "column", alignItems: "stretch" }}>
        {savedViews.map((view) => <button key={view.id} type="button" className={view.id === activeId ? "is-selected" : undefined} aria-pressed={view.id === activeId} onClick={() => onSelectSaved(view.id)}>{view.name}</button>)}
      </div>
    </>}
    <div className="edit-actions" style={{ marginTop: 18 }}>
      <button type="button" onClick={onSave}>{ui("Enregistrer cette vue")}</button>
    </div>
    <p className="entity-panel-note">{ui("Une vue enregistrée capture la position actuelle de la caméra ; elle reste disponible après actualisation de la page.")}</p>
  </aside>;
}
