"use client";

// Bandeau de workflow (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 7). Explicitement PAS un
// assistant pas-à-pas : aucune étape n'est bloquée, aucune n'a besoin d'être « terminée », et
// l'ordre n'est qu'une suggestion de lecture. Chaque entrée ouvre simplement le bon outil — le même
// que la barre d'outils latérale — pour donner un repère à quelqu'un qui découvre le Studio sans
// jamais lui retirer la liberté de cliquer directement dans la scène.
export type WorkflowStepId = "structure" | "mesures" | "mobilier" | "materiaux" | "exterieur" | "ambiance" | "imagine" | "rendu" | "video";

const STEPS: Array<{ id: WorkflowStepId; label: string }> = [
  { id: "structure", label: "Structure" },
  { id: "mesures", label: "Mesures" },
  { id: "mobilier", label: "Mobilier" },
  { id: "materiaux", label: "Matériaux" },
  { id: "exterieur", label: "Extérieur" },
  { id: "ambiance", label: "Ambiance" },
  { id: "imagine", label: "Imagine" },
  { id: "rendu", label: "Rendu" },
  { id: "video", label: "Vidéo" },
];

export function WorkflowBar({ activeId, onSelect, videoDisabledReason }: { activeId: WorkflowStepId | null; onSelect: (step: WorkflowStepId) => void; videoDisabledReason?: string }) {
  return <nav className="workflow-bar" aria-label="Étapes du projet">
    {STEPS.map((step, index) => {
      const disabledReason = step.id === "video" ? videoDisabledReason : undefined;
      return <button
        key={step.id}
        type="button"
        className={`workflow-step${activeId === step.id ? " is-active" : ""}`}
        aria-current={activeId === step.id ? "step" : undefined}
        disabled={Boolean(disabledReason)}
        title={disabledReason ?? step.label}
        onClick={() => onSelect(step.id)}
      >
        <span className="workflow-step-index text-numeric">{index + 1}</span>
        <span className="workflow-step-label">{step.label}</span>
      </button>;
    })}
  </nav>;
}
