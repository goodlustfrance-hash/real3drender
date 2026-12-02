"use client";
import { OpeningDimensionsForm } from "./OpeningDimensionsForm";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { ArchitecturalCompletenessPanel, SimpleCompletenessSummary } from "./ArchitecturalCompletenessPanel";
import { BuildingReconstructionPanel } from "./BuildingReconstructionPanel";
import type { BoundaryOverride, ExteriorTransformOverride, FurnitureTransformOverride, OpeningTransformOverride, ResolvedEntity, RoofDefinition, WallTransformOverride } from "@/lib/3d/types";
import type { Coordinate, PlanReliability, PlanUnit, StairMeasureStatus } from "@/types";
import { ReconstructionAlert } from "@/components/projects/ReconstructionAlert";
import { TYPE_LABEL, buildEntityPanelView, type SceneEditMode } from "@/lib/3d/entity-panel-view";
import { nudgeOnScreen, rotateBy, type NudgeDirection } from "@/lib/3d/simple-edit-actions";
import { convertUnit } from "@/lib/3d/coordinates";
import { moveWallTo, rotateWallTo, wallCenter } from "@/lib/3d/wall-placement";
import wallStyles from "./WallEditing.module.css";
import { findMaterialDefinition } from "@/lib/3d/material-catalog";
import { findExteriorKind, surfaceArea } from "@/lib/3d/exterior-catalog";
import { SURFACE_KIND_LABEL } from "@/lib/3d/scene-surfaces";
import { certaintyGap, certaintyLabel, type PlanCertainty } from "@/lib/3d/plan-certainty";
import { coverageLabel, coverageSentence, planCoverage } from "@/lib/3d/plan-coverage";
import { englishCertaintyLabel, englishCertaintyGap, englishCoverageSentence } from "@/lib/i18n/plan-summary";

// Un materialId inconnu (matériau retiré du catalogue, document corrompu) retombe sur "Non défini"
// plutôt que d'afficher un identifiant technique brut — même principe de repli sûr que côté rendu
// (voir WallMesh.tsx, customMaterial).
function materialName(materialId: string | undefined): string { if (!materialId) return "Non défini"; return findMaterialDefinition(materialId)?.name ?? "Non défini"; }

export interface FurnitureEditingApi { /** Direction du regard dans le plan (x = X monde, y = Z monde) : les flèches « Déplacer » suivent l'écran. */ viewForward?: () => { x: number; y: number } | null; onTransform: (patch: FurnitureTransformOverride) => void; onReset: () => void; onDelete: () => void; onVariantChange: (variantId: string | null) => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; rejected: string | null; invalidatedNodes: number | null; }
export interface OpeningEditingApi { onTransform: (patch: OpeningTransformOverride) => void; onReset: () => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; rejected: string | null; invalidatedNodes: number | null; }
export interface WallEditingApi { connections?: import("@/lib/3d/wall-connections").WallConnection[]; onPlace?: () => void; onTransform: (patch: WallTransformOverride) => void; onReset: () => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; rejected: string | null; invalidatedNodes: number | null; }
/** Édition de la CLÔTURE : strictement ce que le dossier ne dit pas. Le tracé, l'épaisseur et les
 *  ouvertures sont des MESURES du plan de masse — ils ne s'éditent pas ici. */
export interface BoundaryEditingApi { onChange: (patch: BoundaryOverride) => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; rejected: string | null; invalidatedNodes: number | null; hidden: boolean }
export interface RoofEditingApi { onChange: (patch: Partial<RoofDefinition>) => void; onDelete: () => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; rejected: string | null; invalidatedNodes: number | null; }
export interface ExteriorEditingApi { onTransform: (patch: ExteriorTransformOverride) => void; onDelete: () => void; onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean; rejected: string | null; invalidatedNodes: number | null; }

const format = (value: number) => String(Number(value.toFixed(4)));

/** Saisie clavier précise, sans slider. La valeur n'est validée qu'au blur ou sur Entrée :
 *  une frappe intermédiaire ne crée pas d'entrée d'historique. La clé force le remontage
 *  lorsque la valeur committée change depuis l'extérieur (annuler / refaire / réinitialiser).
 *  `value` peut être absente (ex. épaisseur de mur inconnue) : l'entrée démarre alors vide plutôt
 *  que d'afficher une valeur inventée. Partagée par le Mode Simple et le Mode Pro : un champ
 *  numérique reste un champ numérique dans les deux modes, seuls le libellé, le regroupement des
 *  champs et les données annexes (rows techniques, jargon moteur) diffèrent. */
function NumberField({ id, label, value, step, suffix, min, max, onCommit }: { id: string; label: string; value: number | undefined; step: number; suffix?: string; min?: number; max?: number; onCommit: (value: number) => void }) {
  const ui = useTranslations();

  const commit = (raw: string) => { const parsed = Number(raw); if (raw.trim() !== "" && Number.isFinite(parsed) && parsed !== value) onCommit(parsed); };
  return <label className="edit-field">
    <span>{ui(suffix ? `${label} (${suffix})` : label)}</span>
    <input key={`${id}:${value === undefined ? "inconnue" : format(value)}`} type="number" step={step} min={min} max={max} defaultValue={value === undefined ? "" : format(value)} placeholder={ui(value === undefined ? "Inconnue" : undefined)} onBlur={(event) => commit(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); (event.target as HTMLInputElement).blur(); } }} aria-label={ui(label)} />
  </label>;
}

function HistoryActions({ editing, onReset }: { editing: { onUndo: () => void; onRedo: () => void; canUndo: boolean; canRedo: boolean }; onReset: () => void }) {
  const ui = useTranslations();

  return <div className="edit-actions">
    <button type="button" onClick={onReset}>{ui("Réinitialiser")}</button>
    <button type="button" onClick={editing.onUndo} disabled={!editing.canUndo}>{ui("Annuler")}</button>
    <button type="button" onClick={editing.onRedo} disabled={!editing.canRedo}>{ui("Refaire")}</button>
  </div>;
}

function RejectedNotice({ reason }: { reason: string | null }) {
  const ui = useTranslations();

  if (!reason) return null;
  return <p className="edit-rejected" role="status">{ui("Modification refusée : ")}{ui(reason)}</p>;
}

// VariantPicker (Phase 4 — Asset & Material Foundation), partagé par le Mode Simple et le Mode
// Pro : n'affiche des boutons réels que si l'asset résolu porte de vraies variantes
// (entity.availableVariants, voir furniture-catalog.ts) — sinon un bouton désactivé honnête,
// jamais une variante simulée. `entity.variant` est déjà l'override effectif (voir selection.ts).
function VariantPicker({ entity, editing }: { entity: ResolvedEntity; editing: FurnitureEditingApi }) {
  const ui = useTranslations();

  const variants = entity.availableVariants;
  if (!variants || variants.length === 0) return null;
  return <label className="edit-field"><span>{ui("Variantes du fabricant")}</span>
    <div className="edit-actions">
      {variants.map((variant) => <button key={variant.id} type="button" className={variant.id === entity.variant ? "is-selected" : undefined} aria-pressed={variant.id === entity.variant} onClick={() => editing.onVariantChange(variant.id)} style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {variant.baseColor && <span aria-hidden="true" style={{ display: "inline-block", width: 14, height: 14, borderRadius: "50%", background: variant.baseColor, border: "1px solid var(--line)" }} />}
        {variant.name}
      </button>)}
    </div>
  </label>;
}

// --- Mode Pro : édition numérique complète, déjà fiable, inchangée. ---

function FurnitureEditor({ entity, editing }: { entity: ResolvedEntity; editing: FurnitureEditingApi }) {
  const ui = useTranslations();

  const position = entity.position;
  const scale = entity.scale;
  if (!position || !scale || entity.rotationZ === undefined) return null;
  return <section className="entity-edit" aria-label={ui("Édition du mobilier")}>
    <p className="eyebrow">{ui("Édition")}</p>
    <div className="edit-grid">
      <NumberField id={`${entity.entityId}:px`} label={ui("Position X")} value={position.x} step={0.1} suffix={entity.unit} onCommit={(x) => editing.onTransform({ position: { x, y: position.y } })} />
      <NumberField id={`${entity.entityId}:py`} label={ui("Position Y")} value={position.y} step={0.1} suffix={entity.unit} onCommit={(y) => editing.onTransform({ position: { x: position.x, y } })} />
      <NumberField id={`${entity.entityId}:elevation`} label={ui("Hauteur de pose")} value={entity.elevationZ ?? 0} step={0.05} suffix={entity.unit} onCommit={elevationZ => editing.onTransform({elevationZ})} />
      <NumberField id={`${entity.entityId}:rot`} label={ui("Rotation")} value={entity.rotationZ * 180 / Math.PI} step={5} suffix="°" onCommit={(degrees) => editing.onTransform({ rotationZ: degrees * Math.PI / 180 })} />
      {entity.nominalDimensions && <>
        <NumberField id={`${entity.entityId}:width`} label={ui("Largeur du meuble")} value={entity.nominalDimensions.width * scale.x} step={.01} suffix="m" onCommit={value=>editing.onTransform({scale:{...scale,x:value/entity.nominalDimensions!.width}})}/>
        <NumberField id={`${entity.entityId}:depth`} label={ui("Profondeur du meuble")} value={entity.nominalDimensions.depth * scale.y} step={.01} suffix="m" onCommit={value=>editing.onTransform({scale:{...scale,y:value/entity.nominalDimensions!.depth}})}/>
        <NumberField id={`${entity.entityId}:height`} label={ui("Hauteur du meuble")} value={entity.nominalDimensions.height * scale.z} step={.01} suffix="m" onCommit={value=>editing.onTransform({scale:{...scale,z:value/entity.nominalDimensions!.height}})}/>
      </>}
      <NumberField id={`${entity.entityId}:sx`} label={ui("Échelle X")} value={scale.x} step={0.1} onCommit={(x) => editing.onTransform({ scale: { ...scale, x } })} />
      <NumberField id={`${entity.entityId}:sy`} label={ui("Échelle Y")} value={scale.y} step={0.1} onCommit={(y) => editing.onTransform({ scale: { ...scale, y } })} />
      <NumberField id={`${entity.entityId}:sz`} label={ui("Échelle Z")} value={scale.z} step={0.1} onCommit={(z) => editing.onTransform({ scale: { ...scale, z } })} />
    </div>
    <p className="edit-hint">{ui("Position Y est la coordonnée sur le plan. La hauteur de pose est mesurée au-dessus du sol du niveau actif.")}</p>
    <VariantPicker entity={entity} editing={editing} />
    <div className="edit-actions"><button type="button" onClick={editing.onDelete}>{ui("Supprimer")}</button></div>
    <HistoryActions editing={editing} onReset={editing.onReset} />
    <RejectedNotice reason={editing.rejected} />
    {editing.invalidatedNodes !== null && <p className="edit-invalidation">{ui("Dernière modification · ")}{editing.invalidatedNodes} {ui(" nœud")}{ui(editing.invalidatedNodes > 1 ? "s" : "")} {ui(" recalculé")}{ui(editing.invalidatedNodes > 1 ? "s" : "")}</p>}
  </section>;
}

/** Édite positionOnWall/largeur/hauteur/élévation d'une porte ou fenêtre. Les murs restent
 *  totalement non éditables à cette étape : aucun champ de position/épaisseur de mur ici. */
function OpeningEditor({ entity, editing, hostHeight }: { entity: ResolvedEntity; editing: OpeningEditingApi; hostHeight?: number }) {
  const ui = useTranslations();

  const { positionOnWall, width, height, elevationZ } = entity;
  if (positionOnWall === undefined || width === undefined || height === undefined || elevationZ === undefined) return null;
  return <section className="entity-edit" aria-label={ui("Édition de l'ouverture")}>
    <p className="eyebrow">{ui("Édition")}</p>
    <div className="edit-grid">
      <NumberField id={`${entity.entityId}:pos`} label={ui("Position sur le mur")} value={positionOnWall} step={0.01} onCommit={(value) => editing.onTransform({ positionOnWall: value })} />
    </div>
    <OpeningDimensionsForm key={`${entity.entityId}:${width}:${height}:${elevationZ}:${hostHeight}`} entity={entity} hostHeight={hostHeight} onApply={editing.onTransform} />
    <p className="edit-hint">{ui(entity.provenance?.source === "user" && !entity.joinery ? "Menuiserie générique de conception, ajustée au percement. " : "")}{ui("Position sur le mur comprise entre 0 et 1. L'ouverture doit rester entièrement contenue dans son mur hôte, sans chevaucher une autre ouverture.")}</p>
    <HistoryActions editing={editing} onReset={editing.onReset} />
    <RejectedNotice reason={editing.rejected} />
    {editing.invalidatedNodes !== null && <p className="edit-invalidation">{ui("Dernière modification · ")}{editing.invalidatedNodes} {ui(" nœud")}{ui(editing.invalidatedNodes > 1 ? "s" : "")} {ui(" recalculé")}{ui(editing.invalidatedNodes > 1 ? "s" : "")}</p>}
  </section>;
}

/** Édite baseElevationZ/épaisseur/hauteur d'un mur. `start`/`end` n'apparaissent jamais ici :
 *  aucun champ ne permet de les modifier, la topologie du mur reste immuable. */
/** Nouvelle extrémité obtenue en changeant la LONGUEUR d'un mur : l'extrémité de départ et la
 *  direction sont conservées, seule la distance change — c'est ce qu'attend quelqu'un qui tape
 *  « 4 m » dans le champ Longueur, plutôt qu'un mur qui pivoterait. Renvoie `null` si la direction
 *  n'est pas exploitable (mur de longueur nulle, coordonnées manquantes). */
function endpointForLength(entity: ResolvedEntity, nextLength: number): Coordinate | null {
  const { start, end } = entity;
  if (!start || !end || !Number.isFinite(nextLength) || nextLength <= 0) return null;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const current = Math.hypot(dx, dy);
  if (current === 0) return null;
  return { x: start.x + (dx / current) * nextLength, y: start.y + (dy / current) * nextLength };
}

/** The everyday wall controls stay ahead of materials in both Simple and Pro modes. */
function WallEditor({ entity, editing, heightEstimateLabel, thicknessEstimateLabel }: { entity: ResolvedEntity; editing: WallEditingApi; advanced: boolean; heightEstimateLabel: string | null; thicknessEstimateLabel: string | null }) {
  const ui = useTranslations();
  const { start, end, unit } = entity;
  if (!start || !end) return null;
  const segment = { start, end }, center = wallCenter(segment);
  const step = convertUnit(.01, "m", unit);
  return <section className={wallStyles.editor} aria-label={ui("Dimensions et position du mur")}>
    <h4>{ui("Mon mur, à la bonne place")}</h4>
    <p>{ui("Ajustez les mesures. Le mur et ses ouvertures se mettent à jour dans la 3D.")}</p>
    {editing.onPlace && <button type="button" className="button button-primary" onClick={editing.onPlace}>{ui("Déplacer dans la vue")}</button>}
    <div className="edit-grid">
      <NumberField id={`${entity.entityId}:length`} label={ui("Longueur")} value={entity.length} step={step} min={convertUnit(.2, "m", unit)} suffix={unit} onCommit={value => { const end = endpointForLength(entity, value); if (end) editing.onTransform({ end }); }} />
      <NumberField id={`${entity.entityId}:height`} label={ui("Hauteur")} value={entity.height} step={step} min={step} suffix={unit} onCommit={height => editing.onTransform({ height })} />
      <NumberField id={`${entity.entityId}:thickness`} label={ui("Épaisseur")} value={entity.thickness} step={step} min={step} suffix={unit} onCommit={thickness => editing.onTransform({ thickness })} />
      <NumberField id={`${entity.entityId}:angle`} label={ui("Orientation")} value={Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI} step={1} suffix="°" onCommit={degrees => editing.onTransform(rotateWallTo(segment, degrees))} />
    </div>
    {!!editing.connections?.length && <div className={wallStyles.connections}><strong>{ui("Fermer un espace entre murs")}</strong><p>{ui("Prolongez ce mur jusqu’au mur voisin, sans changer sa direction. Repérez A et B sur la 3D.")}</p>{editing.connections.map(connection => <button type="button" key={connection.end} onClick={() => editing.onTransform({[connection.end]: connection.point})}>{ui("Raccorder ")}{connection.end === 'start' ? 'A' : 'B'} · +{new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(connection.distanceCm)}{ui(" cm")}</button>)}</div>}
    {heightEstimateLabel && <p>{ui(heightEstimateLabel)}</p>}
    {thicknessEstimateLabel && <p>{ui(thicknessEstimateLabel)}</p>}
    <details>
      <summary>{ui("Position précise et hauteur de pose")}</summary>
      <div className="edit-grid">
        <NumberField id={`${entity.entityId}:cx`} label={ui("Centre X")} value={center.x} step={step} suffix={unit} onCommit={x => editing.onTransform(moveWallTo(segment, { x, y: center.y }))} />
        <NumberField id={`${entity.entityId}:cy`} label={ui("Centre Y")} value={center.y} step={step} suffix={unit} onCommit={y => editing.onTransform(moveWallTo(segment, { x: center.x, y }))} />
        <NumberField id={`${entity.entityId}:base`} label={ui("Hauteur de pose")} value={entity.baseElevationZ} step={step} suffix={unit} onCommit={baseElevationZ => editing.onTransform({ baseElevationZ })} />
      </div>
      <p>{ui("0 = sol du niveau. Une valeur négative descend le mur. L’orientation tourne autour du centre ; la longueur se règle depuis le point de départ.")}</p>
    </details>
    <details>
      <summary>{ui("Ajuster les deux bouts · A et B")}</summary>
      <div className="edit-grid">
        <NumberField id={`${entity.entityId}:sx`} label={ui("Départ X")} value={start.x} step={step} suffix={unit} onCommit={x => editing.onTransform({ start: { x, y: start.y } })} />
        <NumberField id={`${entity.entityId}:sy`} label={ui("Départ Y")} value={start.y} step={step} suffix={unit} onCommit={y => editing.onTransform({ start: { x: start.x, y } })} />
        <NumberField id={`${entity.entityId}:ex`} label={ui("Arrivée X")} value={end.x} step={step} suffix={unit} onCommit={x => editing.onTransform({ end: { x, y: end.y } })} />
        <NumberField id={`${entity.entityId}:ey`} label={ui("Arrivée Y")} value={end.y} step={step} suffix={unit} onCommit={y => editing.onTransform({ end: { x: end.x, y } })} />
      </div>
    </details>
    <p>{ui("Une modification qui ne laisse plus la place à une porte ou une fenêtre est refusée.")}</p>
    <HistoryActions editing={editing} onReset={editing.onReset} />
    <RejectedNotice reason={editing.rejected} />
  </section>;
}

// --- Toiture et extérieur (étape "AUTHORING 3D", points 1 et 2) : mêmes conventions que les
// éditeurs ci-dessus (champs numériques validés au blur, historique partagé, refus affiché).

function BoundaryEditor({ entity, editing }: { entity: ResolvedEntity; editing: BoundaryEditingApi }) {
  const ui = useTranslations();

  const boundary = entity.boundary;
  if (!boundary) return null;
  const documented = boundary.heightStatus === "documented" && boundary.height !== null;
  const shown = boundary.height ?? boundary.previewHeight;
  return <div className="entity-panel-editor">
    <dl className="entity-panel-rows">
      <div className="entity-panel-row"><dt>{ui("Tracé")}</dt><dd>{boundary.runs.length} {ui(" tronçons · ")}{ui(boundary.totalLength.toFixed(2))} {ui(" m bâtis")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Épaisseur")}</dt><dd>{ui(boundary.thickness.toFixed(2))} {ui(" m — mesurée sur la double ligne du plan")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Source")}</dt><dd>{ui(boundary.sourceDocument)} · p.{boundary.page}</dd></div>
    </dl>
    {/* LE POINT DUR DU TICKET : aucune hauteur n'est écrite dans le dossier. On le DIT, et on rend
        la valeur saisissable — plutôt que d'afficher une hauteur d'usage comme si elle avait été
        lue sur un plan. */}
    {!documented && <p className="panel-hint" data-field="boundary-height-unknown">
      {ui("Hauteur de clôture à confirmer — aucune hauteur n’est écrite dans le dossier. Les ")}{ui(shown.toFixed(2))} {ui(" m affichés sont un aperçu provisoire, pas une mesure.")}</p>}
    {documented && <p className="panel-hint" data-field="boundary-height-source">{ui("Hauteur lue dans le dossier : ")}{ui(boundary.height?.toFixed(2))} m — {ui(boundary.heightSource)}</p>}
    <NumberField id="boundary:height" label={ui(documented ? "Hauteur" : "Hauteur (à renseigner)")} value={shown} step={0.1} min={0.3} suffix="m" onCommit={(heightM) => editing.onChange({ heightM })} />
    <label className="entity-panel-toggle">
      <input type="checkbox" checked={!editing.hidden} onChange={(event) => editing.onChange({ hidden: !event.target.checked })} />
      <span>{ui("Afficher la clôture")}</span>
    </label>
    {boundary.openings.length > 0 && <ul className="source-contrib" data-field="boundary-openings">
      {boundary.openings.map((opening) => <li key={opening.id}>
        {ui("Ouverture de ")}{ui(opening.width.toFixed(2))} m — {ui(opening.widthStatus === "measured" ? "largeur confirmée par une cote imprimée" : "largeur mesurée sur le dessin")}
        {ui(opening.nature === null ? " · nature à confirmer : le plan ne la nomme pas" : ` · ${opening.nature}`)}
      </li>)}
    </ul>}
  </div>;
}

function BoundaryOpeningEditor({ entity }: { entity: ResolvedEntity }) {
  const ui = useTranslations();

  const opening = entity.boundaryOpening;
  if (!opening) return null;
  return <div className="entity-panel-editor">
    <dl className="entity-panel-rows">
      <div className="entity-panel-row"><dt>{ui("Largeur")}</dt><dd>{ui(opening.width.toFixed(2))} m</dd></div>
      <div className="entity-panel-row"><dt>{ui("Relevé")}</dt><dd>{ui(opening.widthStatus === "measured" ? "vide mesuré dans le mur, confirmé par une cote imprimée" : "vide mesuré sur le dessin, sans cote imprimée")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Nature")}</dt><dd>{ui(opening.nature ?? "à confirmer")}</dd></div>
    </dl>
    {opening.nature === null && <p className="panel-hint" data-field="boundary-opening-nature">
      {ui("Le plan cote cette ouverture mais ne la nomme pas : rien n’y indique un portail plutôt qu’un portillon ou un simple passage. Elle reste un vide tant que vous ne l’avez pas qualifiée.")}</p>}
  </div>;
}

// L'ESCALIER : UNE FICHE, PAS UN ÉDITEUR (ticket « ESCALIERS ARCHITECTURAUX RÉELS », point 5 —
// « ne développe pas encore un éditeur complet d'escalier »). Chaque cote dit d'où elle vient, et
// une cote déduite ne se présente jamais comme lue : c'est exactement ce que le dossier permet
// d'affirmer, ni plus ni moins.
function StairSummary({ entity }: { entity: ResolvedEntity }) {
  const ui = useTranslations();

  const stair = entity.stair;
  if (!stair) return null;
  const metres = (value: number | undefined) => value === undefined ? "—" : `${value.toFixed(2)} m`;
  const centimetres = (value: number | undefined) => value === undefined ? "—" : `${Math.round(value * 1000) / 10} cm`;
  const source = (status: StairMeasureStatus | undefined) => status === "derived" ? " (déduite)" : status === "measured" ? " (mesurée)" : "";
  return <div className="entity-panel-editor" data-field="stair-summary">
    <dl className="entity-panel-rows">
      <div className="entity-panel-row"><dt>{ui("Relie")}</dt><dd>{ui(entity.levelName ?? stair.levelId ?? "—")} → {ui(stair.connectsToLevelId ?? "niveau d'arrivée inconnu")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Marches")}</dt><dd>{ui(stair.stepCount ?? "—")}{ui(stair.riserCount ? ui(" · {0} contremarches", stair.riserCount) : "")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Volées")}</dt><dd>{stair.flights?.length ?? 0}{ui((stair.steps ?? []).some((step) => step.kind === "winder") ? ui(" · {0} marches balancées", (stair.steps ?? []).filter((step) => step.kind === "winder").length) : "")}{ui(stair.landings?.length ? ui(" · {0} palier(s)", stair.landings.length) : "")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Hauteur franchie")}</dt><dd>{ui(metres(stair.totalRise))}{ui(source(stair.totalRiseStatus))}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Hauteur de marche")}</dt><dd>{ui(centimetres(stair.riserHeight))}{ui(source(stair.riserHeightStatus))}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Giron")}</dt><dd>{ui(centimetres(stair.tread))}{ui(source(stair.treadStatus))}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Emmarchement")}</dt><dd>{ui(metres(stair.width))}{ui(stair.printedWidth !== undefined ? ui(" · cote imprimée {0} m", stair.printedWidth.toFixed(2)) : source(stair.widthStatus))}</dd></div>
    </dl>
    {stair.incomplete === true && <p className="panel-hint" data-field="stair-incomplete">
      {ui("Escalier reconstruit partiellement — nombre exact de marches à confirmer.")}</p>}
    {(stair.warnings ?? []).length > 0 && <ul className="source-contrib" data-field="stair-warnings">
      {(stair.warnings ?? []).map((warning) => <li key={warning}>{ui(warning)}</li>)}
    </ul>}
  </div>;
}

function RoofEditor({ entity, editing }: { entity: ResolvedEntity; editing: RoofEditingApi }) {
  const ui = useTranslations();

  const roof = entity.roof;
  if (!roof) return null;
  return <section className="entity-edit" aria-label={ui("Édition de la toiture")}>
    <p className="eyebrow">{ui("Édition")}</p>
    <dl className="entity-panel-list">
      <div className="entity-panel-row"><dt>{ui("Forme")}</dt><dd>{ui(roof.kind === "flat" ? "Toit plat" : "Toit 2 pans")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Matériau")}</dt><dd>{ui(materialName(roof.materialId ?? undefined))}</dd></div>
    </dl>
    <div className="edit-grid">
      {roof.kind === "gable" && <NumberField id="roof:ridge" label={ui("Hauteur de faîtage")} value={roof.ridgeHeight} step={0.1} min={0.1} suffix="m" onCommit={(ridgeHeight) => editing.onChange({ ridgeHeight })} />}
      <NumberField id="roof:overhang" label={ui("Débord")} value={roof.overhang} step={0.05} min={0} suffix="m" onCommit={(overhang) => editing.onChange({ overhang })} />
      <NumberField id="roof:thickness" label={ui("Épaisseur")} value={roof.thickness} step={0.05} min={0.05} suffix="m" onCommit={(thickness) => editing.onChange({ thickness })} />
      <NumberField id="roof:base" label={ui("Élévation")} value={roof.baseElevationZ} step={0.1} suffix="m" onCommit={(baseElevationZ) => editing.onChange({ baseElevationZ })} />
    </div>
    <p className="edit-hint">{ui("Le matériau se choisit dans le panneau Matériaux, toiture sélectionnée.")}</p>
    <div className="edit-actions">
      <button type="button" onClick={editing.onDelete}>{ui("Retirer la toiture")}</button>
      <button type="button" onClick={editing.onUndo} disabled={!editing.canUndo}>{ui("Annuler")}</button>
      <button type="button" onClick={editing.onRedo} disabled={!editing.canRedo}>{ui("Refaire")}</button>
    </div>
    <RejectedNotice reason={editing.rejected} />
  </section>;
}

function ExteriorEditor({ entity, editing }: { entity: ResolvedEntity; editing: ExteriorEditingApi }) {
  const ui = useTranslations();

  const object = entity.exterior;
  if (!object) return null;
  const definition = findExteriorKind(object.kind);
  const setDimension = (axis: "width" | "depth" | "height") => (value: number) => editing.onTransform({ dimensions: { ...object.dimensions, [axis]: value } });
  return <section className="entity-edit" aria-label={ui("Édition de l'élément extérieur")}>
    <p className="eyebrow">{ui("Édition")}</p>
    <dl className="entity-panel-list">
      <div className="entity-panel-row"><dt>{ui("Matériau")}</dt><dd>{ui(materialName(object.materialId ?? undefined))}</dd></div>
      {surfaceArea(object) !== null && <div className="entity-panel-row"><dt>{ui("Surface")}</dt><dd>{(surfaceArea(object) ?? 0).toFixed(2).replace(".", ",")} m² · {ui("forme libre")}</dd></div>}
    </dl>
    <div className="edit-grid">
      <NumberField id={`${object.entityId}:w`} label={ui("Largeur")} value={object.dimensions.width} step={0.01} suffix="m" onCommit={setDimension("width")} />
      <NumberField id={`${object.entityId}:d`} label={ui("Longueur")} value={object.dimensions.depth} step={0.01} suffix="m" onCommit={setDimension("depth")} />
      <NumberField id={`${object.entityId}:h`} label={ui(definition?.heightLabel ?? "Hauteur")} value={object.dimensions.height} step={0.01} suffix="m" onCommit={setDimension("height")} />
    </div>
    <p className="eyebrow" style={{ marginTop: 14 }}>{ui("Position")}</p>
    <div className="edit-grid">
      <NumberField id={`${object.entityId}:x`} label="X" value={object.position.x} step={0.01} suffix={entity.unit} onCommit={(x) => editing.onTransform({ position: { x, y: object.position.y } })} />
      <NumberField id={`${object.entityId}:y`} label="Y" value={object.position.y} step={0.01} suffix={entity.unit} onCommit={(y) => editing.onTransform({ position: { x: object.position.x, y } })} />
      <NumberField id={`${object.entityId}:r`} label={ui("Rotation")} value={Math.round(object.rotationZ * 1800 / Math.PI) / 10} step={15} suffix="°" onCommit={(degrees) => editing.onTransform({ rotationZ: (degrees * Math.PI) / 180 })} />
    </div>
    {definition && <p className="edit-hint">{ui(definition.description)}</p>}
    <div className="edit-actions">
      <button type="button" onClick={editing.onDelete}>{ui("Supprimer")}</button>
      <button type="button" onClick={editing.onUndo} disabled={!editing.canUndo}>{ui("Annuler")}</button>
      <button type="button" onClick={editing.onRedo} disabled={!editing.canRedo}>{ui("Refaire")}</button>
    </div>
    <RejectedNotice reason={editing.rejected} />
  </section>;
}

// --- Mode Simple : mêmes API d'édition (onTransform/onReset/onUndo/onRedo/onDelete), présentation
// revue pour un particulier ou un vendeur — jamais d'identifiant interne, de coordonnée brute, de
// statut ou de jargon moteur 3D ("nœud", etc.). Le panneau Matériaux propose les finitions
// libres pour tous les meubles, en complément des variantes du fabricant.

const MOVE_BUTTONS: Array<{ direction: NudgeDirection; label: string; aria: string }> = [
  { direction: "up", label: "↑", aria: "Déplacer vers le haut" },
  { direction: "left", label: "←", aria: "Déplacer vers la gauche" },
  { direction: "right", label: "→", aria: "Déplacer vers la droite" },
  { direction: "down", label: "↓", aria: "Déplacer vers le bas" },
];

function SimpleFurnitureEditor({ entity, editing, distances }: { entity: ResolvedEntity; editing: FurnitureEditingApi; distances?: React.ReactNode }) {
  const ui = useTranslations();

  const position = entity.position;
  const scale = entity.scale;
  const rotationZ = entity.rotationZ;
  if (!position || !scale || rotationZ === undefined) return null;
  return <section className="entity-edit" aria-label={ui("Modifier ce mobilier")}>
    <p className="eyebrow">{ui("Modifier")}</p>
    <div className="edit-grid">
      {entity.nominalDimensions && ([['width','Largeur','x'],['depth','Profondeur','y'],['height','Hauteur','z']] as const).map(([dimension,label,axis]) => <NumberField key={axis} id={`${entity.entityId}:simple:${axis}`} label={ui(label)} value={entity.nominalDimensions![dimension]*scale[axis]*100} step={1} min={1} suffix="cm" onCommit={value=>editing.onTransform({scale:{...scale,[axis]:value/100/entity.nominalDimensions![dimension]}})}/>)}
      <NumberField id={`${entity.entityId}:simple:rotation`} label={ui("Rotation")} value={rotationZ*180/Math.PI} step={5} suffix="°" onCommit={value=>editing.onTransform({rotationZ:value*Math.PI/180})}/>
      <NumberField id={`${entity.entityId}:simple:elevation`} label={ui("Hauteur de pose")} value={entity.elevationZ ?? 0} step={.05} suffix={entity.unit} onCommit={elevationZ=>editing.onTransform({elevationZ})}/>
    </div>
    {distances}
    <VariantPicker entity={entity} editing={editing} />
    <details><summary>{ui("Déplacement fin et actions")}</summary>
    <label className="edit-field"><span>{ui("Déplacer")}</span>
      <div className="edit-actions">
        {MOVE_BUTTONS.map((button) => <button key={button.direction} type="button" aria-label={ui(button.aria)} onClick={() => editing.onTransform({ position: nudgeOnScreen(position, button.direction, editing.viewForward?.()) })}>{ui(button.label)}</button>)}
      </div>
    </label>
    <label className="edit-field"><span>{ui("Tourner")}</span>
      <div className="edit-actions">
        <button type="button" onClick={() => editing.onTransform({ rotationZ: rotateBy(rotationZ, -15) })}>{ui("⟲ Gauche")}</button>
        <button type="button" onClick={() => editing.onTransform({ rotationZ: rotateBy(rotationZ, 15) })}>{ui("⟳ Droite")}</button>
      </div>
    </label>
    <div className="edit-actions"><button type="button" onClick={editing.onDelete}>{ui("Supprimer")}</button></div>
    <HistoryActions editing={editing} onReset={editing.onReset} />
    </details>
    <RejectedNotice reason={editing.rejected} />
  </section>;
}

function SimpleOpeningEditor({ entity, editing, hostLength, hostHeight }: { entity: ResolvedEntity; editing: OpeningEditingApi; hostLength?: number; hostHeight?: number }) {
  const ui = useTranslations();

  const { positionOnWall, width, height } = entity;
  if (positionOnWall === undefined || width === undefined || height === undefined) return null;
  return <section className="entity-edit" aria-label={ui("Modifier cette ouverture")}>
    <p className="eyebrow">{ui("Modifier")}</p>
    <div className="edit-grid">
      {hostLength && <NumberField id={`${entity.entityId}:s:pos`} label={ui("Distance au début du mur")} value={positionOnWall*hostLength-width/2} step={.01} min={0} suffix={entity.unit} onCommit={value=>editing.onTransform({positionOnWall:(value+width/2)/hostLength})}/>}
    </div>
    <OpeningDimensionsForm key={`${entity.entityId}:${width}:${height}:${entity.elevationZ}:${hostHeight}`} entity={entity} hostHeight={hostHeight} onApply={editing.onTransform} />
    <p className="edit-hint">{ui("La distance se mesure du début du mur au bord de l’ouverture. Les percements incompatibles restent refusés.")}</p>
    <HistoryActions editing={editing} onReset={editing.onReset} />
    <RejectedNotice reason={editing.rejected} />
  </section>;
}

// Matériau du sol (Phase 4 — Asset & Material Foundation) : entity.materialId est ici celui de
// roomMaterials (voir selection.ts, resolveSelection) — un materialId inconnu retombe sur
// "Non défini", même principe de repli que materialName() pour un mur.
function SimpleRoomSummary({ entity }: { entity: ResolvedEntity }) {
  const ui = useTranslations();

  const area = entity.estimatedArea;
  const floorMaterial = entity.materialId ? materialName(entity.materialId) : null;
  return <p className="entity-panel-empty">{ui(area ? ui("Surface estimée : {0} m²", Number(area.toFixed(1))) : "Surface non déterminée.")} {ui(" Les pièces ne sont pas modifiables directement : elles suivent les murs qui les délimitent. ")}{ui(floorMaterial ? ui("Matériau du sol : {0}.", floorMaterial) : "Aucun matériau de sol assigné.")} </p>;
}

/** Ce qu'est la surface sélectionnée, en clair : sa nature, son emprise, d'où elle vient. L'utilisateur
 *  ne clique jamais sans savoir ce qu'il a sélectionné (ticket « MATÉRIAUX »). */
function SimpleSurfaceSummary({ entity }: { entity: ResolvedEntity }) {
  const ui = useTranslations();

  const surface = entity.surface;
  const material = entity.materialId ? materialName(entity.materialId) : null;
  return <p className="entity-panel-empty" data-field="surface-summary">
    {ui(surface ? SURFACE_KIND_LABEL[surface.kind] : "Surface")}{ui(entity.estimatedArea ? ` · ${Number(entity.estimatedArea.toFixed(1))} m²` : "")}{ui(entity.levelName ? ` · ${entity.levelName}` : "")}{ui(entity.elevationZ !== undefined ? ` · à ${entity.elevationZ >= 0 ? "+" : ""}${entity.elevationZ.toFixed(2)} m` : "")}.
    {ui(surface?.note ? ` ${surface.note}` : "")} {ui(material ? ui("Revêtement : {0}.", material) : "Aucun revêtement choisi : choisissez-en un ci-dessus.")}
  </p>;
}

// --- Mode Pro : liste technique complète (identifiants, coordonnées, statuts, provenance...). ---

const PROVENANCE_LABEL: Record<string, string> = { ai: "Analyse IA", user: "Saisie utilisateur", computed: "Calculé", imported: "Importé" };

const length = (value: number | undefined, unit: PlanUnit) => value === undefined ? null : `${Number(value.toFixed(3))} ${unit}`;
const point = (value: Coordinate | undefined, unit: PlanUnit) => value === undefined ? null : `x ${Number(value.x.toFixed(3))} · y ${Number(value.y.toFixed(3))} ${unit}`;
const ratio = (value: number | undefined) => value === undefined ? null : `${Math.round(value * 1000) / 10} % du mur`;
const percent = (value: number | undefined) => value === undefined ? null : `${Math.round(value * 100)} %`;
const area = (value: number | undefined, unit: PlanUnit) => value === undefined ? null : `${Number(value.toFixed(2))} ${unit}²`;

function rows(entity: ResolvedEntity): Array<[string, string]> {
  const unit = entity.unit;
  const candidates: Array<[string, string | null]> = [
    ["Identifiant", entity.entityId],
    ["Type", TYPE_LABEL[entity.entityType]],
    ["Niveau", entity.levelName ? `${entity.levelName}${entity.levelId ? ` · ${entity.levelId}` : ""}` : entity.levelId ?? "Non rattaché"],
    ["Position", point(entity.position, unit)],
    ["Départ", point(entity.start, unit)],
    ["Arrivée", point(entity.end, unit)],
    ["Longueur", length(entity.length, unit)],
    ["Angle", entity.angle === undefined ? null : `${Math.round(entity.angle * 1800 / Math.PI) / 10}°`],
    ["Dimensions", entity.dimensions ? `${Number(entity.dimensions.width.toFixed(3))} × ${Number(entity.dimensions.height.toFixed(3))} ${unit}` : null],
    ["Surface estimée", area(entity.estimatedArea, unit)],
    ["Largeur", length(entity.width, unit)],
    ["Hauteur", length(entity.height, unit)],
    ["Élévation", length(entity.elevationZ, unit)],
    ["Élévation de base", length(entity.baseElevationZ, unit)],
    ["Épaisseur", entity.thickness === undefined ? entity.thicknessStatus === "unknown" ? "À confirmer" : null : `${length(entity.thickness, unit)}${entity.thicknessStatus === "unknown" ? " (à confirmer)" : ""}`],
    ["Mur hôte", entity.hostWallId ?? null],
    ["Position sur le mur", ratio(entity.positionOnWall)],
    ["Pièce", entity.roomId ?? null],
    ["Asset", entity.assetId ?? null],
    ["Modèle", entity.modelRef ? `${entity.modelRef}${entity.assetFormat ? ` · ${entity.assetFormat}` : ""}` : null],
    ["Nature de l'asset", entity.assetKind === "gltf" ? "Modèle GLTF" : entity.assetKind === "placeholder" ? "Placeholder" : null],
    ["État de l'asset", entity.assetStatus ?? null],
    ["Gabarit nominal", entity.nominalDimensions ? `${Number(entity.nominalDimensions.width.toFixed(3))} × ${Number(entity.nominalDimensions.depth.toFixed(3))} × ${Number(entity.nominalDimensions.height.toFixed(3))} ${unit}` : entity.entityType === "furniture" ? "Non fourni par l'asset" : null],
    ["Rotation", entity.rotationZ === undefined ? null : `${Math.round(entity.rotationZ * 1800 / Math.PI) / 10}°`],
    ["Échelle", entity.scale ? `x ${entity.scale.x} · y ${entity.scale.y} · z ${entity.scale.z}` : null],
    ["Variante", entity.variantName ?? entity.variant ?? null],
    ["Matériau", entity.materialId ? materialName(entity.materialId) : entity.materialRef ?? null],
    // LA FICHE MENUISERIE, telle qu'elle a été lue dans le repérage du dossier — avec la façon dont
    // elle a été rapprochée. Sans cette dernière, une fiche désignée par son repère et une fiche
    // rapprochée par sa largeur seraient présentées avec la même autorité.
    ["Repère menuiserie", entity.joinery?.reference ?? null],
    ["Nature", entity.joinery ? JOINERY_KIND_LABELS[entity.joinery.kind] ?? entity.joinery.kind : null],
    ["Matériau menuiserie", entity.joinery?.material ?? null],
    ["Type d'ouvrant", entity.joinery ? `${entity.joinery.operation ?? "—"}${entity.joinery.leaves ? ` · ${entity.joinery.leaves} vantaux` : ""}` : null],
    ["Linteau", length(entity.joinery?.lintel, unit)],
    ["Rapprochement", entity.joinery ? `${JOINERY_METHOD_LABELS[entity.joinery.method] ?? entity.joinery.method} · ${percent(entity.joinery.confidence)}` : null],
    ["Écart relevé", entity.joinery?.warnings?.length ? entity.joinery.warnings.join(" ") : null],
    ["Marches", entity.stair?.stepCount === undefined ? null : `${entity.stair.stepCount} marches · ${entity.stair.riserCount ?? "?"} contremarches`],
    ["Giron", entity.stair?.tread === undefined ? null : `${length(entity.stair.tread, unit)}${entity.stair.treadStatus === "derived" ? " (déduit)" : ""}`],
    ["Hauteur de marche", entity.stair?.riserHeight === undefined ? null : `${length(entity.stair.riserHeight, unit)}${entity.stair.riserHeightStatus === "derived" ? " (déduite)" : ""}`],
    ["Niveau d'arrivée", entity.stair?.connectsToLevelId ?? null],
    ["Confiance", percent(entity.confidence)],
    ["Provenance", entity.provenance ? `${PROVENANCE_LABEL[entity.provenance.source] ?? entity.provenance.source}${entity.provenance.provider ? ` · ${entity.provenance.provider}` : ""}` : null],
  ];
  return candidates.filter((row): row is [string, string] => row[1] !== null && row[1] !== undefined);
}

export interface ProjectPlanSummary { userDesigned?: boolean; projectId?: string; completeness?: import("@/lib/architecture/completeness").ArchitecturalCompleteness; rooms: Array<{ id: string; name: string; estimatedArea?: number }>; wallsCount: number; openingsCount: number; certainty: PlanCertainty; reliability?: PlanReliability | null; building?: import("@/lib/building/building-model").BuildingReconstruction | null }

// Résumé + aide courte affichés quand rien n'est sélectionné (workspace plein écran, Phase 3) :
// remplace la liste "Pièces détectées" qui vivait auparavant sous la scène (voir
// PlanAnalysisResult.tsx, toujours utilisée telle quelle pour le parcours d'import) — même donnée,
// simplement relocalisée dans l'inspecteur pour que la scène reste la surface dominante. Aucun
// tutoriel intrusif : 4 lignes de texte, jamais affichées une fois qu'une entité est sélectionnée.
function ProjectSummary({ summary, mode, onNavigate }: { summary: ProjectPlanSummary; mode: SceneEditMode; onNavigate?: (target: "structure" | "room" | "decor" | "render") => void }) {
  const ui = useTranslations();

  const coverage = planCoverage(summary.completeness);
  if (summary.userDesigned) return <div data-testid="designed-room-summary">
    <h2>{ui("Pièce créée par vos cotes")}</h2>
    <p>{summary.rooms.length} {ui(" pièce · ")}{summary.wallsCount} {ui(" murs · ")}{summary.openingsCount} {ui(" ouvertures découpées.")}</p>
    <p>{ui("Les dimensions sont des saisies de conception. Elles ne proviennent pas d’un dossier importé.")}</p>
    <p>{ui("La couverture neutre est un aperçu déduit, retirable dans Structure. Elle ne définit pas une toiture réelle.")}</p>
    <p>{ui("Sélectionnez un mur pour ajouter une porte ou une fenêtre dans Structure. Décorer donne accès au mobilier et aux équipements de cuisine.")}</p>
  </div>;
  return <>
    {/* C'est ICI que « 0 ouverture · 85 % de confiance » était affiché sur un dossier faux : le
        constat mesuré passe donc avant les chiffres, jamais après. */}
    <ReconstructionAlert reliability={summary.reliability} projectId={summary.projectId} />
    {/* LE BÂTIMENT : ce qui vient du plan, ce qui a été déduit, et les contrôles géométriques. */}
    <BuildingReconstructionPanel building={summary.building} pro={mode !== "simple"} />
    {/* LE MÊME CONSTAT, DANS LA LANGUE DU MODE. En SIMPLE, une phrase qui dit ce qui est reconnu et
        ce qui reste à confirmer ; en PRO, l'instrument de contrôle complet avec ses sources et ses
        catégories. C'est la règle du mode Simple (« ni diagnostics, ni métriques, ni vocabulaire
        interne »), appliquée là où elle manquait le plus : ce panneau s'ouvre sur CHAQUE projet de
        plan, avant toute sélection. */}
    {mode === "simple"
      ? <SimpleCompletenessSummary report={summary.completeness} rooms={summary.rooms.length} />
      : <ArchitecturalCompletenessPanel report={summary.completeness} projectId={summary.projectId} />}
    <div className="studio-summary-stats">
      <div><strong>{summary.rooms.length}</strong><span>{ui("pièce")}{ui(summary.rooms.length > 1 ? "s" : "")}</span></div>
      <div><strong>{summary.wallsCount}</strong><span>{ui("mur")}{ui(summary.wallsCount > 1 ? "s" : "")}</span></div>
      <div><strong>{summary.openingsCount}</strong><span>{ui("ouverture")}{ui(summary.openingsCount > 1 ? "s" : "")} {ui(" 3D du plan")}</span></div>
      {/* « 0 pièce · 100 % de confiance » : le chiffre affirmait une certitude totale sur un plan
          où le découpage en pièces n'avait rien produit. Il porte désormais son périmètre, et la
          phrase en dessous dit ce qu'il ne couvre pas. */}
      <div><strong data-field="reliability-percent">{ui(summary.certainty.percent === null ? "—" : `${summary.certainty.percent}%`)}</strong><span>{ui.locale === "en" ? englishCertaintyLabel(summary.certainty) : certaintyLabel(summary.certainty)}</span></div>
      {/* FIABILITÉ ET COUVERTURE SONT DEUX CHOSES (point 18). « 98 % » décrit la QUALITÉ de ce qui a
          été reconstruit ; il ne dit rien de la PART du dossier qui l'a été — un moteur qui ne
          reconstruit qu'un mur, mais très bien, affiche 100 %. La couverture se lit en niveaux et
          jamais en pourcentage, précisément pour qu'on ne puisse pas la confondre avec le taux
          affiché juste à côté. Elle est COMPTÉE dans le rapport de complétude (plan-coverage.ts),
          pas estimée. */}
      <div><strong data-field="coverage-grade">{ui(coverageLabel(coverage))}</strong><span>{ui("couverture du dossier")}</span></div>
    </div>
    {coverageSentence(coverage) && <p className="panel-hint" data-field="coverage-sentence">{ui.locale === "en" ? englishCoverageSentence(coverage) : coverageSentence(coverage)}</p>}
    {certaintyGap(summary.certainty) && <p className="panel-hint" data-field="certainty-gap">{ui.locale === "en" ? englishCertaintyGap(summary.certainty) : certaintyGap(summary.certainty)}</p>}
    {summary.rooms.length > 0 && <ul className="studio-summary-rooms">
      {summary.rooms.map((room) => <li key={room.id}>{room.name}{ui(room.estimatedArea ? ` · ${Number(room.estimatedArea.toFixed(1))} m²` : "")}</li>)}
    </ul>}
    {onNavigate && <div className="panel-actions" aria-label={ui(ui.locale === "en" ? "Continue your project" : "Continuer mon projet")}>
      <button className="button button-secondary" type="button" onClick={() => onNavigate("structure")}>{ui(ui.locale === "en" ? "Edit walls, doors and windows" : "Modifier les murs et ouvertures")}</button>
      <button className="button button-secondary" type="button" onClick={() => onNavigate("room")}>{ui(ui.locale === "en" ? "Furnish a room" : "Aménager une pièce")}</button>
      <button className="button button-primary" type="button" onClick={() => onNavigate("render")}>{ui("Créez votre rendu")}</button>
    </div>}
  </>;
}

const JOINERY_KIND_LABELS: Record<string, string> = { porte: "Porte", fenetre: "Fenêtre", baie: "Baie vitrée" };
const JOINERY_METHOD_LABELS: Record<string, string> = { "reference-mark": "Repère écrit sur le plan", "width-unique": "Largeur (une seule ouverture possible)" };

export function EntityPropertiesPanel({ placement, entity, onClear, furnitureEditing, openingEditing, wallEditing, roofEditing, exteriorEditing, boundaryEditing, mode = "simple", planSummary = null, onNavigate, preview, actions, materials, distances, hostLength, hostHeight, emptyState }: { placement?: React.ReactNode; entity: ResolvedEntity | null; onClear: () => void; furnitureEditing?: FurnitureEditingApi; openingEditing?: OpeningEditingApi; wallEditing?: WallEditingApi; roofEditing?: RoofEditingApi; exteriorEditing?: ExteriorEditingApi; boundaryEditing?: BoundaryEditingApi; mode?: SceneEditMode; planSummary?: ProjectPlanSummary | null; onNavigate?: (target: "structure" | "room" | "decor" | "render") => void; emptyState?: React.ReactNode; preview?: React.ReactNode; actions?: React.ReactNode; materials?: React.ReactNode; distances?: React.ReactNode; hostLength?: number; hostHeight?: number }) {
  const ui = useTranslations();

  const furnitureEditable = entity?.entityType === "furniture" && entity.assetStatus === "résolu" && furnitureEditing;
  const openingEditable = (entity?.entityType === "door" || entity?.entityType === "window") && openingEditing;
  const wallEditable = entity?.entityType === "wall" && wallEditing;
  // Toiture et extérieur ont le MÊME éditeur dans les deux modes : leurs champs (faîtage, débord,
  // profondeur de bassin) sont déjà des grandeurs concrètes, sans jargon moteur à masquer.
  const roofEditable = entity?.entityType === "roof" && roofEditing;
  const exteriorEditable = entity?.entityType === "exterior" && exteriorEditing;
  const boundaryEditable = entity?.entityType === "boundary" && boundaryEditing;
  const editable = actions || furnitureEditable || openingEditable || wallEditable || roofEditable || exteriorEditable || boundaryEditable;
  const view = entity ? buildEntityPanelView(entity, mode) : null;
  return <aside className="entity-panel" aria-label={ui("Propriétés de l'entité sélectionnée")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Propriétés")}</p>
      {entity && <button type="button" className="entity-panel-clear" onClick={onClear} title={ui("Terminer les réglages et désélectionner")}>{ui("Terminé")}</button>}
    </div>
    {!entity && emptyState}
    {!entity && !emptyState && !planSummary && <p className="entity-panel-empty">{ui("Cliquez un mur, une porte, une fenêtre, une pièce ou un meuble dans la scène pour afficher ses propriétés.")}</p>}
    {!entity && !emptyState && planSummary && <ProjectSummary summary={planSummary} mode={mode} onNavigate={onNavigate} />}
    {entity && view && <>
      <h3 className="entity-panel-title">{ui(view.title)}</h3>
      {placement}
      {wallEditable && <WallEditor entity={entity} editing={wallEditing} advanced={mode === "pro"} heightEstimateLabel={view.heightEstimateLabel} thicknessEstimateLabel={view.thicknessEstimateLabel} />}
      {actions}
      {preview}
      {materials}
      {view.showTechnicalDetails && <dl className="entity-panel-list">{rows(entity).map(([label, value]) => <div key={label} className="entity-panel-row"><dt>{ui(label)}</dt><dd>{ui(value)}</dd></div>)}</dl>}
      {mode === "simple" && entity.entityType === "room" && <SimpleRoomSummary entity={entity} />}
      {entity.entityType === "surface" && <SimpleSurfaceSummary entity={entity} />}
      {mode === "pro" && furnitureEditable && <FurnitureEditor entity={entity} editing={furnitureEditing} />}
      {mode === "pro" && openingEditable && <OpeningEditor entity={entity} editing={openingEditing} hostHeight={hostHeight} />}
      {mode === "simple" && furnitureEditable && <><SimpleFurnitureEditor entity={entity} editing={furnitureEditing} distances={distances}/><details><summary>{ui("Réglages avancés · coordonnées et échelle")}</summary><FurnitureEditor entity={entity} editing={furnitureEditing}/></details></>}
      {mode === "simple" && openingEditable && <><SimpleOpeningEditor entity={entity} editing={openingEditing} hostLength={hostLength} hostHeight={hostHeight} /><details><summary>{ui("Réglages avancés")}</summary><OpeningEditor entity={entity} editing={openingEditing} hostHeight={hostHeight}/></details></>}
      {roofEditable && <RoofEditor entity={entity} editing={roofEditing} />}
      {boundaryEditable && <BoundaryEditor entity={entity} editing={boundaryEditing} />}
      {entity?.entityType === "boundary-opening" && <BoundaryOpeningEditor entity={entity} />}
      {entity?.entityType === "stair" && <StairSummary entity={entity} />}
      {exteriorEditable && <ExteriorEditor entity={entity} editing={exteriorEditing} />}
    </>}
    {entity && <p className="entity-panel-note">{ui(editable ? "Vos modifications sont enregistrées avec le projet et restent annulables." : "Sélectionnez un élément modifiable pour afficher ses commandes.")}</p>}
  </aside>;
}
