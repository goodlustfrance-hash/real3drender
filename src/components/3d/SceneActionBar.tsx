"use client";
import { Icon, type IconName } from "@/components/ui/Icon";
import { STUDIO_MODE_HINTS, STUDIO_MODE_LABELS, type StudioMode } from "@/lib/workspace/studio-mode";

// BARRE D'OUTILS PRINCIPALE — refondue par le ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA »,
// point 1. Avant ce ticket, elle portait ONZE entrées, dont cinq (Mobilier, Extérieur, Matériaux,
// Lumière, Imagine) qui servent toutes le même but : décorer. Elles n'ont pas été supprimées — elles
// sont devenues les sous-sections d'un seul outil, DÉCORER (voir DecorPanel.tsx et decor-intent.ts).
// Les moteurs derrière elles sont EXACTEMENT les mêmes composants qu'avant : AddFurniturePanel,
// MaterialPickerPanel, ExteriorPanel, LightingPanel, ImaginePanel. Rien n'a été réécrit, seul le
// chemin d'accès a été unifié — « une intention utilisateur = un parcours principal » (point 4).
//
// Les identifiants historiques (add/materials/exterior/light/imagine) restent des SceneActionId
// valides : ils sont utilisés par les liens profonds du catalogue d'outils (/projets/<id>?outil=…)
// et par le bandeau de workflow. Real3DScene les redirige vers le bon onglet de DÉCORER, ce qui
// conserve tous les points d'entrée existants sans rouvrir un second parcours.
//
// Ce qui reste réel, et l'était déjà : Structure (murs/ouvertures/toiture), Rendu (image
// photoréaliste), Visite 360° (poser les points de visite), Sources (traçabilité du dossier),
// Caméra (cadrages). Aucune entrée « Bientôt » n'est affichée : un outil est là et il marche, ou il
// n'est pas dans la barre.
export type SceneActionId = "select" | "structure" | "decor" | "add" | "exterior" | "materials" | "camera" | "light" | "render" | "imagine" | "tour" | "sources";

/** Les outils RÉELLEMENT présentés. Les cinq du ticket, plus « Sélection » (l'état par défaut, qui
 *  n'ouvre aucun panneau) et « Caméra », que le ticket autorise explicitement à garder accessible
 *  directement — le cadrage conditionne chaque rendu, l'enterrer coûterait un aller-retour. */
const ACTIONS: Array<{ id: SceneActionId; label: string; icon: IconName; hint: string }> = [
  { id: "select", label: "Sélection", icon: "cursor", hint: "Cliquer une entité de la scène pour l'inspecter et l'éditer." },
  { id: "structure", label: "Structure", icon: "structure", hint: "Murs, portes, fenêtres, niveaux et toiture." },
  { id: "decor", label: "Décorer", icon: "sparkle", hint: "Mobilier, matériaux, lumière, extérieur, végétation, ambiance et mise en situation — au même endroit." },
  { id: "render", label: "Rendu", icon: "render", hint: "Image photoréaliste depuis la vue affichée." },
  { id: "tour", label: "Visite 360°", icon: "outdoor", hint: "Poser les points de la visite interactive." },
  { id: "sources", label: "Sources", icon: "plan", hint: "Quel plan, quelle coupe, quelle façade a produit quoi." },
  { id: "camera", label: "Caméra", icon: "camera", hint: "Cadrages prêts à l'emploi et vues enregistrées." },
];

export function SceneActionBar({ activeAction, onAction, mode, onModeChange }: { activeAction: SceneActionId | null; onAction: (action: SceneActionId) => void; mode: StudioMode; onModeChange: (mode: StudioMode) => void }) {
  // Un outil de la barre reste actif quand son panneau est ouvert — y compris quand l'utilisateur
  // est arrivé sur DÉCORER par un lien profond visant une de ses anciennes sous-sections.
  const decorAliases: SceneActionId[] = ["decor", "add", "materials", "exterior", "light", "imagine"];
  return <div className="scene-toolbar-shell">
    <div role="toolbar" aria-label="Outils de la scène" className="scene-toolbar">
      {ACTIONS.map((action) => {
        const isActive = action.id === "select"
          ? activeAction === null
          : action.id === "decor"
            ? activeAction !== null && decorAliases.includes(activeAction)
            : activeAction === action.id;
        return <button key={action.id} type="button" data-tool={action.id} className={`scene-tool${isActive ? " is-active" : ""}`} aria-pressed={isActive} title={action.hint} onClick={() => onAction(action.id)}>
          <span className="scene-tool-icon" aria-hidden="true"><Icon name={action.icon} size={19} /></span>
          <span className="scene-tool-label">{action.label}</span>
        </button>;
      })}
    </div>
    {/* Mode Simple / Pro (points 15 et 16). Il ne change AUCUN outil de la barre : il ouvre ou ferme
       les réglages avancés à l'intérieur des panneaux (fournisseur IA, modèle, coût, verrous). */}
    <div className="studio-mode-switch" role="group" aria-label="Niveau d'interface">
      {(["simple", "pro"] as StudioMode[]).map((value) => (
        <button key={value} type="button" data-mode={value} className={`studio-mode-choice${mode === value ? " is-active" : ""}`} aria-pressed={mode === value} title={STUDIO_MODE_HINTS[value]} onClick={() => onModeChange(value)}>{STUDIO_MODE_LABELS[value]}</button>
      ))}
    </div>
  </div>;
}
