import type { Opening } from "../../types/index.ts";

export const openingUsesWall = (opening: Opening, wallId: string): boolean =>
  opening.canonical?.physicalStatus !== "ambiguous" &&
  (opening.hostWallId === wallId || Boolean(opening.hostBindings?.some(b => b.hostWallId === wallId)));

/** One semantic opening can cut several ambiguous bands, without creating several panes. */
export function openingsOnWall(openings: Opening[], wallId: string): Opening[] {
  return openings.filter(o => openingUsesWall(o, wallId)).map(o => {
    if (o.hostWallId === wallId) return o;
    const binding = o.hostBindings!.find(b => b.hostWallId === wallId)!;
    const primary = o.hostBindings!.find(b => b.hostWallId === o.hostWallId);
    const delta = primary && o.positionOnWall !== undefined && primary.positionOnWall !== undefined
      ? (o.positionOnWall - primary.positionOnWall) * primary.wallLength / binding.wallLength : 0;
    const widthDelta = primary?.width !== undefined && o.width !== undefined ? o.width - primary.width : 0;
    return { ...o, hostWallId: wallId, position: binding.position,
      positionOnWall: binding.positionOnWall === undefined ? undefined : binding.positionOnWall + delta,
      width: binding.width === undefined ? o.width : binding.width + widthDelta };
  });
}
