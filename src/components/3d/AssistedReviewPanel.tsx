"use client";
import { useMemo, useState } from "react";
import type { Coordinate, ProjectPlan } from "@/types";
import {
  assistedQuestions, pendingSuggestions, remainingQuestions, storedDecisions, MIN_ADDED_WALL_LENGTH_M,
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
  // TRACÉ D'UN MUR ABSENT (§6). `drawing` arme le mode, `from` retient le premier clic, `hover`
  // donne l'aperçu avant le second. Trois états, aucune bibliothèque de dessin.
  const [drawing, setDrawing] = useState(false);
  const [from, setFrom] = useState<Coordinate | null>(null);
  const [hover, setHover] = useState<Coordinate | null>(null);
  const [expanded, setExpanded] = useState(false);

  const current = questions[Math.min(selected, questions.length - 1)];
  // EN MODE TRACÉ, ON VOIT TOUT LE PLAN. Cadrer sur une question n'aurait pas de sens : le mur
  // manquant est ailleurs, par définition.
  const wholePlan = (() => {
    const points = plan.walls.flatMap((wall) => [wall.start, wall.end]);
    if (points.length === 0) return "0 0 10 10";
    const b = boundsOf(points);
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 1.08 || 10;
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    return `${cx - size / 2} ${cy - size / 2} ${size} ${size}`;
  })();
  /** Convertit un clic en coordonnées du PLAN : le SVG travaille déjà dans ces unités, il suffit de
   *  passer par sa matrice — aucune conversion de pixels écrite à la main, donc rien à recalculer
   *  quand le panneau change de taille. */
  const planPointOf = (event: { currentTarget: SVGSVGElement; clientX: number; clientY: number }): Coordinate | null => {
    const svg = event.currentTarget;
    const matrix = svg.getScreenCTM();
    if (!matrix) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX; point.y = event.clientY;
    const local = point.matrixTransform(matrix.inverse());
    return { x: local.x, y: local.y };
  };
  const gaps = plan.documentedSpaceGaps ?? [];
  // CE QUE LE DOSSIER NOMME ET QUI N'EST PAS ENCORE UNE PIÈCE, avec la raison — en clair, sans
  // vocabulaire d'architecte ni de moteur (§9). « Non détecté » n'est pas une raison : on dit ce
  // qu'on sait, ou on dit qu'on ne sait pas trancher.
  const missing = (plan.documentedSpaces ?? []).filter((space) => !space.represented);
  const spaceReason = (reason: string | null, sharedWith: string[]): string => {
    if (reason === "ambiguous_partition") return `partage encore son espace avec ${sharedWith.map((name) => `« ${name} »`).join(", ")} : le plan y montre un trait, mais il ne referme pas la pièce`;
    if (reason === "boundary_not_found") return `partage encore son espace avec ${sharedWith.map((name) => `« ${name} »`).join(", ")} : le plan ne dessine aucune limite entre les deux`;
    if (reason === "exterior_space") return "est écrit en dehors du plan : ce n'est pas un espace de cette planche";
    return "n'est refermé par aucune limite : soit l'espace est ouvert (terrasse, porche), soit une cloison manque";
  };

  // §6 — QUAND LE DOCUMENT NE TRANCHE PAS, LE DIRE, PUIS DONNER LE GESTE.
  //
  // Les séparations que le dossier permet de proposer sont posées par le panneau voisin
  // (PartitionSuggestionPanel). Ce qui arrive ici est le reste : des espaces nommés pour lesquels
  // AUCUN trait assez fiable n'existe. On ne les laisse pas en « couverture partielle » sans issue —
  // on nomme le manque, et « Ajouter un mur » est juste en dessous.
  const stillOpen = pendingSuggestions(plan).length;
  const documentedBlock = missing.length > 0
    ? <div data-field="documented-spaces">
        <p className="edit-hint">
          {stillOpen > 0
            ? "Espaces nommés par le dossier et pas encore représentés :"
            : "Aucune limite suffisamment fiable n'a été trouvée pour ces espaces :"}
        </p>
        <ul>{missing.slice(0, 8).map((space, index) => <li key={`${space.label}-${index}`}>« {space.label} » {spaceReason(space.reason, space.sharedWith)}.</li>)}</ul>
      </div>
    : null;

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
    // PLUS DE QUESTION N'EST PAS PLUS RIEN À FAIRE (§6). Tant qu'un espace que le dossier NOMME
    // n'est pas représenté, ce panneau reste — c'est là que vit « Ajouter un mur », le filet de
    // sécurité quand le document ne porte aucune limite assez fiable.
    if (decisions.length === 0 && missing.length === 0 && gaps.length === 0) return null;
    return <section aria-label="Corrections du plan" className="source-issue assisted-review" data-field="assisted-done">
      <strong>Plus rien à confirmer sur ce plan.</strong>
      <p>{decisions.length} correction{decisions.length > 1 ? "s" : ""} enregistrée{decisions.length > 1 ? "s" : ""}. Elles sont conservées avec le projet et réappliquées si le plan est reconstruit.</p>
      {/* PLUS DE QUESTION NE VEUT PAS DIRE PLUS RIEN À FAIRE. Une cloison jamais extraite n'a jamais
          été une question : c'est exactement l'état où l'on finit sur une planche dont une partie de
          la distribution est tracée dans une encre que le moteur n'examine pas. Le tracé doit donc
          rester offert ici, pas seulement tant qu'il reste des points à confirmer. */}
      {gaps.length > 0 && <div data-field="documented-gaps">
        <p className="edit-hint">Le dossier nomme pourtant des espaces que la reconstruction laisse ensemble :</p>
        <ul>{gaps.slice(0, 6).map(([a, b]) => <li key={`${a}-${b}`}>« {a} » et « {b} » ne sont pas séparés.</li>)}</ul>
      </div>}
      {documentedBlock}
    {!drawing && <button type="button" data-action="add-wall" disabled={saving} onClick={() => { setDrawing(true); setFrom(null); setHover(null); }}>✚ Ajouter un mur</button>}
      {drawing && <>
        <svg className="assisted-plan is-drawing" viewBox={wholePlan} role="img" data-field="assisted-plan"
             preserveAspectRatio="xMidYMid meet" aria-label="Plan complet : cliquez le départ puis l'arrivée du mur"
             onClick={(event) => {
               const point = planPointOf(event);
               if (!point) return;
               if (!from) { setFrom(point); setHover(point); return; }
               if (Math.hypot(point.x - from.x, point.y - from.y) < MIN_ADDED_WALL_LENGTH_M) {
                 setError("Ce mur est trop court. Cliquez les deux extrémités du mur à ajouter.");
                 return;
               }
               void send({ action: "add-wall", start: from, end: point });
               setFrom(null); setHover(null); setDrawing(false);
             }}
             onMouseMove={(event) => { if (from) setHover(planPointOf(event)); }}>
          {plan.walls.map((wall) => (
            <line key={wall.id} x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y}
                  className="assisted-plan-wall" strokeWidth={Math.max(wall.thickness ?? 0.15, 0.08)} />
          ))}
          {from && hover && <line x1={from.x} y1={from.y} x2={hover.x} y2={hover.y} className="assisted-plan-target is-current" strokeWidth={0.3} data-field="wall-preview" />}
          {from && <circle cx={from.x} cy={from.y} r={0.18} className="assisted-plan-target is-current" />}
        </svg>
        <p className="edit-hint" role="status" data-field="draw-hint">
          {from ? "Cliquez l'autre extrémité du mur." : "Cliquez le point de départ du mur sur le plan."}
          {" "}<button type="button" data-action="cancel-wall" onClick={() => { setDrawing(false); setFrom(null); setHover(null); }}>Annuler</button>
        </p>
      </>}
      <button type="button" data-action="undo" disabled={saving} onClick={() => void send({ action: "undo" })}>↩ Annuler ma dernière correction</button>
      {error && <p role="alert">{error}</p>}
    </section>;
  }

  const walls = plan.walls;

  // UN AVERTISSEMENT, PAS UN BARRAGE. « 31 points doivent être confirmés » en tête de panneau disait
  // au client que son plan était en panne, alors que tout s'aménage déjà. Le constat tient en une
  // phrase ; le détail — plan, questions, tracé — se déplie à la demande.
  return <section aria-label="Corrections du plan" className="source-issue assisted-review" data-field="assisted-review">
    <strong>Certaines limites du plan sont à vérifier.</strong>
    <p className="edit-hint" data-field="assisted-count">Vous pouvez aménager dès maintenant ; ces vérifications affinent le plan.</p>
    <details className="assisted-review-details" open={expanded || drawing} onToggle={(event) => setExpanded((event.currentTarget as HTMLDetailsElement).open)}>
    <summary data-field="assisted-open">{total > questions.length ? `Voir les ${questions.length} principales` : total > 1 ? `Voir les ${total} vérifications` : "Voir la vérification"}</summary>

    {/* LE PLAN, CADRÉ SUR CE QU'ON DEMANDE. Les murs déjà sûrs donnent le contexte ; l'élément
        questionné est le seul en évidence. On peut cliquer un autre point sur le dessin pour y
        passer directement (§3). */}
    <svg className={`assisted-plan${drawing ? " is-drawing" : ""}`} viewBox={drawing ? wholePlan : viewBoxFor(current)}
         role="img" data-field="assisted-plan" preserveAspectRatio="xMidYMid meet"
         aria-label={drawing ? "Plan complet : cliquez le départ puis l'arrivée du mur" : "Extrait du plan autour du point à confirmer"}
         onClick={(event) => {
           if (!drawing) return;
           const point = planPointOf(event);
           if (!point) return;
           if (!from) { setFrom(point); setHover(point); return; }
           // Un second clic quasiment au même endroit est un clic qui a glissé : on le dit sur-le-champ
           // plutôt que d'aller chercher le refus au serveur.
           if (Math.hypot(point.x - from.x, point.y - from.y) < MIN_ADDED_WALL_LENGTH_M) {
             setError("Ce mur est trop court. Cliquez les deux extrémités du mur à ajouter.");
             return;
           }
           void send({ action: "add-wall", start: from, end: point });
           setFrom(null); setHover(null); setDrawing(false);
         }}
         onMouseMove={(event) => { if (drawing && from) setHover(planPointOf(event)); }}>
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
      {/* APERÇU : le trait suit le pointeur entre le premier clic et le second. C'est lui qui rend
          le geste lisible — sans aperçu, on clique deux fois à l'aveugle. */}
      {drawing && from && hover && <line x1={from.x} y1={from.y} x2={hover.x} y2={hover.y}
        className="assisted-plan-target is-current" strokeWidth={0.3} data-field="wall-preview" />}
      {drawing && from && <circle cx={from.x} cy={from.y} r={0.18} className="assisted-plan-target is-current" />}
    </svg>

    {/* CE QUE LE DOSSIER NOMME ET QUE LA 3D NE SÉPARE PAS (§3). Ce n'est pas un doute : la planche
        écrit deux pièces là où la reconstruction n'en montre qu'une. On le dit, et on donne le geste
        qui le corrige. */}
    {gaps.length > 0 && <div data-field="documented-gaps">
      <p className="edit-hint">Le dossier nomme des espaces que la reconstruction laisse ensemble :</p>
      <ul>{gaps.slice(0, 6).map(([a, b]) => <li key={`${a}-${b}`}>« {a} » et « {b} » ne sont pas séparés.</li>)}</ul>
    </div>}

    {documentedBlock}

    {!drawing && <button type="button" data-action="add-wall" disabled={saving} onClick={() => { setDrawing(true); setFrom(null); setHover(null); }}>✚ Ajouter un mur</button>}
    {drawing && <p className="edit-hint" role="status" data-field="draw-hint">
      {from ? "Cliquez l'autre extrémité du mur." : "Cliquez le point de départ du mur sur le plan."}
      {" "}<button type="button" data-action="cancel-wall" onClick={() => { setDrawing(false); setFrom(null); setHover(null); }}>Annuler</button>
    </p>}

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
    </details>
    {error && <p role="alert">{error}</p>}
  </section>;
}
