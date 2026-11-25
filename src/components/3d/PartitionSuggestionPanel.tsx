"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useMemo, useState } from "react";
import type { ProjectPlan } from "@/types";
import { PartitionPlanView } from "./PartitionPlanView";
import { pendingSuggestions, type SuggestionAnswer } from "@/lib/architecture/assisted-review";

const ANSWERS: Array<{ value: SuggestionAnswer; label: string; explanation: string }> = [
  { value: "yes", label: "Oui, c’est un mur", explanation: "Ajoute le mur orange à la maquette et recalcule les pièces. Choisissez cette réponse si le document montre bien une séparation à cet endroit." },
  { value: "no", label: "Non, ce n’est pas un mur", explanation: "Écarte cette proposition sans ajouter de mur. À choisir si le trait est une cote, du mobilier ou une autre annotation." },
  { value: "unknown", label: "Je ne sais pas", explanation: "Enregistre votre incertitude et retire cette question de la liste, sans modifier la géométrie." },
];

export function PartitionSuggestionPanel({ plan, projectId, onResolved, onOpenStructure }: {
  plan: ProjectPlan;
  projectId: string;
  onResolved: (plan: ProjectPlan) => void;
  onOpenStructure: () => void;
}) {
  const ui = useTranslations();

  const suggestions = useMemo(() => pendingSuggestions(plan), [plan]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  if (suggestions.length === 0) return null;
  const current = suggestions[0];

  async function answer(value: SuggestionAnswer) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/assisted-review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "answer-suggestion", suggestionId: current.id, answer: value }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error === "QUESTION_UNKNOWN" ? "Cette proposition vient de changer. Rechargez la page." : "La réponse n'a pas été enregistrée.");
      // La 3D se remet à jour parce que le PLAN remonte : aucun réimport, aucun rechargement.
      onResolved(data.plan);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "La réponse n'a pas été enregistrée.");
    } finally {
      setSaving(false);
    }
  }

  const [first, second] = current.separates;

  return <section aria-label={ui("Séparations à confirmer")} className="source-issue assisted-review" data-field="partition-suggestions">
    <strong>{ui("Certaines séparations doivent être confirmées.")}</strong>
    <p data-field="suggestion-count">{ui("{0} espaces reconstruits · {1} séparations à confirmer", plan.rooms.length, suggestions.length)}</p>
    <PartitionPlanView key={current.id} plan={plan} suggestion={current} projectId={projectId} />

    <p className="photo-block-title" data-field="suggestion-question">{ui("Cette ligne correspond-elle à un mur ?")}</p>
    <p className="edit-hint" data-field="suggestion-spaces">
      {ui("Comparez la séparation entre « {0} » et « {1} » avec votre document.", first, second)}
    </p>

    <div className="partition-answers" data-field="suggestion-answers">
      {ANSWERS.map((option) => (
        <button key={option.value} type="button" data-answer={option.value} className={`partition-answer is-${option.value}`}
                disabled={saving} onClick={() => void answer(option.value)}><strong>{ui(option.label)}</strong><span>{ui(option.explanation)}</span></button>
      ))}
    </div>

    <details className="partition-help"><summary>{ui("Et s’il y a une porte ou une fenêtre ?")}</summary>
      <p>{ui("Un mur peut contenir une ouverture. Confirmez le mur uniquement s’il existe sur le plan ; la porte ou la fenêtre se règle séparément dans Structure.")}</p>
      <p>{ui("Une ouverture déjà indiquée « à identifier » reste à vérifier dans le dossier. Ajouter une porte par-dessus peut créer un doublon et être refusé.")}</p>
      <button type="button" className="button button-secondary" onClick={onOpenStructure}>{ui("Ouvrir le guide portes et fenêtres")}</button>
    </details>
    {saving && <p role="status">{ui("Enregistrement et recalcul…")}</p>}
    {error && <p role="alert">{ui(error)}</p>}
  </section>;
}
