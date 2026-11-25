import type { Coordinate, ProjectPlan, SitePlan } from '../../types/index.ts';

export class SiteRebuildRegistrationError extends Error {
  constructor() { super('SITE_FRAME_CHANGED_RECONCILIATION_REQUIRED'); }
}

const frame = (plan: ProjectPlan) => JSON.stringify({
  unit: plan.unit, coordinates: plan.coordinateSystem,
  levels: plan.levels.map(level => ({ id: level.id, z: level.elevationZ })),
  walls: plan.walls.map(wall => ({ start: wall.start, end: wall.end, level: wall.levelId })),
});

/** A rebuild may omit the site; an explicit new site (including an empty one) wins.
 * Only this rebuild boundary preserves omissions. Ordinary editing can still remove a site. */
export function preserveRebuiltSite(previous: ProjectPlan | null, next: ProjectPlan): ProjectPlan {
  const site = previous?.site;
  if (!previous || !site || next.site) return next;
  if (frame(previous) === frame(next)) return { ...next, site: structuredClone(site) };
  if (!site.parcel && !site.boundary && !site.pools.length && !site.surfaces.length && !site.landscape.length && !site.pergolas.length) return next;

  // The *same primary drawing*, not a similar building extent, establishes an XY transform.
  // This does not validate either metric scale: it only keeps existing site geometry with it.
  const ground = previous.levels.find(level => level.index === 0 && level.role !== 'roof') ?? previous.levels[0];
  const oldSource = previous.architecturalSources?.levels.find(level => level.levelId === ground?.id);
  const newSource = next.architecturalSources?.levels.find(level => level.levelId === ground?.id);
  const oldPdf = oldSource?.plan.pdfEvidence, newPdf = newSource?.plan.pdfEvidence;
  const directPdfFrame = (plan: ProjectPlan, metresPerPoint: number) => {
    const c = plan.coordinateSystem, t = c.imageToPlan;
    return plan.unit === 'm' && c.unit === 'm' && c.positiveX === 'right' && c.positiveY === 'down'
      && c.origin.x === 0 && c.origin.y === 0 && c.axisX.x === 1 && c.axisX.y === 0 && c.axisY.x === 0 && c.axisY.y === 1
      && t?.rotationDegrees === 0 && t.offsetX === 0 && t.offsetY === 0
      && Math.abs(t.scaleX - metresPerPoint) < 1e-10 && Math.abs(t.scaleY - metresPerPoint) < 1e-10;
  };
  if (!oldSource || !newSource || !oldPdf || !newPdf || previous.unit !== 'm' || next.unit !== 'm'
    || !Number.isFinite(oldPdf.metresPerPoint) || oldPdf.metresPerPoint <= 0
    || !Number.isFinite(newPdf.metresPerPoint) || newPdf.metresPerPoint <= 0
    || oldPdf.page !== newPdf.page || oldPdf.segments.length < 8
    || JSON.stringify(oldPdf.segments) !== JSON.stringify(newPdf.segments)
    || next.levels.find(level => level.id === ground.id)?.elevationZ !== ground.elevationZ
    || !directPdfFrame(oldSource.plan, oldPdf.metresPerPoint) || !directPdfFrame(newSource.plan, newPdf.metresPerPoint)
    || ![oldSource.offset.x, oldSource.offset.y, newSource.offset.x, newSource.offset.y].every(Number.isFinite)) {
    throw new SiteRebuildRegistrationError();
  }
  const scale = newPdf.metresPerPoint / oldPdf.metresPerPoint;
  if (Math.abs(scale - 1) > 1e-10 && site.boundary?.openings.some(opening => opening.widthStatus === 'measured')) {
    // A printed gate width cannot change merely because the floor-plan scale changed.
    throw new SiteRebuildRegistrationError();
  }
  const offset = { x: newSource.offset.x - oldSource.offset.x * scale, y: newSource.offset.y - oldSource.offset.y * scale };
  const point = (p: Coordinate): Coordinate => ({ ...p, x: p.x * scale + offset.x, y: p.y * scale + offset.y });
  const polygon = (points: Coordinate[]) => points.map(point);
  const size = (dimensions: { width: number; height: number }) => ({ width: dimensions.width * scale, height: dimensions.height * scale });
  const moved: SitePlan = {
    ...site,
    metresPerPoint: site.metresPerPoint * scale,
    // Neither previous fit percentages nor old scale matches certify a newly rebuilt model.
    scaleMatches: 0,
    nominalDeviation: site.nominalMetresPerPoint ? Math.abs(site.metresPerPoint * scale / site.nominalMetresPerPoint - 1) : null,
    registration: { offset: point(site.registration.offset), matchRatio: 0, margin: 0, drawn: size(site.registration.drawn), built: size(site.registration.built) },
    rebuildRegistration: { page: oldPdf.page, scale, offset, method: 'identical-primary-pdf-traces' },
    pools: site.pools.map(pool => ({ ...pool, polygon: polygon(pool.polygon), length: pool.length * scale, width: pool.width * scale })),
    surfaces: site.surfaces.map(surface => ({ ...surface, polygon: polygon(surface.polygon), ...(surface.holes ? { holes: surface.holes.map(polygon) } : {}) })),
    landscape: site.landscape.map(zone => ({ ...zone, polygon: polygon(zone.polygon), position: point(zone.position), spread: zone.spread * scale })),
    pergolas: site.pergolas.map(pergola => ({ ...pergola, polygon: polygon(pergola.polygon) })),
    ...(site.parcel ? { parcel: { ...site.parcel, polygon: polygon(site.parcel.polygon), holes: site.parcel.holes.map(polygon), areaM2: site.parcel.areaM2 * scale * scale,
      boundaryThickness: site.parcel.boundaryThickness === null ? null : site.parcel.boundaryThickness * scale,
      platform: site.parcel.platform ? { ...site.parcel.platform, polygon: polygon(site.parcel.platform.polygon) } : null } } : {}),
    ...(site.boundary ? { boundary: { ...site.boundary, thickness: site.boundary.thickness * scale, totalLength: site.boundary.totalLength * scale,
      runs: site.boundary.runs.map(run => ({ start: point(run.start), end: point(run.end) })),
      openings: site.boundary.openings.map(opening => ({ ...opening, start: point(opening.start), end: point(opening.end), center: point(opening.center), width: opening.width * scale })) } } : {}),
  };
  // Heights, depths and vertical datum are already metric documentary values, never XY pixels.
  return { ...next, site: moved };
}
