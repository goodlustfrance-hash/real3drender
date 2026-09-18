"use client";
import { effectivePlan } from "@/lib/3d/effective-plan";
import { useMemo } from "react";
import { countRender } from "./StudioProbe";
import type { ProjectPlan } from "@/types";
import type { FurnitureAssetRef, FurniturePlacement, LevelVisibility, SceneEdits, SceneSelection } from "@/lib/3d/types";
import { isolateRoomView } from "@/lib/3d/room-view";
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
import { buildSceneModel, withFurniture } from "@/lib/3d/scene-model";
import { isLevelVisible, visibleLevelViews } from "@/lib/3d/level-visibility";
import { hiddenLevelIds, isLevelShown, resolveLevels } from "@/lib/3d/levels";
import { selectionWallId } from "@/lib/3d/selection";
import { findSeasonPreset } from "@/lib/3d/season-catalog";

export function ProjectPlanScene({ plan: sourcePlan, furniture, catalog, selection, activeLevelId, onSelect, edits, showOpeningMarkers = false, siteDebug = false, presentation = false, workCut = false, workshopRoomId, fullExport=false }: { plan: ProjectPlan; furniture: FurniturePlacement[]; catalog: FurnitureAssetRef[]; selection: SceneSelection | null; activeLevelId: LevelVisibility; onSelect: (selection: SceneSelection) => void; edits: SceneEdits; showOpeningMarkers?: boolean; siteDebug?: boolean; presentation?: boolean; workCut?: boolean; workshopRoomId?: string | null; fullExport?: boolean }) {
  countRender("ProjectPlanScene");
  const plan = useMemo(() => effectivePlan(sourcePlan, edits), [sourcePlan, edits]);
  // Le bâtiment est mémoïsé indépendamment du mobilier : éditer un meuble conserve les
  // références des murs et des pièces, dont les composants mémoïsés ne se re-rendent pas.
  // Les niveaux affichés sont les niveaux RÉSOLUS (ticket « NIVEAUX ») : ceux du plan, plus ceux
  // ajoutés par l'utilisateur, moins ceux qu'il a supprimés, avec ses renommages, hauteurs et
  // élévations appliqués. Le ProjectPlan lui-même n'est jamais réécrit.
  const levels = useMemo(() => resolveLevels(plan.levels, edits), [plan.levels, edits]);
  const openingPlan = useMemo(() => ({ ...plan, levels }), [plan, levels]);
  const hidden = useMemo(() => fullExport ? [] : hiddenLevelIds(levels), [levels,fullExport]);
  const building = useMemo(() => buildSceneModel(plan, [], levels), [plan, levels]);
  const model = useMemo(() => withFurniture(building, furniture), [building, furniture]);
  // Deux filtres cumulés : le niveau sur lequel on travaille (vue) et les niveaux explicitement
  // masqués (décision persistée).
  const visible = useMemo(() => visibleLevelViews(model, fullExport ? null : activeLevelId).filter((view) => isLevelShown(view.level.id, hidden)), [model, activeLevelId, hidden,fullExport]);
  const visibleLevelIds = useMemo(() => new Set(visible.map((view) => view.level.id)), [visible]);
  const isolatedRoom = useMemo(() => workCut ? plan.rooms.find(r=>r.id===workshopRoomId) : undefined, [workCut, plan.rooms, workshopRoomId]);
  // L'isolation filtrait murs, meubles et escaliers À CHAQUE RENDU, et rendait à chaque fois des
  // objets neufs : `LevelGroup` est mémoïsé sur sa vue, donc TOUTE la géométrie du niveau était
  // reconstruite dès qu'un état sans rapport changeait dans le Studio.
  const displayed = useMemo(() => isolatedRoom ? visible.map(view=>isolateRoomView(view,isolatedRoom,plan.unit)) : visible, [isolatedRoom, visible, plan.unit]);
  const selectedWallId = useMemo(() => selectionWallId(plan, selection), [plan, selection]);
  // Toit et extérieur vivent hors des niveaux : le toit suit la visibilité de SON niveau, tandis que
  // les objets extérieurs (terrain, piscine, végétation) sont au sol et restent visibles quel que
  // soit l'étage affiché — masquer le jardin en montant à l'étage n'aurait aucun sens.
  const roofVisible = edits.roof !== null && isLevelVisible(edits.roof.levelId, fullExport ? null : activeLevelId) && isLevelShown(edits.roof.levelId, hidden);
  // Saison résolue UNE fois ici plutôt que dans chaque ExteriorMesh : la palette est la même pour
  // tous les objets de la scène, et `season` reste ainsi une prop stable pour la mémoïsation.
  const season = useMemo(() => (edits.seasonId ? findSeasonPreset(edits.seasonId) ?? null : null), [edits.seasonId]);
  return <group name="project-plan" userData={{ schemaVersion: plan.schemaVersion }}>
    {displayed.map((view) => <LevelGroup cutRoom={isolatedRoom} key={view.level.id} view={view} unit={plan.unit} catalog={catalog} selection={selection} selectedWallId={selectedWallId} onSelect={onSelect} wallMaterials={edits.wallMaterials} roomMaterials={edits.roomMaterials} furnitureVariants={edits.furnitureVariants} showOpeningMarkers={showOpeningMarkers} materialOverrides={edits.materialOverrides} />)}
    {!isolatedRoom && <DocumentedFacadeElements elements={resolvedFacadeElements(plan).filter(e => !e.levelId || (isLevelVisible(e.levelId, fullExport ? null : activeLevelId) && isLevelShown(e.levelId, hidden)))} finishes={plan.surfaceFinishes ?? []} unit={plan.unit} />}
    {!isolatedRoom && <ReconciledOpeningJoinery plan={openingPlan} visibleLevelIds={visible.map(v => v.level.id)} onSelect={onSelect} />}
    {!presentation && <ArchitecturalResolutionHighlight />}
    {!isolatedRoom && <CanonicalElements elements={resolvedPlanElements(plan).filter(e => !e.levelId || (isLevelVisible(e.levelId, fullExport ? null : activeLevelId) && isLevelShown(e.levelId, hidden)))} />}
    {!workCut && <DocumentedSurfaces surfaces={(plan.documentedSurfaces ?? []).filter(s => !s.levelId || (isLevelVisible(s.levelId, fullExport ? null : activeLevelId) && isLevelShown(s.levelId, hidden)))} unit={plan.unit} />}
    {/* Dalles et couvertures du bâtiment reconstruit. Une toiture posée ou retirée par
        l'utilisateur remplace la couverture déduite : ce qui a été décidé prime sur ce qui a été
        supposé. */}
    {!isolatedRoom && <BuildingSurfaces showUpperSlabs={fullExport || (presentation && !!workshopRoomId)} plan={plan} visibleLevelIds={visibleLevelIds} showCovers={!workCut && !edits.roof && !edits.roofDismissed} />}
    {!workCut && edits.roof && roofVisible && <RoofMesh roof={edits.roof} unit={plan.unit} isSelected={selection?.entityType === "roof"} onSelect={onSelect} />}
    {/* L'aménagement extérieur LU SUR LE PLAN DE MASSE (ticket « PLAN DE MASSE / AMÉNAGEMENT ») :
        au sol, hors des niveaux, visible depuis n'importe quel étage — comme le jardin l'est
        réellement. Il ne remplace pas les objets extérieurs posés à la main ci-dessous : les deux
        cohabitent, l'un vient du dossier, l'autre de l'utilisateur. */}
    {!isolatedRoom && plan.site && <SiteGroup site={plan.site} unit={plan.unit} debug={siteDebug} boundaryOverride={edits.boundary} selection={selection} onSelect={onSelect} />}
    {!isolatedRoom && edits.exterior.map((object) => <ExteriorMesh key={object.entityId} object={object} unit={plan.unit} isSelected={selection?.entityType === "exterior" && selection.entityId === object.entityId} season={season} onSelect={onSelect} catalog={catalog} materialOverride={edits.materialOverrides?.[object.entityId]} />)}
  </group>;
}
