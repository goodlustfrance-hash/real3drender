"use client";
import { Icon, type IconName } from "@/components/ui/Icon";

// Barre d'outils principale (étape "UX d'édition 3D intuitive", puis "fondation Materials + Asset
// Catalog", puis "Lighting / Environment / Camera", puis "ImageRenderProvider + premier rendu
// photoréaliste", puis "Phase 3 — workspace plein écran"). "Ajouter", "Matériaux", "Caméra",
// "Lumière", "Imagine" et "Rendu réaliste" sont tous réels (voir AddFurniturePanel/
// MaterialPickerPanel/CameraPanel/LightingPanel/ImaginePanel/RenderPanel dans Real3DScene.tsx).
// "Sélection" n'ouvre aucun panneau : cliquer dessus revient simplement à l'état par défaut (aucune
// action active), pour qu'un outil de la barre reste toujours visuellement actif même quand
// l'utilisateur se contente de sélectionner une entité dans la scène (voir Real3DScene.tsx,
// onAction). "Imagine" (V1) reste fonctionnelle dans l'interface même sans fournisseur IA
// configuré : la génération échoue alors proprement (DESIGN_PROVIDER_NOT_CONFIGURED, voir
// design-suggestion-service.ts), jamais une proposition simulée — même principe que "Rendu
// réaliste", qui reste fonctionnel même sans provider configuré (RENDER_PROVIDER_NOT_CONFIGURED,
// voir render-handler.ts), jamais une image simulée.
// "Structure" et "Extérieur" (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", points 1 et 2) sont eux aussi
// réels : ajout/suppression de murs et d'ouvertures, toiture paramétrique, terrain/piscine/végétation
// — voir StructurePanel/ExteriorPanel, tous deux branchés sur le même moteur d'édition (SceneEdits)
// que le reste, donc annulables, sauvegardés et transmis au rendu.
export type SceneActionId = "select" | "structure" | "add" | "exterior" | "materials" | "camera" | "light" | "render" | "imagine" | "tour" | "sources";

// Icônes SVG cohérentes (étape "REFONTE VISUELLE", point 10) — plus des glyphes Unicode dont
// plusieurs (❋ ◧ ✦ ◈) ne s'affichaient pas dans les polices chargées et retombaient sur un
// rectangle vide dans la barre d'outils.
const ACTIONS: Array<{ id: SceneActionId; label: string; icon: IconName; enabled: boolean }> = [
  { id: "select", label: "Sélection", icon: "cursor", enabled: true },
  { id: "structure", label: "Structure", icon: "structure", enabled: true },
  { id: "add", label: "Mobilier", icon: "furniture", enabled: true },
  { id: "exterior", label: "Extérieur", icon: "outdoor", enabled: true },
  { id: "materials", label: "Matériaux", icon: "material", enabled: true },
  { id: "light", label: "Lumière", icon: "light", enabled: true },
  { id: "camera", label: "Caméra", icon: "camera", enabled: true },
  { id: "imagine", label: "Imagine", icon: "sparkle", enabled: true },
  { id: "render", label: "Rendu", icon: "render", enabled: true },
  // Visite 360° : un outil d'AUTEUR (poser les points), distinct du lecteur de visite qui vit sur
  // sa propre route /projets/[id]/visite, sans aucune interface d'édition.
  { id: "tour", label: "Visite 360°", icon: "outdoor", enabled: true },
  // Sources architecturales : une LECTURE de la traçabilité du dossier (quel plan, quelle coupe,
  // quelle façade a produit quoi), jamais un outil d'édition — voir SourcesPanel.
  { id: "sources", label: "Sources", icon: "plan", enabled: true },
];

export function SceneActionBar({ activeAction, onAction }: { activeAction: SceneActionId | null; onAction: (action: SceneActionId) => void }) {
  return <div role="toolbar" aria-label="Outils de la scène" className="scene-toolbar">
    {ACTIONS.map((action) => {
      const isActive = action.id === "select" ? activeAction === null : activeAction === action.id;
      return <button key={action.id} type="button" className={`scene-tool${isActive ? " is-active" : ""}`} disabled={!action.enabled} aria-disabled={!action.enabled} aria-pressed={action.enabled ? isActive : undefined} title={action.enabled ? action.label : `${action.label} — Bientôt disponible`} onClick={() => action.enabled && onAction(action.id)}>
        <span className="scene-tool-icon" aria-hidden="true"><Icon name={action.icon} size={19} /></span>
        <span className="scene-tool-label">{action.label}</span>
        {!action.enabled && <span className="soon-tag">Bientôt</span>}
      </button>;
    })}
  </div>;
}
