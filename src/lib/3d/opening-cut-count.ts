import type { ProjectPlan } from "../../types/index.ts";
import { buildSceneModel } from "./scene-model.ts";
import { segmentWallWithOpenings } from "./geometry.ts";

/** Counts physical openings accepted by the renderer, once across all canonical hosts.
 * Does not infer dimensions, modify evidence, or include standalone facade spans. */
export function countCutOpenings(plan: ProjectPlan): number {
  const accepted = new Set<string>();
  for (const level of buildSceneModel(plan)) for (const { wall, openings } of level.walls) {
    for (const opening of segmentWallWithOpenings(wall, openings, plan.unit).validOpenings) accepted.add(opening.id);
  }
  return accepted.size;
}
