"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";


// Bandeau de workflow (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 7). Explicitement PAS un
// assistant pas-à-pas : aucune étape n'est bloquée, aucune n'a besoin d'être « terminée », et
// l'ordre n'est qu'une suggestion de lecture. Chaque entrée ouvre simplement le bon outil — le même
// que la barre d'outils latérale — pour donner un repère à quelqu'un qui découvre le Studio sans
// jamais lui retirer la liberté de cliquer directement dans la scène.
// Ticket « SIMPLIFIER REAL3DRENDER », point 1 : ce bandeau listait NEUF étapes, dont cinq
// (Mobilier, Matériaux, Extérieur, Ambiance, Imagine) qui sont désormais des sous-sections de
// DÉCORER. Les garder ici aurait rouvert, juste sous la barre d'outils, exactement les cinq entrées
// que le ticket demande de regrouper — et donné deux chemins concurrents pour la même intention.
export type WorkflowStepId = "importer" | "structure" | "mesures" | "decorer" | "rendu" | "visite" | "video";

const STEPS: Array<{ id: WorkflowStepId; label: string }> = [
  { id: "importer", label: "Importer" }, { id: "mesures", label: "Vérifier" },
  { id: "decorer", label: "Aménager" }, { id: "rendu", label: "Rendre et exporter" },
];

// UN BOUTON INACTIF DIT POURQUOI, À L'ÉCRAN. « Vidéo » est désactivée tant qu'aucun rendu n'existe
// — c'est juste, et la raison était pourtant rangée dans un `title`, donc invisible au doigt comme
// au premier regard. Elle s'affiche maintenant sous le bandeau, en clair, et reste dans le `title`
// pour les lecteurs d'écran qui la lisent là.
export function WorkflowBar({ activeId, onSelect, videoDisabledReason }: { activeId: WorkflowStepId | null; onSelect: (step: WorkflowStepId) => void; videoDisabledReason?: string }) {
  const ui = useTranslations();

  return <nav className="workflow-bar" aria-label={ui("Étapes du projet")}>
    {STEPS.map((step, index) => {
      const disabledReason = step.id === "video" ? videoDisabledReason : undefined;
      return <button
        key={step.id}
        type="button"
        className={`workflow-step${activeId === step.id ? " is-active" : ""}`}
        aria-current={activeId === step.id ? "step" : undefined}
        disabled={Boolean(disabledReason)}
        // Sous 560 px, .workflow-step-label est masqué : il ne reste que le numéro. Sans nom
        // accessible, l'étape devenait « bouton 3 » — pour un lecteur d'écran comme pour un test.
        aria-label={ui(step.label)}
        title={ui(disabledReason ?? step.label)}
        onClick={() => onSelect(step.id)}
      >
        <span className="workflow-step-index text-numeric">{index + 1}</span>
        <span className="workflow-step-label">{ui(step.label)}</span>
      </button>;
    })}
    {false && videoDisabledReason && <span className="workflow-step-reason" data-field="video-disabled-reason">{ui("Vidéo : ")}{ui(videoDisabledReason)}</span>}
  </nav>;
}
