"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState, type ReactNode } from "react";
import type { LevelOverride, LevelVisibility, ResolvedLevel, RoofDefinition, RoofKind, SceneSelection } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";
import { ROOF_KINDS, ROOF_LIMITS, ridgeHeightForPitch, roofMaterials, roofPitchDegrees } from "@/lib/3d/roof";
import { LEVEL_LIMITS } from "@/lib/3d/levels";

// Panneau Structure (étape "AUTHORING 3D + BIBLIOTHÈQUE PRO", point 1). Toutes les actions ici
// passent par le même moteur d'édition que le reste du Studio (commit -> applySceneEditOperation) :
// elles sont donc annulables, sauvegardées et refusées proprement quand la géométrie ne tient pas.
// Ce panneau ne CALCULE rien lui-même : il déclenche des opérations, Real3DScene construit la
// géométrie réelle depuis les murs existants (voir addWall/addOpening/setRoof).

export interface StructurePanelApi {
  onAddWall: () => void;
  onAddDoor: () => void;
  onAddWindow: () => void;
  onDeleteSelection: () => void;
  onSetRoof: (roof: RoofDefinition | null) => void;
  /** Toit par défaut proposé pour le niveau courant — `null` quand le niveau n'a aucun mur sur
   *  lequel appuyer une toiture (aucune emprise ne peut alors être inventée). */
  roofTemplate: (kind: RoofKind) => RoofDefinition | null;
  roof: RoofDefinition | null;
  selection: SceneSelection | null;
  /** Nom lisible de la sélection courante, pour que « Supprimer » dise toujours QUOI il supprime. */
  selectionLabel: string | null;
  /** Aucun mur sur le niveau : ajouter une ouverture ou un toit n'a pas encore de sens. */
  hasWalls: boolean;
  // --- Niveaux (ticket « NIVEAUX + TOITURE/TERRASSE ») ---------------------------------------
  /** Niveaux RÉSOLUS : ceux du plan avec les modifications de l'utilisateur déjà appliquées. */
  levels: ResolvedLevel[];
  activeLevelId: LevelVisibility;
  onSelectLevel: (next: LevelVisibility) => void;
  onAddLevel: (kind: "floor" | "roof-terrace") => void;
  onUpdateLevel: (levelId: string, patch: LevelOverride) => void;
  onDuplicateLevel: (levelId: string) => void;
  onDeleteLevel: (levelId: string) => void;
  /** Pose en une fois la toiture plate et le niveau « Terrasse toiture » qui repose dessus.
   *  `null` quand aucun niveau ne porte de murs : il n'y a alors aucune emprise à couvrir. */
  onCreateRoofTerrace: (() => void) | null;
  unit: PlanUnit;
}

function NumberRow({ label, value, min, max, step, suffix, onChange }: { label: string; value: number; min: number; max: number; step: number; suffix: string; onChange: (value: number) => void }) {
  const ui = useTranslations();

  const [draft, setDraft] = useState(String(value));
  return <label className="structure-field">
    <span>{ui(label)}</span>
    <span className="structure-field-input">
      <input type="number" value={draft} min={min} max={max} step={step} onChange={(event) => setDraft(event.target.value)} onBlur={() => { const parsed = Number.parseFloat(draft); if (Number.isFinite(parsed)) onChange(parsed); else setDraft(String(value)); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
      <em>{ui(suffix)}</em>
    </span>
  </label>;
}

function LevelRow({ level, isActive, api }: { level: ResolvedLevel; isActive: boolean; api: StructurePanelApi }) {
  const ui = useTranslations();

  const [name, setName] = useState(level.name);
  const [renaming, setRenaming] = useState(false);
  // Le brouillon suit le niveau tant qu'on ne le renomme pas : renommer ailleurs, annuler (Ctrl+Z)
  // ou recharger doit se voir ici, jamais rester bloqué sur une ancienne saisie.
  if (!renaming && name !== level.name) setName(level.name);
  return <div className={`level-row${isActive ? " is-active" : ""}`} data-level={level.id}>
    <div className="level-row-head">
      <button type="button" className="level-row-name" onClick={() => api.onSelectLevel(isActive ? null : level.id)} aria-pressed={isActive} title={ui(isActive ? "Afficher tous les niveaux" : "Travailler sur ce niveau")}>
        {level.name}{level.kind === "roof-terrace" ? <em> · {ui(level.role === "roof" ? "couverture" : "terrasse")}</em> : null}
      </button>
      <button type="button" className="level-row-icon" aria-label={ui(level.hidden ? ui("Afficher {0}", level.name) : ui("Masquer {0}", level.name))} aria-pressed={level.hidden} data-action="toggle" onClick={() => api.onUpdateLevel(level.id, { hidden: !level.hidden })}>{ui(level.hidden ? "Masqué" : "Visible")}</button>
    </div>
    <div className="level-row-fields">
      <label className="structure-field">
        <span>{ui("Nom")}</span>
        <span className="structure-field-input">
          <input type="text" value={name} data-field="name" onChange={(event) => { setRenaming(true); setName(event.target.value); }} onBlur={() => { setRenaming(false); const trimmed = name.trim(); if (trimmed.length > 0 && trimmed !== level.name) api.onUpdateLevel(level.id, { name: trimmed }); else setName(level.name); }} onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        </span>
      </label>
      <NumberRow label={ui("Hauteur")} value={level.height} min={LEVEL_LIMITS.height.min} max={LEVEL_LIMITS.height.max} step={0.1} suffix="m" onChange={(height) => api.onUpdateLevel(level.id, { height })} />
      <NumberRow label={ui("Élévation")} value={level.elevationZ} min={LEVEL_LIMITS.elevationZ.min} max={LEVEL_LIMITS.elevationZ.max} step={0.1} suffix="m" onChange={(elevationZ) => api.onUpdateLevel(level.id, { elevationZ })} />
    </div>
    <div className="structure-actions">
      <button type="button" className="button button-secondary" data-action="duplicate" onClick={() => api.onDuplicateLevel(level.id)}>{ui("Dupliquer")}</button>
      <button type="button" className="button button-quiet" data-action="delete" onClick={() => { if (window.confirm(`Supprimer « ${level.name} » ? Les murs et ouvertures ajoutés sur ce niveau seront retirés de la scène. L'action reste annulable.`)) api.onDeleteLevel(level.id); }}>{ui("Supprimer")}</button>
    </div>
  </div>;
}

export function StructurePanel({ api, onClose, colors }: { api: StructurePanelApi; onClose: () => void; colors?: ReactNode }) {
  const ui = useTranslations();

  const { roof } = api;
  const canDelete = api.selection !== null && (api.selection.entityType === "wall" || api.selection.entityType === "door" || api.selection.entityType === "window");
  const hasRoofTerrace = api.levels.some((level) => level.kind === "roof-terrace");

  return <aside className="entity-panel" aria-label={ui("Structure")}>
    <div className="entity-panel-head">
      <p className="eyebrow">{ui("Structure")}</p>
      <button type="button" className="entity-panel-clear" onClick={onClose}>{ui("Fermer")}</button>
    </div>
    <h3 className="entity-panel-title">{ui("Niveaux, murs, ouvertures et toiture")}</h3>
    <div className="structure-group">
      <p className="structure-group-title">{ui("Murs")}</p>
      <div className="structure-actions">
        <button type="button" className="button button-secondary" onClick={api.onAddWall}>{ui("+ Ajouter un mur")}</button>
      </div>
      <p className="edit-hint">{ui("Touchez le point de départ puis le point d’arrivée dans la vue de dessus. Le mur rejoint automatiquement les murs proches. Réglez ensuite sa longueur, sa hauteur et son épaisseur.")}</p>
    </div>

    {colors}

    <p className="edit-hint">{ui("Chaque ajout apparaît immédiatement dans la scène et reste modifiable : ses dimensions, sa position et ses extrémités se règlent dans l'inspecteur, qui remplace ce panneau dès qu'on le referme.")}</p>

    {/* L'inspecteur d'entité et ce panneau occupent la MÊME colonne : tant que Structure est ouvert,
       l'inspecteur du mur qu'on vient d'ajouter reste invisible (voir Real3DScene, `activeAction ===
       null`). Le raccourci ci-dessous évite d'avoir à deviner qu'il faut refermer le panneau — c'est
       exactement le geste qu'il exécute, pas un second chemin d'édition. */}
    {api.selection !== null && api.selectionLabel !== null && <div className="structure-actions">
      <button type="button" className="button button-secondary" data-action="inspect-selection" onClick={onClose}>{ui("Régler ")}{ui(api.selectionLabel)} {ui(" dans l'inspecteur")}</button>
    </div>}

    <div className="structure-group" data-guide="openings">
      <p className="structure-group-title">{ui("Ajouter une porte ou une fenêtre")}</p>
      <p className="edit-hint">{ui("Pour un mur intérieur, commencez par choisir une pièce et la vue en coupe, puis ouvrez Structure.")}</p>
      <ol className="structure-howto">
        <li>{ui("Cliquez sur le mur qui recevra l’ouverture dans la vue 3D. Il est mis en évidence et ce panneau reste ouvert.")}</li>
        <li>{ui("Choisissez Porte ou Fenêtre ci-dessous. L’ouverture est placée sur ce mur, à un emplacement libre.")}</li>
        <li>{ui("Dans le panneau qui s’ouvre, réglez la largeur, la hauteur et la position d’après le document. La hauteur de pose mesure la distance entre le sol du niveau et le bas de l’ouverture.")}</li>
      </ol>
      <div className="structure-actions">
        <button type="button" className="button button-secondary" onClick={api.onAddDoor} disabled={api.selection?.entityType !== "wall"}>{ui("+ Porte")}</button>
        <button type="button" className="button button-secondary" onClick={api.onAddWindow} disabled={api.selection?.entityType !== "wall"}>{ui("+ Fenêtre")}</button>
      </div>
      <p className="edit-hint">{ui(api.selection?.entityType === "wall" ? "L'ouverture sera posée sur le mur sélectionné." : "Sélectionnez d'abord un mur pour choisir où poser l'ouverture.")}</p>
      <p className="edit-hint">{ui("Les dimensions de départ sont des valeurs de travail : ajustez-les aux cotes du dossier. Un chevauchement ou une ouverture dépassant le mur est refusé. Utilisez Annuler pour revenir en arrière.")}</p>
    </div>

    <div className="structure-group" data-section="levels">
      <p className="structure-group-title">{ui("Niveaux")}</p>
      <div className="level-list">
        {api.levels.map((level) => <LevelRow key={level.id} level={level} isActive={api.activeLevelId === level.id} api={api} />)}
      </div>
      <div className="structure-actions">
        <button type="button" className="button button-secondary" data-action="add-level" onClick={() => api.onAddLevel("floor")}>{ui("+ Ajouter un étage")}</button>
        <button type="button" className="button button-secondary" data-action="add-roof-terrace" disabled={api.onCreateRoofTerrace === null || hasRoofTerrace} onClick={() => api.onCreateRoofTerrace?.()}>{ui("+ Terrasse sur toit")}</button>
      </div>
      <p className="edit-hint">{ui(hasRoofTerrace
        ? "La terrasse de toit existe : sélectionnez-la ci-dessus, puis ouvrez Extérieur pour y poser un revêtement, un garde-corps, une pergola, du mobilier ou des plantes — ce sont les mêmes objets que ceux du jardin, posés à la hauteur de la terrasse."
        : api.onCreateRoofTerrace === null
          ? "Une terrasse de toit s'appuie sur l'emprise des murs : ajoutez d'abord au moins un mur."
          : "« Terrasse sur toit » pose une toiture plate sur le dernier niveau et crée au-dessus un niveau aménageable, sur lequel les objets d'Extérieur se placent à la bonne hauteur.")}</p>
    </div>


    <div className="structure-group">
      <p className="structure-group-title">{ui("Suppression")}</p>
      <button type="button" className="button button-quiet" onClick={api.onDeleteSelection} disabled={!canDelete}>
        {ui(canDelete && api.selectionLabel ? ui("Supprimer {0}", api.selectionLabel) : "Supprimer l'élément sélectionné")}
      </button>
      <p className="edit-hint">{ui("Supprimer un mur retire aussi les portes et fenêtres qu'il portait. L'action reste annulable.")}</p>
    </div>

    <div className="structure-group">
      <p className="structure-group-title">{ui("Toiture")}</p>
      <div className="structure-actions">
        {ROOF_KINDS.map((option) => {
          const isActive = roof?.kind === option.value;
          return <button key={option.value} type="button" className={`button ${isActive ? "button-primary" : "button-secondary"}`} disabled={!api.hasWalls} onClick={() => {
            if (isActive) return;
            // Changer de forme conserve les réglages déjà saisis (débord, épaisseur, matériau) quand
            // un toit existe : seule la forme et, si nécessaire, le faîtage sont ajustés.
            const template = api.roofTemplate(option.value);
            if (!template) return;
            api.onSetRoof(roof ? { ...roof, kind: option.value, ridgeHeight: option.value === "flat" ? 0 : roof.ridgeHeight > 0 ? roof.ridgeHeight : template.ridgeHeight } : template);
          }}>{ui(option.label)}</button>;
        })}
        {(roof || api.hasWalls) && <button type="button" className="button button-quiet" onClick={() => api.onSetRoof(null)}>{ui(roof ? "Retirer" : "Retirer les couvertures déduites")}</button>}
      </div>
      {!api.hasWalls && <p className="edit-hint">{ui("Une toiture s'appuie sur l'emprise des murs : ajoutez d'abord au moins un mur.")}</p>}
      {roof && <div className="structure-fields">
        {roof.kind === "gable" && <NumberRow label={ui("Hauteur de faîtage")} value={roof.ridgeHeight} min={0.1} max={ROOF_LIMITS.ridgeHeight.max} step={0.1} suffix="m" onChange={(ridgeHeight) => api.onSetRoof({ ...roof, ridgeHeight })} />}
        {roof.kind === "gable" && <label className="structure-field">
          <span>{ui("Axe du faîtage")}</span>
          <span className="structure-field-input">
            <select value={roof.ridgeAxis} onChange={(event) => api.onSetRoof({ ...roof, ridgeAxis: event.target.value === "y" ? "y" : "x" })}>
              <option value="x">{ui("Est-ouest")}</option>
              <option value="y">{ui("Nord-sud")}</option>
            </select>
          </span>
        </label>}
        {roof.kind === "gable" && <NumberRow label={ui("Pente")} value={Math.round(roofPitchDegrees(roof, api.unit) * 10) / 10} min={1} max={70} step={1} suffix="°" onChange={(pitch) => { const ridgeHeight = ridgeHeightForPitch(roof, api.unit, pitch); if (ridgeHeight >= 0.1 && ridgeHeight <= ROOF_LIMITS.ridgeHeight.max) api.onSetRoof({ ...roof, ridgeHeight }); }} />}
        <NumberRow label={ui("Débord")} value={roof.overhang} min={ROOF_LIMITS.overhang.min} max={ROOF_LIMITS.overhang.max} step={0.1} suffix="m" onChange={(overhang) => api.onSetRoof({ ...roof, overhang })} />
        <NumberRow label={ui("Épaisseur")} value={roof.thickness} min={ROOF_LIMITS.thickness.min} max={ROOF_LIMITS.thickness.max} step={0.05} suffix="m" onChange={(thickness) => api.onSetRoof({ ...roof, thickness })} />
        <button type="button" className="button button-quiet" onClick={() => { const template = api.roofTemplate(roof.kind); if (template) api.onSetRoof({ ...roof, footprint: template.footprint, baseElevationZ: template.baseElevationZ }); }}>{ui("Ajuster aux murs actuels")}</button>
        <label className="structure-field">
          <span>{ui("Matériau")}</span>
          <span className="structure-field-input">
            <select value={roof.materialId ?? ""} data-field="roof-material" onChange={(event) => api.onSetRoof({ ...roof, materialId: event.target.value === "" ? null : event.target.value })}>
              <option value="">{ui("Par défaut")}</option>
              {roofMaterials().map((material) => <option key={material.id} value={material.id}>{material.name}</option>)}
            </select>
          </span>
        </label>
        <p className="edit-hint">{ui("La pente et la hauteur de faîtage décrivent le même toit : régler l'une recalcule l'autre. Le catalogue complet des matériaux reste accessible dans le panneau Matériaux, toiture sélectionnée.")}</p>
      </div>}
    </div>
  </aside>;
}
