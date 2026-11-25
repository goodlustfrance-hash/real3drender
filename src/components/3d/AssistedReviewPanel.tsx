"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon, type IconName } from "@/components/ui/Icon";
import type { Coordinate, ProjectPlan } from "@/types";
import {
  assistedQuestions, remainingQuestions, storedDecisions, MIN_ADDED_WALL_LENGTH_M,
  ASSISTED_ANSWERS, ASSISTED_ANSWER_LABELS, type AssistedAnswer,
} from "@/lib/architecture/assisted-review";
import { AssistedReviewPlan, reviewLevel } from "./AssistedReviewPlan";
import { OriginalDocument } from "./PartitionPlanView";

const ANSWER_HELP: Record<AssistedAnswer, string> = {
  wall: "Conserver ce trait comme un mur confirmé par vous.",
  "not-wall": "Retirer ce trait des murs reconstruits.",
  door: "Identifier cette ouverture comme une porte.",
  window: "Identifier cette ouverture comme une fenêtre.",
  "not-opening": "Retirer cette ouverture de la maquette.",
  room: "Conserver cet espace comme une pièce confirmée par vous.",
  "not-room": "Retirer cette pièce de la liste des espaces.",
  unknown: "Garder la maquette telle quelle et enregistrer ce point comme incertain.",
};
const ANSWER_ICON: Record<AssistedAnswer, IconName> = {
  wall: "structure", "not-wall": "trash", door: "structure", window: "material", "not-opening": "trash", room: "plan", "not-room": "trash", unknown: "help",
};

function SpaceNotes({ plan }: { plan: ProjectPlan }) {
  const ui = useTranslations();
  const notes = new Map<string, { labels: string[]; reason: string }>();
  for (const space of (plan.documentedSpaces ?? []).filter(space => !space.represented)) {
    const labels = [...new Set([space.label, ...space.sharedWith])].sort();
    const reason = space.reason === "ambiguous_partition" ? "Une séparation a été repérée, mais elle ne ferme pas encore la pièce."
      : space.reason === "boundary_not_found" ? "La lecture n’a pas trouvé de séparation entre ces espaces."
      : space.reason === "exterior_space" ? "Ce nom est situé hors de la zone reconstruite."
      : "Le contour reste ouvert. Cela peut être normal pour un porche ou une terrasse.";
    notes.set(labels.join("\u0000"), { labels, reason });
  }
  for (const pair of plan.documentedSpaceGaps ?? []) {
    const labels = [...pair].sort();
    if (!notes.has(labels.join("\u0000"))) notes.set(labels.join("\u0000"), { labels, reason: "La lecture n’a pas trouvé de séparation entre ces espaces." });
  }
  if (!notes.size) return null;
  return <details className="guided-notes" data-field="documented-spaces">
    <summary><Icon name="layers" size={17} />{ui("Comprendre les espaces à vérifier ({0})", notes.size)}</summary>
    <p>{ui("Ces observations concernent la lecture du plan. Elles ne prouvent pas qu’un mur manque : comparez avec le document avant de modifier la maquette.")}</p>
    <ul>{[...notes.entries()].map(([key, note]) => <li key={key}><strong>{note.labels.join(" · ")}</strong><span>{ui(note.reason)}</span></li>)}</ul>
  </details>;
}

function ReviewWorkshop({ plan, projectId, onResolved, onClose, onOpenStructure }: {
  plan: ProjectPlan; projectId: string; onResolved: (plan: ProjectPlan) => void; onClose: () => void; onOpenStructure?: () => void;
}) {
  const ui = useTranslations();
  const titleId = useId(), dialog = useRef<HTMLDialogElement>(null), busy = useRef(false);
  const decisions = useMemo(() => storedDecisions(plan), [plan]);
  const questions = useMemo(() => assistedQuestions(plan, decisions), [plan, decisions]);
  const total = remainingQuestions(plan, decisions).length;
  const [selected, setSelected] = useState(0), [answer, setAnswer] = useState<AssistedAnswer | null>(null);
  const [saving, setSaving] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState("");
  const [drawing, setDrawing] = useState(false), [from, setFrom] = useState<Coordinate | null>(null), [to, setTo] = useState<Coordinate | null>(null), [hover, setHover] = useState<Coordinate | null>(null);
  const [tab, setTab] = useState<"plan" | "original">("plan"), [whole, setWhole] = useState(false), [zoom, setZoom] = useState(1);
  const current = questions[Math.min(selected, questions.length - 1)];
  const levelId = drawing ? plan.walls[0]?.levelId ?? plan.levels[0]?.id : reviewLevel(plan, current);
  const level = plan.levels.find(item => item.id === levelId);
  const unresolved = decisions.filter(item => item.answer === "unknown").length;
  const targetOpening = current?.kind === "opening" ? [...plan.openings, ...plan.doors, ...plan.windows].find(item => current.targetIds.includes(item.id)) : undefined;
  useEffect(() => {
    const node = dialog.current, previous = document.activeElement as HTMLElement | null;
    node?.showModal();
    return () => { node?.close(); if (previous?.isConnected) previous.focus(); };
  }, []);
  function resetDraft() { setFrom(null); setTo(null); setHover(null); setError(""); }
  function beginDrawing() { resetDraft(); setDrawing(true); setAnswer(null); setTab("plan"); setWhole(true); setZoom(1); setNotice(""); dialog.current?.scrollTo({ top: 0 }); }
  function changeQuestion(index: number) { setSelected(index); setAnswer(null); setError(""); setNotice(""); setWhole(false); setZoom(1); setTab("plan"); }
  async function send(body: Record<string, unknown>, success: string): Promise<boolean> {
    if (busy.current) return false;
    busy.current = true; setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/projects/${projectId}/assisted-review`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok || !data.plan) throw new Error(data.error === "QUESTION_UNKNOWN" ? "Ce point vient de changer. Rechargez la page." : "La correction n'a pas été enregistrée.");
      onResolved(data.plan); setSelected(0); setAnswer(null); setNotice(success); setWhole(false); setZoom(1);
      return true;
    } catch (problem) { setError(problem instanceof Error ? problem.message : "La correction n'a pas été enregistrée."); return false; }
    finally { busy.current = false; setSaving(false); }
  }
  function choosePoint(point: Coordinate) {
    if (saving || to) return;
    if (!from) { setFrom(point); setHover(point); return; }
    if (Math.hypot(point.x - from.x, point.y - from.y) < MIN_ADDED_WALL_LENGTH_M) { setError("Ce mur est trop court. Cliquez les deux extrémités du mur à ajouter."); return; }
    setTo(point); setError("");
  }
  const length = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : null;
  const number = (value: number) => value.toLocaleString(ui.formatLocale, { maximumFractionDigits: 2 });
  return createPortal(<dialog ref={dialog} className="guided-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); if (!busy.current) onClose(); }}>
    <header className="guided-header"><div><span className="guided-eyebrow">{ui("ATELIER DU PLAN")}</span><h2 id={titleId}>{ui("Votre plan, plus clair.")}</h2><p>{ui("Repérez un élément, choisissez ce qu’il représente, puis confirmez.")}</p></div><button type="button" className="gr-button gr-quiet" disabled={saving} onClick={onClose}><Icon name="arrow-left" size={17} />{ui("Retour à la 3D")}</button></header>
    <div className="guided-progress" aria-label={ui("Étapes de la vérification")}><span><b>1</b>{ui("Repérer")}</span><span className={!answer && !to ? "is-active" : ""}><b>2</b>{ui(drawing ? "Tracer" : "Choisir")}</span><span className={answer || to ? "is-active" : ""}><b>3</b>{ui("Confirmer")}</span><small>{ui("{0} points à examiner", total)}</small></div>
    <div className="guided-body">
      <div className="guided-visual">
        <div className="guided-tabs" aria-label={ui("Support de vérification")}><button type="button" aria-pressed={tab === "plan"} onClick={() => setTab("plan")}><Icon name="plan" size={17} />{ui("Plan repéré")}</button><button type="button" aria-pressed={tab === "original"} onClick={() => setTab("original")}><Icon name="photo" size={17} />{ui("Document original")}</button></div>
        {tab === "original" ? <OriginalDocument projectId={projectId} /> : <>
          <div className="guided-view-tools"><span>{level?.name ?? ui("Vue du plan")}</span><button type="button" className="gr-button gr-quiet" disabled={drawing || !current} onClick={() => { setWhole(value => !value); setZoom(1); }}>{ui(whole ? "Revenir au point" : "Voir l’ensemble")}</button><div><button type="button" className="gr-square" aria-label={ui("Dézoomer le plan")} disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))}>−</button><output aria-live="polite">{zoom * 100} %</output><button type="button" className="gr-square" aria-label={ui("Zoomer le plan")} disabled={zoom >= 4} onClick={() => setZoom(value => Math.min(4, value + .5))}>+</button></div></div>
          <div className="guided-plan-scroll" tabIndex={0} aria-label={ui("Plan repéré : zone de défilement")}><div style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}><AssistedReviewPlan plan={plan} question={current} whole={whole || !current} drawing={drawing} start={from} end={to ?? hover} onPoint={choosePoint} onHover={point => { if (from && !to && !saving) setHover(point); }} /></div></div>
          <div className="guided-legend"><span><i />{ui("Murs reconstruits")}</span><span><i className="is-target" />{ui(drawing ? "Votre tracé provisoire" : "Élément à vérifier")}</span></div>
          <p className="guided-caption">{ui(drawing ? "Placez deux points sur le plan. Rien n’est ajouté avant votre confirmation." : "L’orange vous montre où regarder. Consultez le document original pour identifier cet élément.")}</p>
        </>}
      </div>
      <section className="guided-decision" aria-label={ui(drawing ? "Tracer un mur" : "Choisir une réponse")} aria-busy={saving}>
        {drawing ? <>
          <span className="guided-kicker"><Icon name="plus" size={16} />{ui("AJOUT MANUEL")}</span><h3>{ui("Dessinez le mur manquant.")}</h3>
          <ol className="guided-draw-steps"><li className={from ? "is-done" : "is-active"}>{ui("Cliquez le départ du mur.")}</li><li className={to ? "is-done" : from ? "is-active" : ""}>{ui("Cliquez son arrivée.")}</li><li className={to ? "is-active" : ""}>{ui("Vérifiez le tracé orange et confirmez.")}</li></ol>
          {level && <p>{ui("Le mur sera ajouté au niveau {0}.", level.name)}</p>}
          {length !== null && <div className="guided-length"><span>{ui("Longueur du tracé")}</span><strong>{number(length)} {plan.unit}</strong></div>}
          <p className="guided-caption">{ui("Le tracé reprend l’épaisseur et la hauteur du plan existant. Vous pourrez annuler l’ajout.")}</p>
          <button type="button" className="gr-button gr-primary" data-action="confirm-wall" disabled={!from || !to || saving} onClick={async () => { if (await send({ action: "add-wall", start: from, end: to }, "Mur ajouté. La maquette a été mise à jour.")) { resetDraft(); setDrawing(false); } }}><Icon name="check" size={18} />{ui(saving ? "Enregistrement…" : "Ajouter ce mur")}</button>
          <div className="guided-draft-actions"><button type="button" className="gr-button gr-quiet" disabled={!from || saving} onClick={resetDraft}>{ui("Recommencer le tracé")}</button><button type="button" className="gr-button gr-quiet" data-action="cancel-wall" disabled={saving} onClick={() => { resetDraft(); setDrawing(false); setWhole(false); }}>{ui("Annuler le tracé")}</button></div>
        </> : current ? <>
          <div className="guided-question-nav"><span className="guided-kicker">{ui("POINT {0} / {1}", Math.min(selected, questions.length - 1) + 1, questions.length)}</span><div><button type="button" className="gr-square" aria-label={ui("Point précédent")} disabled={selected === 0 || saving} onClick={() => changeQuestion(selected - 1)}><Icon name="arrow-left" size={16} /></button><button type="button" className="gr-square" aria-label={ui("Point suivant")} disabled={selected >= questions.length - 1 || saving} onClick={() => changeQuestion(selected + 1)}><Icon name="arrow-right" size={16} /></button></div></div>
          <h3 data-field="assisted-question">{ui(current.label)}</h3><p>{ui("Choisissez ce que vous voyez au même endroit sur le document.")}</p>
          <div className="guided-choices" data-field="assisted-answers">{ASSISTED_ANSWERS[current.kind].map(value => <button type="button" key={value} className="guided-choice" data-answer={value} aria-pressed={answer === value} disabled={saving} onClick={() => { setAnswer(value); setError(""); setNotice(""); }}><span className="guided-choice-icon"><Icon name={ANSWER_ICON[value]} size={22} /></span><span><strong>{ui(ASSISTED_ANSWER_LABELS[value])}</strong><small>{ui(ANSWER_HELP[value])}</small></span><span className="guided-choice-check">{answer === value && <Icon name="check" size={15} />}</span></button>)}</div>
          {current.heightUndocumented && <div className="guided-dimension-note" data-field="assisted-height-undocumented"><Icon name="help" size={17} /><p>{ui("La hauteur manque dans la lecture du plan.")}{answer === "door" ? <> {ui("En confirmant, vous autorisez une hauteur d’aperçu de 2,04 m. Cette valeur n’est pas une cote du document.")}</> : answer === "window" ? <> {ui("En confirmant, vous autorisez une hauteur d’aperçu de 1,20 m et une allège de {0} m. Les valeurs d’aperçu restent à vérifier.", number(targetOpening?.elevationZ ?? .9))}</> : <> {ui("Le choix Porte ou Fenêtre vous indiquera les dimensions d’aperçu avant confirmation.")}</>}</p></div>}
          <button type="button" className="gr-button gr-primary" data-action="confirm-answer" disabled={!answer || saving} onClick={() => { if (answer) void send({ questionId: current.id, answer }, answer === "unknown" ? "Incertitude enregistrée. La géométrie reste inchangée." : "Réponse enregistrée. La maquette a été mise à jour."); }}><Icon name="check" size={18} />{ui(saving ? "Enregistrement…" : "Confirmer et continuer")}</button>
          <p className="guided-caption">{ui("Votre réponse est enregistrée dans le projet. Une erreur ? Annulez la dernière correction.")}</p>
          {total > questions.length && <p className="guided-caption">{ui("Les {0} points prioritaires sont affichés. Les suivants apparaîtront au fil des réponses.", questions.length)}</p>}
        </> : <div className="guided-complete"><Icon name="check" size={32} /><h3>{ui("Vous avez parcouru les points proposés.")}</h3><p>{ui("Les réponses sont enregistrées. Cela ne valide pas à lui seul l’ensemble du projet.")}</p>{unresolved > 0 && <p>{ui("{0} réponses restent incertaines.", unresolved)}</p>}<button type="button" className="gr-button gr-primary" onClick={onClose}>{ui("Retrouver ma 3D")}</button></div>}
        <div aria-live="polite" role="status" className="guided-feedback">{notice && <><Icon name="check" size={17} />{ui(notice)}</>}</div>
        {error && <p className="guided-error" role="alert">{ui(error)} {ui("Votre sélection est conservée. Réessayez.")}</p>}
      </section>
    </div>
    <div className="guided-secondary">
      <details className="guided-notes"><summary><Icon name="tools" size={17} />{ui("Un mur, une porte ou une fenêtre manque ?")}</summary><p>{ui("Pour un mur absent, tracez ses deux extrémités sur le plan. Pour ajouter une porte ou une fenêtre, ouvrez Structure, sélectionnez son mur dans la 3D, puis choisissez l’ouverture.")}</p><div className="guided-extra-actions"><button type="button" className="gr-button gr-secondary" data-action="add-wall" disabled={saving || drawing} onClick={beginDrawing}><Icon name="plus" size={17} />{ui("Tracer un mur")}</button>{onOpenStructure && <button type="button" className="gr-button gr-secondary" disabled={saving} onClick={() => { onClose(); onOpenStructure(); }}><Icon name="structure" size={17} />{ui("Ajouter une porte ou une fenêtre")}</button>}</div></details>
      <SpaceNotes plan={plan} />
    </div>
    <footer className="guided-footer"><span>{ui("{0} réponses enregistrées", decisions.length)}{unresolved > 0 && <> · {ui("{0} incertaines", unresolved)}</>}</span><button type="button" className="gr-button gr-quiet" data-action="undo" disabled={!decisions.length || saving || drawing} onClick={() => void send({ action: "undo" }, "Dernière correction annulée.")}><Icon name="undo" size={17} />{ui("Annuler la dernière correction")}</button></footer>
  </dialog>, document.body);
}

export function AssistedReviewPanel({ plan, projectId, onResolved, onOpenStructure }: {
  plan: ProjectPlan; projectId: string; onResolved: (plan: ProjectPlan) => void; onOpenStructure?: () => void;
}) {
  const ui = useTranslations(), [open, setOpen] = useState(false);
  const decisions = useMemo(() => storedDecisions(plan), [plan]);
  const questions = useMemo(() => remainingQuestions(plan, decisions), [plan, decisions]);
  if (!open && !questions.length && !decisions.length && !plan.documentedSpaceGaps?.length && !plan.documentedSpaces?.some(space => !space.represented)) return null;
  return <section className="guided-launcher" aria-label={ui("Corrections du plan")} data-field="assisted-review">
    <div className="guided-launcher-heading"><span><Icon name="plan" size={22} /></span><div><small>{ui("VOTRE PLAN, PAS À PAS")}</small><h3>{ui("On vérifie ensemble ?")}</h3></div></div>
    <p>{ui("Un grand plan, un point à la fois. Identifiez les murs, portes et fenêtres en quelques gestes.")}</p>
    <div className="guided-launcher-stats"><span><b>{questions.length}</b>{ui("à examiner")}</span><span><b>{decisions.length}</b>{ui("réponses enregistrées")}</span></div>
    <button type="button" className="gr-button gr-primary" data-field="assisted-open" onClick={() => setOpen(true)}>{ui("Ouvrir l’atelier du plan")}<Icon name="arrow-right" size={18} /></button>
    <small className="guided-launcher-footnote">{ui("Vous gardez la main. Chaque correction peut être annulée.")}</small>
    {open && <ReviewWorkshop plan={plan} projectId={projectId} onResolved={onResolved} onClose={() => setOpen(false)} onOpenStructure={onOpenStructure} />}
  </section>;
}
