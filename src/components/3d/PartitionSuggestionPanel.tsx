"use client";
import { useMemo, useState } from "react";
import type { Coordinate, ProjectPlan } from "@/types";
import { pendingSuggestions, type SuggestionAnswer } from "@/lib/architecture/assisted-review";

// « CERTAINES SÉPARATIONS DOIVENT ÊTRE CONFIRMÉES. »
//
// CE QUE CE PANNEAU RÉPARE
//
//   Le moteur savait déjà dire qu'une pièce documentée n'était pas représentée. Il ne savait rien
//   en faire : la phrase s'affichait, et l'utilisateur n'avait qu'un tracé à la main pour s'en
//   sortir — alors que le dossier CONTENAIT souvent le trait manquant, écarté faute d'une preuve
//   complète. Une couverture partielle sans geste possible n'est pas une information, c'est un
//   reproche.
//
//   Entre « prouvé » et « bruit », il existe une troisième situation : un trait bien dessiné,
//   raccordé au gros œuvre, à l'épaisseur d'une cloison, qui passe entre deux pièces que le dossier
//   nomme séparément — mais qui ne referme pas l'espace à lui seul. Le moteur ne peut pas trancher.
//   L'utilisateur, lui, reconnaît son plan en un coup d'œil. On lui pose donc la question.
//
// CE QU'ON MONTRE, ET POURQUOI
//
//   Une question de géométrie ne se pose pas en mots. L'extrait de plan montre trois choses
//   distinctes : les murs déjà sûrs (le contexte), le TRAIT SOURCE tel qu'il est dessiné dans le
//   document, et en POINTILLÉ la cloison qui en résulterait. Le pointillé dit exactement ce qu'il
//   est — une proposition, pas un fait.
//
//   Les noms des deux espaces viennent des étiquettes du dossier. Aucune liste de pièces n'est
//   écrite ici : sur une autre planche, ce seront d'autres noms.

/** Marge de contexte autour de la séparation proposée, en proportion de sa taille. Même valeur que
 *  le parcours assisté voisin : trop serré on ne reconnaît pas où l'on est, trop large on ne voit
 *  plus ce qui est demandé. */
const CONTEXT_MARGIN = 2.2;
const MIN_EXTENT = 3;

const ANSWERS: Array<{ value: SuggestionAnswer; label: string }> = [
  { value: "yes", label: "Oui" },
  { value: "no", label: "Non" },
  { value: "unknown", label: "Je ne sais pas" },
];

function viewBoxFor(points: Coordinate[]): string {
  const xs = points.map((point) => point.x), ys = points.map((point) => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const size = Math.max(maxX - minX, maxY - minY, MIN_EXTENT) * CONTEXT_MARGIN;
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return `${cx - size / 2} ${cy - size / 2} ${size} ${size}`;
}

export function PartitionSuggestionPanel({ plan, projectId, onResolved }: {
  plan: ProjectPlan;
  projectId: string;
  onResolved: (plan: ProjectPlan) => void;
}) {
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
  const frame = viewBoxFor([current.start, current.end, current.source.start, current.source.end]);

  return <section aria-label="Séparations à confirmer" className="source-issue assisted-review" data-field="partition-suggestions">
    <strong>Certaines séparations doivent être confirmées.</strong>
    {/* LE COMPTE QUI DONNE ENVIE D'AGIR, pas celui qui constate. « Couverture partielle » ne dit ni
        combien, ni quoi, ni comment ; ces deux nombres-là mènent droit au geste suivant. */}
    <p data-field="suggestion-count">
      {plan.rooms.length} espace{plan.rooms.length > 1 ? "s" : ""} reconstruit{plan.rooms.length > 1 ? "s" : ""}.
      {" "}{suggestions.length} séparation{suggestions.length > 1 ? "s" : ""} reste{suggestions.length > 1 ? "nt" : ""} à confirmer.
    </p>

    <svg className="assisted-plan" viewBox={frame} role="img" preserveAspectRatio="xMidYMid meet"
         data-field="suggestion-plan" aria-label={`Extrait du plan : séparation proposée entre ${first} et ${second}`}>
      {plan.walls.map((wall) => (
        <line key={wall.id} x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y}
              className="assisted-plan-wall" strokeWidth={Math.max(wall.thickness ?? 0.15, 0.08)} />
      ))}
      {/* LE TRAIT SOURCE, tel qu'il est dans le document. C'est la preuve : sans lui, la proposition
          serait une invention. */}
      <line x1={current.source.start.x} y1={current.source.start.y} x2={current.source.end.x} y2={current.source.end.y}
            className="assisted-plan-wall" strokeWidth={0.06} data-field="suggestion-source" />
      {/* LA CLOISON PROPOSÉE, en pointillé : ce n'est pas encore un mur, et le dessin le dit. */}
      <line x1={current.start.x} y1={current.start.y} x2={current.end.x} y2={current.end.y}
            className="assisted-plan-target is-current" strokeWidth={Math.max(current.thickness, 0.12)}
            strokeDasharray="0.35 0.25" data-field="suggestion-preview" />
    </svg>

    <p className="photo-block-title" data-field="suggestion-question">Cette ligne correspond-elle à un mur ?</p>
    <p className="edit-hint" data-field="suggestion-spaces">
      Cette séparation permettrait de distinguer «&nbsp;{first}&nbsp;» et «&nbsp;{second}&nbsp;».
    </p>

    <div className="catalog-filters" data-field="suggestion-answers">
      {ANSWERS.map((option) => (
        <button key={option.value} type="button" data-answer={option.value} className="catalog-filter"
                disabled={saving} onClick={() => void answer(option.value)}>{option.label}</button>
      ))}
    </div>

    {saving && <p role="status">Enregistrement et recalcul…</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
