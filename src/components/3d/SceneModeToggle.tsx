"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { SceneEditMode } from "@/lib/3d/entity-panel-view";

// Toujours affiché (contrairement à LevelSwitcher, masqué pour un plan à un seul niveau) : le
// choix Simple/Pro doit rester accessible quel que soit le plan.
//
// Correction (étape "FINAL PRODUCT PASS", point 25) : ce composant empruntait les classes du
// sélecteur de NIVEAU. En dessous de 560 px, une règle propre à ce sélecteur fait passer son
// libellé sur sa propre ligne — le bouton Simple/Pro devenait donc haut de deux lignes à
// l'intérieur d'une barre supérieure de hauteur fixe (52 px), et « Pro » se retrouvait rogné puis
// recouvert par la barre de vues. Il a maintenant sa propre classe : il reste sur UNE ligne à
// toutes les largeurs, et son libellé disparaît sur mobile plutôt que de pousser les boutons hors
// du cadre.
export function SceneModeToggle({ mode, onChange }: { mode: SceneEditMode; onChange: (mode: SceneEditMode) => void }) {
  const ui = useTranslations();

  return <div className="mode-toggle" role="group" aria-label={ui("Mode d'édition")}>
    <span className="mode-toggle-label">{ui("Mode")}</span>
    <button type="button" className={`mode-chip${mode === "simple" ? " is-active" : ""}`} aria-pressed={mode === "simple"} onClick={() => onChange("simple")}>{ui("Simple")}</button>
    <button type="button" className={`mode-chip${mode === "pro" ? " is-active" : ""}`} aria-pressed={mode === "pro"} onClick={() => onChange("pro")}>{ui("Pro")}</button>
  </div>;
}
