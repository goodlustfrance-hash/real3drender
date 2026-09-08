import type { ProjectPlan } from "../../types";
import type { FurniturePlacement, LevelView, SceneEdits, SceneNode, SceneRegistry } from "./types";
import { buildSceneModel, entityDependents, planOpenings, withOpeningEdits, withWallEdits } from "./scene-model.ts";
import { createSceneEdits } from "./scene-edits.ts";
import { cachedWallSegmentation } from "./geometry-cache.ts";
import { openingWallFillers, wallExtrusionDimensions } from "./geometry.ts";

const node = (levelId: string, name: string, kind: SceneNode["kind"], entityId: string, parentId?: string): SceneNode => ({ id: `${levelId}::${name}`, name, kind, entityId, levelId, parentId });

function levelNodes(view: LevelView, unit: ProjectPlan["unit"]): SceneNode[] {
  const levelId = view.level.id;
  const nodes: SceneNode[] = [node(levelId, levelId, "level", levelId)];
  view.rooms.forEach((room) => nodes.push(node(levelId, room.id, "room-surface", room.id, `${levelId}::${levelId}`)));
  view.furniture.forEach((item) => nodes.push(node(levelId, item.entityId, "furniture", item.entityId, `${levelId}::${levelId}`)));
  view.walls.forEach(({ wall, openings }) => {
    const wallNodeId = `${levelId}::${wall.id}`;
    nodes.push(node(levelId, wall.id, "wall", wall.id, `${levelId}::${levelId}`));
    const dimensions = wallExtrusionDimensions(wall, unit);
    const segmented = cachedWallSegmentation(wall, openings, unit);
    segmented.segments.forEach((segment) => nodes.push(node(levelId, segment.id, "wall-segment", wall.id, wallNodeId)));
    segmented.validOpenings.forEach((opening) => {
      openingWallFillers(opening, dimensions.height).forEach((filler) => nodes.push(node(levelId, openings.find(o => o.id === opening.id)?.hostWallId === wall.id ? filler.id : `${wall.id}:${filler.id}`, filler.kind === "sill" ? "wall-sill" : "wall-lintel", wall.id, wallNodeId)));
      if (openings.find(o => o.id === opening.id)?.hostWallId !== wall.id) return;
      nodes.push(node(levelId, opening.id, "opening", opening.id, wallNodeId));
      nodes.push(node(levelId, `${opening.id}:pane`, "opening-pane", opening.id, `${levelId}::${opening.id}`));
    });
  });
  return nodes;
}

/** `edits` ne change jamais la liste des entités (identités, dépendances) : seule la forme
 *  des nœuds de segmentation (segments, allèges, linteaux) doit refléter le mur/l'ouverture édités. */
export function buildSceneRegistry(plan: ProjectPlan, furniture: FurniturePlacement[] = [], edits: SceneEdits = createSceneEdits()): SceneRegistry {
  const model = withOpeningEdits(withWallEdits(buildSceneModel(plan, furniture), edits), edits);
  const nodes = model.flatMap((view) => levelNodes(view, plan.unit));
  const nodesByEntity = new Map<string, SceneNode[]>();
  nodes.forEach((item) => { const bucket = nodesByEntity.get(item.entityId); if (bucket) bucket.push(item); else nodesByEntity.set(item.entityId, [item]); });
  const entityIds = [...plan.levels.map((level) => level.id), ...plan.walls.map((wall) => wall.id), ...plan.rooms.map((room) => room.id), ...planOpenings(plan).map((opening) => opening.id), ...furniture.map((item) => item.entityId)];
  const dependents = new Map<string, string[]>(entityIds.map((entityId) => [entityId, entityDependents(plan, entityId, furniture)]));
  return { nodes, nodesByEntity, dependents };
}

export function invalidateEntity(registry: SceneRegistry, entityId: string): string[] {
  const impacted = registry.dependents.get(entityId);
  if (!impacted) return [];
  const ids = new Set<string>();
  impacted.forEach((dependentId) => (registry.nodesByEntity.get(dependentId) ?? []).forEach((item) => ids.add(item.id)));
  return [...ids].sort();
}

export function invalidatedNodes(registry: SceneRegistry, entityId: string): SceneNode[] { const ids = new Set(invalidateEntity(registry, entityId)); return registry.nodes.filter((item) => ids.has(item.id)); }

export function registrySize(registry: SceneRegistry): number { return registry.nodes.length; }
