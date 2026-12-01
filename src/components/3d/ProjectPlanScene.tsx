"use client";
import { effectivePlan } from "@/lib/3d/effective-plan";
import { useMemo } from "react";
import { countRender } from "./StudioProbe";
import type { ProjectPlan } from "@/types";
import type { FurnitureAssetRef, FurniturePlacement, LevelVisibility, SceneEdits, SceneSelection } from "@/lib/3d/types";
import { ceilingSlabLevels, contextView, isolateRoomView, voidRoomsAbove } from "@/lib/3d/room-view";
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
import { CadRoofs } from "@/components/3d/CadRoofs";

const ignoreSelection = () => {};

export function ProjectPlanScene({ plan: sourcePlan, furniture, catalog, selection, activeLevelId, onSelect, edits, showOpeningMarkers = false, siteDebug = false, presentation = false, workCut = false, workshopRoomId, fullExport=false, roomView = "cut", openTop = false }: { plan: ProjectPlan; furniture: FurniturePlacement[]; catalog: FurnitureAssetRef[]; selection: SceneSelection | null; activeLevelId: LevelVisibility; onSelect: (selection: SceneSelection) => void; edits: SceneEdits; showOpeningMarkers?: boolean; siteDebug?: boolean; presentation?: boolean; workCut?: boolean; workshopRoomId?: string | null; fullExport?: boolean; roomView?: "top" | "cut" | "interior"; /** Toiture, couvertures et planchers hauts ôtés : le survol intérieur d'une vidéo de visite. */ openTop?: boolean }) {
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
  const interior = !!isolatedRoom && roomView === "interior";
  // VUE INTÉRIEURE : CE QUI ENTOURE LA PIÈCE. Le reste du niveau — aperçu par une porte ou par un
  // côté ouvert, le coin feu depuis le séjour — et le volume qui continue au-dessus quand l'étage
  // est un vide (séjour en double hauteur). Sans eux, chaque porte et chaque côté ouvert montrait
  // le fond de la scène : de grandes « plaques » unies au milieu de la pièce. Rien de cela n'est
  // cliquable ni découpé : on le voit, on ne l'édite pas depuis cette pièce.
  const context = useMemo(() => {
    if (!interior || !isolatedRoom) return [];
    const own = model.find((view) => view.level.id === isolatedRoom.levelId);
    const shell = displayed.find((view) => view.level.id === isolatedRoom.levelId);
    const around = own && shell ? [{ view: contextView(own, shell, isolatedRoom, plan.unit), room: undefined }] : [];
    const above = voidRoomsAbove(isolatedRoom, plan.rooms, levels).flatMap((voidRoom) => {
      const view = model.find((candidate) => candidate.level.id === voidRoom.levelId);
      return view ? [{ view: { ...isolateRoomView(view, voidRoom, plan.unit), rooms: [] }, room: voidRoom }] : [];
    });
    return [...around, ...above];
  }, [interior, isolatedRoom, model, displayed, plan.rooms, levels, plan.unit]);
  const shellWallIds = useMemo(() => isolatedRoom ? new Set(displayed.flatMap((view) => view.walls.map(({ wall }) => wall.id))) : undefined, [isolatedRoom, displayed]);
  // Vue intérieure : les menuiseries de la pièce ET de ce qu'on aperçoit autour, pas celles de toute la maison.
  const shownWallIds = useMemo(() => interior && shellWallIds ? new Set([...shellWallIds, ...context.flatMap(({ view }) => view.walls.map(({ wall }) => wall.id))]) : undefined, [interior, shellWallIds, context]);
  // Niveaux dont on montre les menuiseries, les garde-corps et le plafond.
  const detailLevelIds = useMemo(() => isolatedRoom?.levelId
    ? [isolatedRoom.levelId, ...(interior ? context.map(({ view }) => view.level.id) : [])].filter((id, index, all) => all.indexOf(id) === index)
    : visible.map((view) => view.level.id), [isolatedRoom, interior, context, visible]);
  const roomLevelIds = useMemo(() => new Set(isolatedRoom?.levelId ? [isolatedRoom.levelId] : []), [isolatedRoom]);
  const ceilingLevelIds = useMemo(() => new Set(interior ? ceilingSlabLevels(levels, roomLevelIds) : []), [interior, levels, roomLevelIds]);
  const selectedWallId = useMemo(() => selectionWallId(plan, selection), [plan, selection]);
  // Toit et extérieur vivent hors des niveaux : le toit suit la visibilité de SON niveau, tandis que
  // les objets extérieurs (terrain, piscine, végétation) sont au sol et restent visibles quel que
  // soit l'étage affiché — masquer le jardin en montant à l'étage n'aurait aucun sens.
  const roofVisible = edits.roof !== null && isLevelVisible(edits.roof.levelId, fullExport ? null : activeLevelId) && isLevelShown(edits.roof.levelId, hidden);
  // Saison résolue UNE fois ici plutôt que dans chaque ExteriorMesh : la palette est la même pour
  // tous les objets de la scène, et `season` reste ainsi une prop stable pour la mémoïsation.
  const season = useMemo(() => (edits.seasonId ? findSeasonPreset(edits.seasonId) ?? null : null), [edits.seasonId]);
  return <group name="project-plan" userData={{ schemaVersion: plan.schemaVersion }}>
    {displayed.map((view) => <LevelGroup cutRoom={isolatedRoom} cutTops={!interior} key={view.level.id} view={view} unit={plan.unit} catalog={catalog} selection={selection} selectedWallId={selectedWallId} onSelect={onSelect} wallMaterials={edits.wallMaterials} wallPlinths={edits.wallPlinths} roomMaterials={edits.roomMaterials} furnitureVariants={edits.furnitureVariants} furnitureFinishes={edits.furnitureFinishes} showOpeningMarkers={showOpeningMarkers} materialOverrides={edits.materialOverrides} />)}
    {context.map(({ view, room }) => <LevelGroup key={`context-${view.level.id}-${room?.id ?? "around"}`} cutRoom={room} contextOnly view={view} unit={plan.unit} catalog={catalog} selection={null} selectedWallId={null} onSelect={ignoreSelection} wallMaterials={edits.wallMaterials} wallPlinths={edits.wallPlinths} roomMaterials={edits.roomMaterials} furnitureVariants={edits.furnitureVariants} furnitureFinishes={edits.furnitureFinishes} materialOverrides={edits.materialOverrides} />)}
    {!isolatedRoom && <DocumentedFacadeElements elements={resolvedFacadeElements(plan).filter(e => !e.levelId || (isLevelVisible(e.levelId, fullExport ? null : activeLevelId) && isLevelShown(e.levelId, hidden)))} finishes={plan.surfaceFinishes ?? []} unit={plan.unit} selection={selection} onSelect={onSelect} surfaceMaterials={edits.surfaceMaterials} materialOverrides={edits.materialOverrides} />}
    {/* Les menuiseries rapprochées du dossier. Dans la vue d'une pièce, celles de SES murs, coupées
        avec eux côté caméra ; en vue intérieure, aussi celles qu'on aperçoit autour, non cliquables.
        Absentes, chaque fenêtre et chaque porte n'était qu'un trou sur le fond de la scène. */}
    <ReconciledOpeningJoinery plan={openingPlan} visibleLevelIds={detailLevelIds} onSelect={onSelect} hostIds={isolatedRoom ? (interior ? shownWallIds : shellWallIds) : undefined} selectableHostIds={interior ? shellWallIds : undefined} cutRoom={isolatedRoom} />
    {!presentation && <ArchitecturalResolutionHighlight />}
    {(!isolatedRoom || interior) && <CanonicalElements elements={resolvedPlanElements(plan).filter(e => !e.levelId || (isolatedRoom ? detailLevelIds.includes(e.levelId) : (isLevelVisible(e.levelId, fullExport ? null : activeLevelId) && isLevelShown(e.levelId, hidden))))} />}
    {!workCut && <DocumentedSurfaces surfaces={(plan.documentedSurfaces ?? []).filter(s => !s.levelId || (isLevelVisible(s.levelId, fullExport ? null : activeLevelId) && isLevelShown(s.levelId, hidden)))} unit={plan.unit}  selection={selection} onSelect={onSelect} surfaceMaterials={edits.surfaceMaterials} materialOverrides={edits.materialOverrides} />}
    {/* Dalles et couvertures du bâtiment reconstruit. Une toiture posée ou retirée par
        l'utilisateur remplace la couverture déduite : ce qui a été décidé prime sur ce qui a été
        supposé. */}
    {/* LA COUVERTURE NEUTRE NE FERME PAS LA MAQUETTE DE TRAVAIL. Déduite faute de toiture documentée,
        elle posait un couvercle gris sur tout bâtiment fermé : à l'ouverture, le Studio montrait une
        boîte, et rien de l'intérieur qu'on vient y aménager. Elle n'apparaît plus que là où l'on
        regarde le bâtiment fini — présentation, rendu, export. Une toiture lue sur le dossier ou
        posée par l'utilisateur reste visible partout (CadRoofs, RoofMesh ci-dessous). */}
    {!isolatedRoom && <BuildingSurfaces showUpperSlabs={(fullExport || presentation) && !openTop} plan={plan} visibleLevelIds={visibleLevelIds} showCovers={(fullExport || presentation) && !openTop && !workCut && !edits.roof && !edits.roofDismissed} selection={selection} onSelect={onSelect} surfaceMaterials={edits.surfaceMaterials} materialOverrides={edits.materialOverrides} />}
    {/* LES TOITS LUS SUR LES PLANS D'ÉTAGE (cad-roofs.ts) : posés sur le niveau qu'ils couvrent, hors
        de la vue intérieure et de la découpe de travail — comme les couvertures déduites. */}
    {!workCut && !openTop && !edits.roof && !edits.roofDismissed && <CadRoofs roofs={plan.cadRoofs} unit={plan.unit} visibleLevelIds={visibleLevelIds} selection={selection} onSelect={onSelect} surfaceMaterials={edits.surfaceMaterials} materialOverrides={edits.materialOverrides} />}
    {/* Vue intérieure : le sol de la pièce, et son PLAFOND — la dalle de l'étage au-dessus, ou la
        couverture quand rien n'est au-dessus, percée là où l'étage est un vide. */}
    {interior && <BuildingSurfaces plan={plan} visibleLevelIds={roomLevelIds} showUpperSlabs coverLevelIds={ceilingLevelIds} showCovers={!edits.roof && !edits.roofDismissed} selection={selection} onSelect={onSelect} surfaceMaterials={edits.surfaceMaterials} materialOverrides={edits.materialOverrides} />}
    {!workCut && !openTop && edits.roof && roofVisible && <RoofMesh roof={edits.roof} override={edits.materialOverrides?.roof} unit={plan.unit} isSelected={selection?.entityType === "roof"} onSelect={onSelect} />}
    {interior && edits.roof && <RoofMesh roof={edits.roof} override={edits.materialOverrides?.roof} unit={plan.unit} isSelected={false} onSelect={ignoreSelection} />}
    {/* L'aménagement extérieur LU SUR LE PLAN DE MASSE (ticket « PLAN DE MASSE / AMÉNAGEMENT ») :
        au sol, hors des niveaux, visible depuis n'importe quel étage — comme le jardin l'est
        réellement. Il ne remplace pas les objets extérieurs posés à la main ci-dessous : les deux
        cohabitent, l'un vient du dossier, l'autre de l'utilisateur. */}
    {!isolatedRoom && plan.site && <SiteGroup season={season} site={plan.site} unit={plan.unit} debug={siteDebug} boundaryOverride={edits.boundary} selection={selection} onSelect={onSelect} surfaceMaterials={edits.surfaceMaterials} materialOverrides={edits.materialOverrides} />}
    {!isolatedRoom && edits.exterior.map((object) => <ExteriorMesh key={object.entityId} object={object} unit={plan.unit} isSelected={selection?.entityType === "exterior" && selection.entityId === object.entityId} season={season} onSelect={onSelect} catalog={catalog} materialOverride={edits.materialOverrides?.[object.entityId]} />)}
  </group>;
}
