"use client";
import { ELEMENT_STATUS_LABELS, type BuildingReconstruction, type ElementStatus, type StatusCount } from "@/lib/building/building-model";
import { FIDELITY_MISMATCH_MESSAGE } from "@/lib/plan-import/source-fidelity";

// CE QUI VIENT DU PLAN, CE QUI A ÉTÉ DÉDUIT, CE QUI RESTE À CONFIRMER.
//
// La reconstruction complète ce que le document ne dit pas — hauteurs de fenêtres, dalles,
// couverture — et le marque. Ce panneau rend cette distinction visible, et dit en clair quand le
// bâtiment n'a pas passé ses contrôles : un import incomplet n'est jamais présenté comme réussi.

const ORDER: ElementStatus[] = ["documented", "inferred", "needs_confirmation", "unresolved"];

const sum = (counts: StatusCount[]): StatusCount => counts.reduce<StatusCount>((total, count) => ({
  documented: total.documented + count.documented, inferred: total.inferred + count.inferred,
  needs_confirmation: total.needs_confirmation + count.needs_confirmation, unresolved: total.unresolved + count.unresolved,
}), { documented: 0, inferred: 0, needs_confirmation: 0, unresolved: 0 });

const roofLabel = (building: BuildingReconstruction): string => {
  const kinds = new Set(building.roof.map((entry) => entry.kind));
  if (kinds.has("documented")) return "toiture cotée par le dossier";
  if (kinds.has("inferred-cover")) return kinds.has("open-terrace") ? "couverture déduite et terrasse" : "couverture neutre déduite";
  if (kinds.has("open-terrace")) return "terrasse accessible";
  return "aucune couverture";
};

export function BuildingReconstructionPanel({ building, pro = false, hideEntries = false }: { building?: BuildingReconstruction | null; pro?: boolean; hideEntries?: boolean }) {
  if (!building) return <p className="panel-hint" data-section="building-reconstruction">Ce plan n’a pas encore été reconstruit en bâtiment : relancez « Créer mon bâtiment 3D ».</p>;
  const totals = sum([building.statuses.walls, building.statuses.openings, building.statuses.slabs, building.statuses.roof]);
  const problems = building.validation.checks.filter((check) => check.status !== "pass");
  // Un bâtiment cohérent mais qui ne suit pas son plan image n'est ni « contrôlé » ni « incomplet » :
  // il est à confirmer, et c'est ce qui est dit.
  const unfaithful = building.validation.checks.some((check) => check.id === "source-fidelity" && check.status === "fail");
  const walls = building.statuses.walls;
  const wallCount = ORDER.reduce((total, status) => total + walls[status], 0);
  return <section data-section="building-reconstruction" data-valid={building.validation.ok ? "true" : "false"}>
    <p className="side-label">{unfaithful ? FIDELITY_MISMATCH_MESSAGE : !building.validation.ok ? "Maison à vérifier" : building.validation.incomplete || building.validation.sourceCorrespondence === 'unverified' ? "Maison à compléter" : "Géométrie contrôlée"}</p>
    <dl className="panel-hint" data-field="building-contracts">
      <dt>Géométrie construisible</dt><dd>{building.validation.geometryConstructible ? 'Oui' : 'À corriger'}</dd>
      <dt>Correspondance au plan</dt><dd>{building.validation.sourceCorrespondence === 'supported' ? 'Appuyée par les preuves disponibles' : building.validation.sourceCorrespondence === 'user_confirmed' ? 'Confirmée par vous' : building.validation.sourceCorrespondence === 'mismatch' ? 'Écart avec le dessin' : 'À vérifier'}</dd>
      <dt>Éléments à compléter</dt><dd>{building.validation.incomplete ?? building.unresolved.length}</dd>
    </dl>
    <p className="panel-hint">
      {wallCount} mur{wallCount > 1 ? "s" : ""} · {building.openings.cut} ouverture{building.openings.cut > 1 ? "s" : ""} percée{building.openings.cut > 1 ? "s" : ""} · {building.slabs.length} dalle{building.slabs.length > 1 ? "s" : ""} · {roofLabel(building)}.
    </p>
    <p className="panel-hint" data-field="reconstruction-statuses">
      {ORDER.filter((status) => totals[status] > 0).map((status) => `${ELEMENT_STATUS_LABELS[status]} : ${totals[status]}`).join(" · ")}
    </p>
    {problems.map((check) => <div className="source-issue" key={check.id} data-check={check.id} data-check-status={check.status}>
      <strong>{check.status === "fail" ? "À corriger" : "À vérifier"} — {check.label}</strong>
      <p>{check.measured}</p>
    </div>)}
    {!hideEntries && building.unresolved.length > 0 && <details>
      <summary>Éléments à confirmer ou non intégrés ({building.unresolved.length})</summary>
      <ul>{building.unresolved.map((entry) => <li key={`${entry.kind}:${entry.id}`} data-unresolved={entry.kind}>{ELEMENT_STATUS_LABELS[entry.status]} — {entry.reason}</li>)}</ul>
    </details>}
    {pro && <details>
      <summary>Étapes de la reconstruction</summary>
      <ol>{building.stages.map((stage) => <li key={stage.stage}><strong>{stage.label}</strong> — {stage.summary}</li>)}</ol>
      <ul>{building.validation.checks.map((check) => <li key={check.id} data-check-status={check.status}>{check.status === "pass" ? "✓" : check.status === "warn" ? "!" : "✗"} {check.label} — {check.measured}</li>)}</ul>
    </details>}
  </section>;
}
