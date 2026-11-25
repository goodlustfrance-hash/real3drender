import { resizeCadRoof } from "./roof-dimensions.ts";
import { applyRoomDefinitions } from "./room-definitions.ts";
import { zoneRoom } from "./furnishing-zones.ts";
import { calibrateDrawing } from "./drawing-calibration.ts";
import type { ProjectPlan, Door, Window } from '../../types/index.ts';
import type { SceneEdits } from './types.ts';
import { applyWallEdits, applyOpeningEdits } from './scene-edits.ts';
import { resolveLevels } from './levels.ts';
import { reconstructBuilding } from '../building/reconstruct.ts';

/** Same local geometry for the review, Studio surfaces and capture. No source mutation or paid analysis. */
const cache = new WeakMap<ProjectPlan, { dependencies: unknown[]; plan: ProjectPlan }>();
export function effectivePlan(source: ProjectPlan, edits: SceneEdits): ProjectPlan {
  const dependencies = [edits.cadRoofDimensions, edits.roomDefinitions, edits.furnishingZones, edits.drawingCalibration, edits.walls, edits.openings, edits.buildingReview, edits.addedWalls, edits.deletedWalls, edits.addedOpenings, edits.deletedOpenings, edits.levels, edits.addedLevels, edits.deletedLevels];
  const previous = cache.get(source);
  if (previous && dependencies.every((d, i) => d === previous.dependencies[i])) return previous.plan;
  const reconstructed = buildEffectivePlan(source, edits);
  const built = Object.keys(edits.cadRoofDimensions ?? {}).length && reconstructed.cadRoofs
    ? { ...reconstructed, cadRoofs: reconstructed.cadRoofs.map(roof => edits.cadRoofDimensions?.[roof.id]
      ? resizeCadRoof(roof, edits.cadRoofDimensions[roof.id], reconstructed.unit) : roof) } : reconstructed;
  // Furnishing zones add only selectable floor regions after reconstruction: no walls, covers or architectural claims.
  const zones = (edits.furnishingZones ?? []).filter(z => built.levels.some(l => l.id === z.levelId));
  const rooms = applyRoomDefinitions(zones.length ? [...built.rooms, ...zones.map(zoneRoom)] : built.rooms, edits.roomDefinitions);
  const plan = rooms === built.rooms ? built : { ...built, rooms };
  cache.set(source, { dependencies, plan });
  return plan;
}
function buildEffectivePlan(source: ProjectPlan, edits: SceneEdits): ProjectPlan {
  source=calibrateDrawing(source,edits.drawingCalibration);
  const changed = edits.drawingCalibration || Object.keys(edits.walls).length || Object.keys(edits.openings).length || Object.keys(edits.buildingReview ?? {}).length
    || edits.addedWalls.length || edits.deletedWalls.length || edits.addedOpenings.length || edits.deletedOpenings.length
    || Object.keys(edits.levels).length || edits.addedLevels.length || edits.deletedLevels.length;
  if (!changed) return source;
  const levels = resolveLevels(source.levels, edits);
  const ids = new Set(levels.map(l => l.id));
  const openings = applyOpeningEdits([...source.doors, ...source.windows, ...source.openings], edits).map(o => {
    const hostId = edits.openings[o.id]?.hostWallId;
    if (!hostId) return o;
    const wall = [...source.walls, ...edits.addedWalls].find(w => w.id === hostId);
    return { ...o, levelId: wall?.levelId, hostBindings: undefined };
  });
  const excludedSurfaceIds = new Set(Object.entries(edits.buildingReview ?? {}).filter(([, decision]) => decision.action === "ignore").map(([id]) => id));
  const result = reconstructBuilding({ ...source, building: undefined, levels,
    walls: applyWallEdits(source.walls, edits).filter(w => !w.levelId || ids.has(w.levelId)),
    doors: openings.filter((o): o is Door => o.type === 'door'), windows: openings.filter((o): o is Window => o.type === 'window'), openings: openings.filter(o => o.type === 'opening'),
    detectedElements: source.detectedElements.map(e => edits.buildingReview?.[e.id] ? { ...e, metadata: { ...e.metadata, cadStatus: `${edits.buildingReview[e.id].action}-by-user`, geometryStatus:`${edits.buildingReview[e.id].action}-by-user`, reviewReason: edits.buildingReview[e.id].reason ?? '' } } : e),
  }, { excludedSurfaceIds });
  // Ignoring a classified cell is an explicit, reversible decision. Its source polygon remains in the original plan.
  if (result.building) {
    result.building.unresolved = result.building.unresolved.filter(e => edits.buildingReview?.[e.id]?.action !== 'ignore');
  }
  return result;
}
