"use client";
import { useMemo } from "react";
import type { ProjectPlan } from "@/types";
import type { FurnitureAssetRef, FurniturePlacement, LevelVisibility, SceneEdits, SceneSelection } from "@/lib/3d/types";
import { LevelGroup } from "@/components/3d/LevelGroup";
import { resolvedFacadeElements } from "@/lib/architecture/documented-presentation";
import { DocumentedFacadeElements } from "./DocumentedFacadeElements";
import { ReconciledOpeningJoinery } from "./ReconciledOpeningJoinery";
import { resolvedPlanElements } from '@/lib/architecture/resolved-plan-elements';
import { ArchitecturalResolutionHighlight } from "./ArchitecturalResolutionHighlight";
import { CanonicalElements } from "./CanonicalElements";
import { DocumentedSurfaces } from "./DocumentedSurfaces";
import { RoofMesh } from "@/components/3d/RoofMesh";
import { BuildingSurfaces } from "@/components/3d/BuildingSurfaces";
import { ExteriorMesh } from "@/components/3d/ExteriorMesh";
import { SiteGroup } from "@/components/3d/SiteGroup";
import { buildSceneModel, withFurniture, withOpeningEdits, withStructureEdits, withWallEdits } from "@/lib/3d/scene-model";
import { isLevelVisible, visibleLevelViews } from "@/lib/3d/level-visibility";
import { hiddenLevelIds, isLevelShown, resolveLevels } from "@/lib/3d/levels";
import { selectionWallId } from "@/lib/3d/selection";
import { findSeasonPreset } from "@/lib/3d/season-catalog";

export function ProjectPlanScene({ plan, furniture, catalog, selection, activeLevelId, onSelect, edits, showOpeningMarkers = false, siteDebug = false }: { plan: ProjectPlan; furniture: FurniturePlacement[]; catalog: FurnitureAssetRef[]; selection: SceneSelection | null; activeLevelId: LevelVisibility; onSelect: (selection: SceneSelection) => void; edits: SceneEdits; showOpeningMarkers?: boolean; siteDebug?: boolean }) {
  // Le bâtiment est mémoïsé indépendamment du mobilier : éditer un meuble conserve les
  // références des murs et des pièces, dont les composants mémoïsés ne se re-rendent pas.
  // Les niveaux affichés sont les niveaux RÉSOLUS (ticket « NIVEAUX ») : ceux du plan, plus ceux
  // ajoutés par l'utilisateur, moins ceux qu'il a supprimés, avec ses renommages, hauteurs et
  // élévations appliqués. Le ProjectPlan lui-même n'est jamais réécrit.
  const levels = useMemo(() => resolveLevels(plan.levels, edits), [plan.levels, edits]);
  const openingPlan = useMemo(() => ({ ...plan, levels }), [plan, levels]);
  const hidden = useMemo(() => hiddenLevelIds(levels), [levels]);
  const building = useMemo(() => buildSceneModel(plan, [], levels), [plan, levels]);
  // La structure ajoutée/supprimée est réinjectée AVANT les overrides : un mur créé par
  // l'utilisateur est ensuite éditable exactement comme un mur du plan importé.
  const structured = useMemo(() => withStructureEdits(building, edits), [building, edits]);
  // Les overrides de mur puis d'ouvertures sont appliqués avant segmentWallWithOpenings (dans
  // WallMesh) : seule la vue du mur concerné change de référence, voir withWallEdits/withOpeningEdits.
  const wallEdited = useMemo(() => withWallEdits(structured, edits), [structured, edits]);
  const openingEdited = useMemo(() => withOpeningEdits(wallEdited, edits), [wallEdited, edits]);
  const model = useMemo(() => withFurniture(openingEdited, furniture), [openingEdited, furniture]);
  // Deux filtres cumulés : le niveau sur lequel on travaille (vue) et les niveaux explicitement
  // masqués (décision persistée).
  const visible = useMemo(() => visibleLevelViews(model, activeLevelId).filter((view) => isLevelShown(view.level.id, hidden)), [model, activeLevelId, hidden]);
  const visibleLevelIds = useMemo(() => new Set(visible.map((view) => view.level.id)), [visible]);
  const selectedWallId = useMemo(() => selectionWallId(plan, selection), [plan, selection]);
  // Toit et extérieur vivent hors des niveaux : le toit suit la visibilité de SON niveau, tandis que
  // les objets extérieurs (terrain, piscine, végétation) sont au sol et restent visibles quel que
  // soit l'étage affiché — masquer le jardin en montant à l'étage n'aurait aucun sens.
  const roofVisible = edits.roof !== null && isLevelVisible(edits.roof.levelId, activeLevelId) && isLevelShown(edits.roof.levelId, hidden);
  // Saison résolue UNE fois ici plutôt que dans chaque ExteriorMesh : la palette est la même pour
  // tous les objets de la scène, et `season` reste ainsi une prop stable pour la mémoïsation.
  const season = useMemo(() => (edits.seasonId ? findSeasonPreset(edits.seasonId) ?? null : null), [edits.seasonId]);
  return <group name="project-plan" userData={{ schemaVersion: plan.schemaVersion }}>
    {visible.map((view) => <LevelGroup key={view.level.id} view={view} unit={plan.unit} catalog={catalog} selection={selection} selectedWallId={selectedWallId} onSelect={onSelect} wallMaterials={edits.wallMaterials} roomMaterials={edits.roomMaterials} furnitureVariants={edits.furnitureVariants} showOpeningMarkers={showOpeningMarkers} materialOverrides={edits.materialOverrides} />)}
    <DocumentedFacadeElements elements={resolvedFacadeElements(plan).filter(e => !e.levelId || (isLevelVisible(e.levelId, activeLevelId) && isLevelShown(e.levelId, hidden)))} finishes={plan.surfaceFinishes ?? []} unit={plan.unit} />
    <ReconciledOpeningJoinery plan={openingPlan} visibleLevelIds={visible.map(v => v.level.id)} onSelect={onSelect} />
    <ArchitecturalResolutionHighlight />
    <CanonicalElements elements={resolvedPlanElements(plan).filter(e => !e.levelId || (isLevelVisible(e.levelId, activeLevelId) && isLevelShown(e.levelId, hidden)))} />
    <DocumentedSurfaces surfaces={(plan.documentedSurfaces ?? []).filter(s => !s.levelId || (isLevelVisible(s.levelId, activeLevelId) && isLevelShown(s.levelId, hidden)))} unit={plan.unit} />
    {/* Dalles et couvertures du bâtiment reconstruit. Une toiture posée ou retirée par
        l'utilisateur remplace la couverture déduite : ce qui a été décidé prime sur ce qui a été
        supposé. */}
    <BuildingSurfaces plan={plan} visibleLevelIds={visibleLevelIds} showCovers={!edits.roof && !edits.roofDismissed} />
    {edits.roof && roofVisible && <RoofMesh roof={edits.roof} unit={plan.unit} isSelected={selection?.entityType === "roof"} onSelect={onSelect} />}
    {/* L'aménagement extérieur LU SUR LE PLAN DE MASSE (ticket « PLAN DE MASSE / AMÉNAGEMENT ») :
        au sol, hors des niveaux, visible depuis n'importe quel étage — comme le jardin l'est
        réellement. Il ne remplace pas les objets extérieurs posés à la main ci-dessous : les deux
        cohabitent, l'un vient du dossier, l'autre de l'utilisateur. */}
    {plan.site && <SiteGroup site={plan.site} unit={plan.unit} debug={siteDebug} boundaryOverride={edits.boundary} selection={selection} onSelect={onSelect} />}
    {edits.exterior.map((object) => <ExteriorMesh key={object.entityId} object={object} unit={plan.unit} isSelected={selection?.entityType === "exterior" && selection.entityId === object.entityId} season={season} onSelect={onSelect} catalog={catalog} materialOverride={edits.materialOverrides?.[object.entityId]} />)}
  </group>;
}
