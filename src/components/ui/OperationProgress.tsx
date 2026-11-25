"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useState } from "react";
import { displayablePercent, formatElapsed, stepStates, STEP_STATE_LABELS, KEEP_OPEN_NOTE } from "@/lib/ui/operation-progress";

// Progression des opérations longues (ticket « PROGRESSION RÉELLE »), partagée par l'analyse de
// plans, Photo Studio, le rendu, la vidéo et le DAT.
//
// Ce que ce composant refuse de faire : inventer un pourcentage ou faire avancer des étapes à la
// montre. Deux modes seulement, et c'est l'APPELANT qui décide lequel s'applique, parce que lui
// seul sait ce que le serveur lui a réellement dit :
//
//   - `percent` fourni  -> barre déterminée + pourcentage réel (ex. documents réellement envoyés) ;
//   - `percent` absent  -> barre indéterminée, chronomètre du temps écoulé, et les étapes du
//                          pipeline listées SANS état (aucune n'est déclarée faite ou en cours).
//
// `activeStep` n'est passé que lorsqu'un état réel existe (statut d'un VideoJob, phase d'envoi) :
// sans lui, les étapes restent neutres.

export interface OperationProgressProps {
  /** Ce que l'application est en train de faire, en clair. */
  label: string;
  steps: readonly string[];
  /** Index de l'étape RÉELLEMENT en cours, ou null si le serveur ne le dit pas. */
  activeStep?: number | null;
  /** Pourcentage RÉEL, ou null/absent. Jamais estimé par ce composant. */
  percent?: number | null;
  /** Horodatage de départ RÉEL, quand l'appelant en connaît un (date de création d'un job repris,
   *  par exemple). Sans lui, le chronomètre part du montage de ce composant — qui coïncide avec le
   *  début de l'opération, puisqu'il n'est rendu que pendant celle-ci. */
  startedAt?: number | null;
  /** Note affichée sous la barre — n'y mettre une promesse de reprise que si elle est vraie. */
  note?: string | null;
  compact?: boolean;
}

function useElapsed(startedAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, now - startedAt);
}

export function OperationProgress({ label, steps, activeStep = null, percent = null, startedAt = null, note = null, compact = false }: OperationProgressProps) {
  const ui = useTranslations();

  // Le composant n'est rendu QUE pendant l'opération : son montage est donc le vrai départ, sauf
  // quand l'appelant fournit une date plus juste (job repris après un rechargement).
  const [mountedAt] = useState(() => Date.now());
  const elapsed = useElapsed(startedAt ?? mountedAt);
  const value = displayablePercent(percent);
  const states = stepStates(steps.length, activeStep);
  return <div className={`op-progress${compact ? " is-compact" : ""}`} role="status" aria-live="polite" data-testid="operation-progress">
    <div className="op-progress-head">
      <span className="op-progress-spinner" aria-hidden="true" />
      <strong>{ui(label)}</strong>
      {/* Le chronomètre remplace le pourcentage inventé : c'est une information vraie, et elle
          suffit à montrer que le traitement avance. */}
      <span className="op-progress-timer" data-field="elapsed">{ui(formatElapsed(elapsed))}</span>
      {value !== null && <span className="op-progress-percent" data-field="percent">{value}%</span>}
    </div>
    <div className={`op-progress-bar${value === null ? " is-indeterminate" : ""}`} role="progressbar" aria-valuemin={0} aria-valuemax={100} {...(value !== null ? { "aria-valuenow": value } : {})} aria-label={ui(label)}>
      <span style={value !== null ? { width: `${value}%` } : undefined} />
    </div>
    {steps.length > 0 && <ol className="op-progress-steps" data-field="steps">
      {steps.map((step, index) => <li key={step} data-state={states[index]}>
        <span className="op-progress-step-mark" aria-hidden="true" />
        <span className="op-progress-step-label">{ui(step)}</span>
        {STEP_STATE_LABELS[states[index]] && <span className="op-progress-step-state">{ui(STEP_STATE_LABELS[states[index]])}</span>}
      </li>)}
    </ol>}
    {note && <p className="op-progress-note">{ui(note)}</p>}
  </div>;
}

export { KEEP_OPEN_NOTE };
