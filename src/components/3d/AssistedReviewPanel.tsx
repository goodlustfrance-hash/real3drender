"use client";
import { useMemo, useState } from "react";
import type { Coordinate, ProjectPlan } from "@/types";
import {
  assistedQuestions, remainingQuestions, storedDecisions,
  ASSISTED_ANSWERS, ASSISTED_ANSWER_LABELS,
  type AssistedAnswer, type AssistedQuestion,
} from "@/lib/architecture/assisted-review";

// « NOUS AVONS DÉTECTÉ CERTAINES ZONES INCERTAINES. » — ET ON MONTRE LESQUELLES.
//
// Le panneau de résolution architecturale voisin demande une SURFACE PORTEUSE et une ALTITUDE : une
// vraie question, mais d'architecte. Celui-ci pose l'autre, la simple, sur le DESSIN lui-même :
// est-ce un mur, est-ce une porte, est-ce une pièce.
//
// POURQUOI UN PLAN EN SVG PLUTÔT QU'UN SURLIGNAGE DANS LA 3D
//
//   Ce qu'on demande de trancher n'existe pas encore en 3D — c'est justement la question. Un trait
//   dont on ignore s'il est un mur n'a ni hauteur ni épaisseur sûres ; l'afficher extrudé, ce serait
//   déjà répondre. Le plan 2D montre le trait tel qu'il est DESSINÉ, avec ce qui l'entoure, et se
//   cadre automatiquement dessus — « zoomer dessus, montrer le contexte autour » (§3).
//
//   Aucune bibliothèque n'est ajoutée : c'est du SVG, dans les coordonnées du plan.

/** Marge de contexte autour de l'élément questionné, en proportion de sa propre taille. Trop serré,
 *  on ne reconnaît pas où l'on est ; trop large, on ne voit plus ce qui est demandé. */
const CONTEXT_MARGIN = 1.6;
const MIN_EXTENT = 2; // mètres : un point (une ouverture) doit quand même montrer son voisinage

function boundsOf(points: Coordinate[]): { minX: number; minY: number; maxX: number; maxY: number } {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Cadrage : centré sur l'élément questionné, élargi pour qu'on voie autour. Jamais sur tout le
 *  plan — un trait de 3 m perdu dans une villa de 40 m serait invisible. */
function viewBoxFor(question: AssistedQuestion): string {
  const b = boundsOf(question.outline);
  const width = Math.max(b.maxX - b.minX, MIN_EXTENT);
  const height = Math.max(b.maxY - b.minY, MIN_EXTENT);
  const size = Math.max(width, height) * CONTEXT_MARGIN;
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  return `${cx - size / 2} ${cy - size / 2} ${size} ${size}`;
}

export function AssistedReviewPanel({ plan, projectId, onResolved }: {
  plan: ProjectPlan;
  projectId: string;
  onResolved: (plan: ProjectPlan) => void;
}) {
  const decisions = useMemo(() => storedDecisions(plan), [plan]);
  const questions = useMemo(() => assistedQuestions(plan, decisions), [plan, decisions]);
  const total = useMemo(() => remainingQuestions(plan, decisions).length, [plan, decisions]);
  const [selected, setSelected] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const current = questions[Math.min(selected, questions.length - 1)];

  async function send(body: Record<string, unknown>) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/assisted-review`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error === "QUESTION_UNKNOWN" ? "Ce point vient de changer. Rechargez la page." : "La correction n'a pas été enregistrée.");
      // La 3D se remet à jour parce que le PLAN remonte : aucun réimport, aucun rechargement (§3).
      onResolved(data.plan);
      setSelected(0);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "La correction n'a pas été enregistrée.");
    } finally {
      setSaving(false);
    }
  }

  // Rien à demander : le panneau disparaît plutôt que d'afficher « 0 question ». Mais si des
  // corrections ont été faites, on laisse de quoi revenir en arrière — une erreur ne doit pas
  // obliger à recommencer le projet (§5).
  if (questions.length === 0) {
    if (decisions.length === 0) return null;
    return <section aria-label="Corrections du plan" className="source-issue assisted-review" data-field="assisted-done">
      <strong>Plus rien à confirmer sur ce plan.</strong>
      <p>{decisions.length} correction{decisions.length > 1 ? "s" : ""} enregistrée{decisions.length > 1 ? "s" : ""}. Elles sont conservées avec le projet et réappliquées si le plan est reconstruit.</p>
      <button type="button" data-action="undo" disabled={saving} onClick={() => void send({ action: "undo" })}>↩ Annuler ma dernière correction</button>
      {error && <p role="alert">{error}</p>}
    </section>;
  }

  const walls = plan.walls;

  return <section aria-label="Corrections du plan" className="source-issue assisted-review" data-field="assisted-review">
    <strong>Nous avons détecté certaines zones incertaines.</strong>
    <p data-field="assisted-count">
      {total} point{total > 1 ? "s" : ""} {total > 1 ? "doivent" : "doit"} être confirmé{total > 1 ? "s" : ""}.
      {total > questions.length ? ` Les ${questions.length} plus importants sont proposés ici.` : ""}
    </p>

    {/* LE PLAN, CADRÉ SUR CE QU'ON DEMANDE. Les murs déjà sûrs donnent le contexte ; l'élément
        questionné est le seul en évidence. On peut cliquer un autre point sur le dessin pour y
        passer directement (§3). */}
    <svg className="assisted-plan" viewBox={viewBoxFor(current)} role="img" data-field="assisted-plan"
         aria-label="Extrait du plan autour du point à confirmer" preserveAspectRatio="xMidYMid meet">
      {walls.map((wall) => (
        <line key={wall.id} x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y}
              className="assisted-plan-wall" strokeWidth={Math.max(wall.thickness ?? 0.15, 0.08)} />
      ))}
      {questions.map((question, index) => {
        const isCurrent = question.id === current.id;
        const className = `assisted-plan-target${isCurrent ? " is-current" : ""}`;
        if (question.outline.length === 1) {
          const [p] = question.outline;
          return <circle key={question.id} cx={p.x} cy={p.y} r={isCurrent ? 0.45 : 0.3} className={className}
                         onClick={() => setSelected(index)} />;
        }
        if (question.kind === "zone" && question.outline.length >= 3) {
          return <polygon key={question.id} points={question.outline.map((p) => `${p.x},${p.y}`).join(" ")}
                          className={className} onClick={() => setSelected(index)} />;
        }
        const [a, b] = [question.outline[0], question.outline[question.outline.length - 1]];
        return <line key={question.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={className}
                     strokeWidth={isCurrent ? 0.4 : 0.25} onClick={() => setSelected(index)} />;
      })}
    </svg>

    <p className="photo-block-title" data-field="assisted-question">{current.label}</p>
    {current.covers > 1 && <p className="edit-hint">Ce trait est dessiné en {current.covers} morceaux : votre réponse vaut pour l&apos;ensemble.</p>}
    {/* §8 — EXISTENCE ≠ COTE COMPLÈTE. Cette ouverture est bien sur le plan : sa position, son mur et
        sa largeur y sont. Sa hauteur, non — et sans hauteur, rien ne peut la dessiner. Elle
        disparaissait donc sans un mot. On le dit, et la réponse la fait exister avec une hauteur
        d'usage, signalée comme telle et jamais présentée comme relevée sur le plan. */}
    {current.heightUndocumented && <p className="edit-hint" data-field="assisted-height-undocumented">
      Cette ouverture est sur le plan, mais sa hauteur n&apos;y est pas indiquée : elle n&apos;apparaît donc pas encore en 3D.
      Votre réponse lui donnera une hauteur d&apos;usage, signalée comme non relevée sur le plan.
    </p>}

    <div className="catalog-filters" data-field="assisted-answers">
      {ASSISTED_ANSWERS[current.kind].map((answer: AssistedAnswer) => (
        <button key={answer} type="button" data-answer={answer} className="catalog-filter" disabled={saving}
                onClick={() => void send({ questionId: current.id, answer })}>
          {ASSISTED_ANSWER_LABELS[answer]}
        </button>
      ))}
    </div>

    {questions.length > 1 && <p className="edit-hint" data-field="assisted-position">Point {Math.min(selected, questions.length - 1) + 1} sur {questions.length} proposé{questions.length > 1 ? "s" : ""}.</p>}
    {decisions.length > 0 && <button type="button" data-action="undo" disabled={saving} onClick={() => void send({ action: "undo" })}>↩ Annuler ma dernière correction</button>}
    {saving && <p role="status">Enregistrement et recalcul…</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
