import { resolvedPlanOpenings, openingIntersection } from "../architecture/opening-reconciliation.ts";
import { documentedOpeningRepresentation, validReferences } from "../architecture/documented-presentation.ts";
import { openingUsesWall } from "./opening-hosts.ts";
import type { Level, Opening, ProjectPlan } from "../../types";
import type { FurniturePlacement, LevelView, SceneEdits, WallView } from "./types";
import { furnitureForLevel } from "./furniture.ts";
import { applyOpeningEdits, hasOpeningEdits, hasWallEdits, mergeWallTransform } from "./scene-edits.ts";

/** Structure ajoutée/supprimée par l'utilisateur (étape "AUTHORING 3D") réinjectée dans un modèle
 *  déjà construit. S'exécute AVANT withWallEdits/withOpeningEdits : un mur ajouté doit pouvoir être
 *  ensuite édité comme n'importe quel autre. Conserve la référence du modèle quand la structure n'a
 *  pas changé — un projet qui n'a jamais ajouté ni supprimé de mur ne paie donc rien.
 *  Un mur supprimé emporte les ouvertures qu'il hébergeait : la vue du mur disparaît entièrement,
 *  et ses ouvertures avec elle, sans qu'il faille les lister une à une. */
export function withStructureEdits(model: LevelView[], edits: SceneEdits): LevelView[] {
  const { addedWalls, deletedWalls, addedOpenings, deletedOpenings } = edits;
  if (addedWalls.length === 0 && deletedWalls.length === 0 && addedOpenings.length === 0 && deletedOpenings.length === 0) return model;
  const openingsForWall = (wallId: string, base: Opening[]): Opening[] => {
    const added = addedOpenings.filter((opening) => opening.hostWallId === wallId);
    const combined = added.length > 0 ? [...base, ...added] : base;
    const visible = deletedOpenings.length > 0 ? combined.filter((opening) => !deletedOpenings.includes(opening.id)) : combined;
    return visible.length === base.length && added.length === 0 ? base : visible;
  };
  return model.map((view) => {
    const kept = deletedWalls.length > 0 ? view.walls.filter((wallView) => !deletedWalls.includes(wallView.wall.id)) : view.walls;
    const withOpenings = kept.map((wallView) => {
      const openings = openingsForWall(wallView.wall.id, wallView.openings);
      return openings === wallView.openings ? wallView : { ...wallView, openings };
    });
    // Un mur ajouté sans levelId appartient au niveau de base, comme toute entité du plan sans
    // niveau explicite (voir belongsToLevel) — jamais dupliqué sur tous les niveaux.
    const created = addedWalls
      .filter((wall) => belongsToLevel(wall.levelId, view.level.id) && !deletedWalls.includes(wall.id))
      .map((wall) => ({ wall, openings: openingsForWall(wall.id, []) }));
    const walls = created.length > 0 ? [...withOpenings, ...created] : withOpenings;
    const unchanged = walls.length === view.walls.length && walls.every((wallView, index) => wallView === view.walls[index]);
    return unchanged ? view : { ...view, walls };
  });
}

export function planOpenings(plan: ProjectPlan): Opening[] { return [...plan.doors, ...plan.windows, ...plan.openings]; }

const belongsToLevel = (entityLevelId: string | undefined, levelId: string) => !entityLevelId || entityLevelId === levelId;

/** Le mobilier est une couche sœur du ProjectPlan : il référence les niveaux du plan sans y être stocké. */
/** `levels` permet de construire le modèle sur les niveaux RÉSOLUS (plan + niveaux ajoutés/renommés/
 *  déplacés par l'utilisateur, voir levels.ts) plutôt que sur ceux du plan importé. Par défaut,
 *  comportement inchangé : les niveaux du plan. */
export function buildSceneModel(plan: ProjectPlan, furniture: FurniturePlacement[] = [], levels: Level[] = plan.levels): LevelView[] { const resolved = resolvedPlanOpenings({...plan, levels}); const ids = new Set(resolved.map(r => r.id)); const openings = planOpenings(plan).filter(o => !ids.has(o.id)).map(opening => documentedOpeningRepresentation(opening, plan)); return levels.map((level) => { const walls: WallView[] = plan.walls.filter((wall) => belongsToLevel(wall.levelId, level.id)).map((wall) => ({ wall: (() => { const finish = plan.surfaceFinishes?.find(f => f.targetSurface.kind === "wall" && f.targetSurface.id === wall.id && f.confidence >= .8 && validReferences(f.sources)); return finish ? { ...wall, documentaryFinish: finish } : wall; })(), openings: [...openings.filter((opening) => openingUsesWall(opening, wall.id) && belongsToLevel(opening.levelId, level.id)), ...resolved.flatMap(r => { const cut = openingIntersection(r, wall, {...plan, levels}); return cut ? [cut] : []; })] })); return { level, walls, rooms: plan.rooms.filter((room) => belongsToLevel(room.levelId, level.id)), furniture: furniture.filter((item) => belongsToLevel(item.levelId, level.id)), facadeSpans: (plan.facadeSpans ?? []).filter((span) => belongsToLevel(span.levelId, level.id) && span.height !== undefined), stairs: plan.stairs.filter((stair) => belongsToLevel(stair.levelId, level.id) && (stair.steps?.length ?? 0) > 0 && stair.riserHeight !== undefined) }; }); }

export function entityDependents(plan: ProjectPlan, entityId: string, furniture: FurniturePlacement[] = []): string[] {
  const openings = planOpenings(plan);
  const wall = plan.walls.find((candidate) => candidate.id === entityId);
  if (wall) return [wall.id, ...openings.filter((opening) => openingUsesWall(opening, wall.id)).map((opening) => opening.id)];
  const opening = openings.find((candidate) => candidate.id === entityId);
  if (opening) return [opening.id, ...plan.walls.filter(w => openingUsesWall(opening, w.id)).map(w => w.id)];
  const room = plan.rooms.find((candidate) => candidate.id === entityId);
  if (room) return [room.id];
  const placement = furniture.find((candidate) => candidate.entityId === entityId);
  if (placement) return [placement.entityId];
  const level = plan.levels.find((candidate) => candidate.id === entityId);
  if (level) return [level.id, ...plan.walls.filter((candidate) => belongsToLevel(candidate.levelId, level.id)).map((candidate) => candidate.id), ...plan.rooms.filter((candidate) => belongsToLevel(candidate.levelId, level.id)).map((candidate) => candidate.id), ...openings.filter((candidate) => belongsToLevel(candidate.levelId, level.id)).map((candidate) => candidate.id), ...furniture.filter((candidate) => belongsToLevel(candidate.levelId, level.id)).map((candidate) => candidate.entityId)];
  return [];
}

/** Réinjecte une couche mobilier dans un modèle déjà construit en conservant les références
 *  des murs et des pièces : éditer un meuble ne re-rend jamais le bâtiment. */
export function withFurniture(model: LevelView[], furniture: FurniturePlacement[]): LevelView[] { return model.map((view) => ({ ...view, furniture: furnitureForLevel(furniture, view.level.id) })); }

/** Une ouverture ne dépend que de son mur hôte : seule la vue de ce mur change de référence,
 *  ce qui laisse les autres murs, les pièces et les niveaux non concernés hors de la re-render. */
export function withOpeningEdits(model: LevelView[], edits: SceneEdits): LevelView[] {
  if (!hasOpeningEdits(edits)) return model;
  let modelChanged = false;
  const next = model.map((view) => {
    let levelChanged = false;
    const walls = view.walls.map((wallView) => {
      const openings = applyOpeningEdits(wallView.openings, edits);
      if (openings === wallView.openings) return wallView;
      levelChanged = true;
      return { ...wallView, openings };
    });
    if (!levelChanged) return view;
    modelChanged = true;
    return { ...view, walls };
  });
  return modelChanged ? next : model;
}

/** Un mur n'affecte que sa propre vue : ses ouvertures hébergées suivent via la référence de
 *  `WallView.wall`, sans que leur tableau `openings` change — même garantie que withOpeningEdits,
 *  appliquée au mur plutôt qu'à ses ouvertures. */
export function withWallEdits(model: LevelView[], edits: SceneEdits): LevelView[] {
  if (!hasWallEdits(edits)) return model;
  let modelChanged = false;
  const next = model.map((view) => {
    let levelChanged = false;
    const walls = view.walls.map((wallView) => {
      const override = edits.walls[wallView.wall.id];
      if (!override) return wallView;
      levelChanged = true;
      return { ...wallView, wall: mergeWallTransform(wallView.wall, override) };
    });
    if (!levelChanged) return view;
    modelChanged = true;
    return { ...view, walls };
  });
  return modelChanged ? next : model;
}
