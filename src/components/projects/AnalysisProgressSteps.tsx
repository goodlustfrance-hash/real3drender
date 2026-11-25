"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { OperationProgress } from "@/components/ui/OperationProgress";
import { PIPELINE_STEPS } from "@/lib/ui/operation-progress";

// Progression de l'analyse de plan (ticket « PROGRESSION RÉELLE »).
//
// Ce composant faisait auparavant avancer des étapes à la MONTRE (une toutes les 6 s), ce qui
// affichait un progrès que rien ne mesurait. L'analyse est un seul appel réseau : le navigateur ne
// sait pas où elle en est. On montre donc ce qui est VRAI — le traitement est en cours, depuis
// combien de temps, et ce qu'il comporte — sans déclarer aucune étape terminée.
//
// `activeStep`/`percent` restent acceptés pour les appelants qui, eux, ont une information réelle :
// le parcours multi-documents connaît le nombre de fichiers réellement envoyés (voir
// ProjectDocumentsPanel), et l'affiche alors comme un vrai pourcentage.
export function AnalysisProgressSteps({ active, persist = false, activeStep = null, percent = null, startedAt = null, label = "Analyse de votre plan en cours" }: {
  active: boolean;
  persist?: boolean;
  activeStep?: number | null;
  percent?: number | null;
  startedAt?: number | null;
  label?: string;
}) {
  const ui = useTranslations();

  if (!active) return null;
  // L'étape d'enregistrement n'est listée que lorsqu'une sauvegarde a réellement lieu (projectId
  // transmis à l'analyse) — sinon elle n'appartient pas à ce traitement.
  const steps = persist ? PIPELINE_STEPS.planAnalysis : PIPELINE_STEPS.planAnalysis.slice(0, -1);
  return <OperationProgress label={ui(label)} steps={steps} activeStep={activeStep} percent={percent} startedAt={startedAt} />;
}
