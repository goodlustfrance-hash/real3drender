"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Icon } from "@/components/ui/Icon";
import { STUDIO_MODE_HINTS, STUDIO_MODE_LABELS, type StudioMode } from "@/lib/workspace/studio-mode";
import { isToolActive, STUDIO_TOOLS, type SceneActionId } from "@/lib/workspace/studio-tools";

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
// La liste des outils et les alias historiques vivent dans studio-tools.ts : ce sont des données,
// et c'est la promesse la plus visible du ticket — un test les protège, ce qu'un tableau enfermé
// dans un composant ne permettait pas.
export type { SceneActionId } from "@/lib/workspace/studio-tools";

export function SceneActionBar({ activeAction, onAction, mode, onModeChange }: { activeAction: SceneActionId | null; onAction: (action: SceneActionId) => void; mode: StudioMode; onModeChange: (mode: StudioMode) => void }) {
  const ui = useTranslations();

  return <div className="scene-toolbar-shell">
    <div role="toolbar" aria-label={ui("Outils de la scène")} className="scene-toolbar">
      {STUDIO_TOOLS.map((action) => {
        const isActive = isToolActive(action.id, activeAction);
        // SOUS 900 px, LE LIBELLÉ VISUEL EST MASQUÉ (.scene-tool-label). Sans aria-label, le bouton
        // n'avait alors PLUS AUCUN NOM : un lecteur d'écran annonçait « bouton », et le nom de
        // l'outil ne vivait plus que dans un `title` — invisible au doigt. Le nom est donc porté par
        // le bouton lui-même, quel que soit l'écran ; `title` garde son rôle, l'explication.
        return <button key={action.id} type="button" data-tool={action.id} className={`scene-tool${isActive ? " is-active" : ""}`} aria-pressed={isActive} aria-label={ui(action.label)} title={ui(action.hint)} onClick={() => onAction(action.id)}>
          <span className="scene-tool-icon" aria-hidden="true"><Icon name={action.icon} size={19} /></span>
          <span className="scene-tool-label">{ui(action.label)}</span>
        </button>;
      })}
    </div>
    {/* Mode Simple / Pro (points 15 et 16). Il ne change AUCUN outil de la barre : il ouvre ou ferme
       les réglages avancés à l'intérieur des panneaux (fournisseur IA, modèle, coût, verrous). */}
    <div className="studio-mode-switch" role="group" aria-label={ui("Niveau d'interface")}>
      {(["simple", "pro"] as StudioMode[]).map((value) => (
        <button key={value} type="button" data-mode={value} className={`studio-mode-choice${mode === value ? " is-active" : ""}`} aria-pressed={mode === value} title={ui(STUDIO_MODE_HINTS[value])} onClick={() => onModeChange(value)}>{ui(STUDIO_MODE_LABELS[value])}</button>
      ))}
    </div>
  </div>;
}
