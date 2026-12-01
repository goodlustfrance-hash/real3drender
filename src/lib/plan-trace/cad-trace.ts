import { canonicalCadView } from '../cad/cad-view-raster.ts';
import { rasterizeCanonicalDocument, type CadRasterOptions } from '../cad/cad-raster.ts';
import { canonicalToProjectPlan } from '../cad/canonical-to-plan.ts';
import type { TraceOpening, TraceWall } from './trace-model.ts';

/** LES MURS MESURÉS D'UNE PLANCHE CAO, DANS LE REPÈRE DE SON IMAGE.
 *
 *  Demande d'usage (« fais la meilleure lecture ») : la lecture automatique et le tracé à la main
 *  étaient deux chemins séparés. Un DWG contient pourtant la géométrie exacte : la lecture locale
 *  y mesure les murs, les portes et les fenêtres. Ici ils sont rendus dans le repère de l'image de
 *  fond de l'éditeur — le même document, la même mise en page — pour s'y superposer au trait près.
 *  L'utilisateur part alors des murs LUS, sur le plan, et corrige ce qui doit l'être. Aucune IA,
 *  aucun coût. */
export const CAD_BACKGROUND_RASTER = { width: 3200, height: 2400, padding: 48 } as const satisfies CadRasterOptions;
export interface CadTraceReading { walls: TraceWall[]; openings: TraceOpening[]; warnings: string[]; /** Échelle du repère rendu : celle de l'image de fond telle qu'elle est servie. */ metresPerPixel: number }

export async function readCadTrace(input: { bytes: ArrayBuffer; filename: string; mimeType: string; viewId?: string }): Promise<CadTraceReading | null> {
  const document = await canonicalCadView(input);
  let transform: { minX: number; minY: number; scale: number; offsetX: number; offsetY: number; height: number } | null = null, widthM = 0;
  const image = await rasterizeCanonicalDocument(document, { ...CAD_BACKGROUND_RASTER, onTransform: (value) => { transform = value; }, onExtent: (value) => { widthM = value.widthM; } });
  const placed = transform as { minX: number; minY: number; scale: number; offsetX: number; offsetY: number; height: number } | null;
  if (!image || !placed || !(widthM > 0)) return null;
  const converted = canonicalToProjectPlan(document, { filename: input.filename, mimeType: input.mimeType });
  const geometry = converted.geometry, plan = converted.plan;
  const metresPerPixel = widthM / CAD_BACKGROUND_RASTER.width;
  if (!geometry || plan.walls.length === 0) return { walls: [], openings: [], warnings: converted.warnings, metresPerPixel };
  const perPlanUnit = plan.unit === 'cm' ? .01 : plan.unit === 'mm' ? .001 : 1;
  // Plan → document (inverse de la conversion) → pixel de l'image → mètres de l'éditeur.
  const toTrace = (point: { x: number; y: number }) => {
    const x = point.x / geometry.scale + geometry.offset.x, y = point.y / geometry.scale + geometry.offset.y;
    return { x: (placed.offsetX + (x - placed.minX) * placed.scale) * metresPerPixel, y: (placed.height - placed.offsetY - (y - placed.minY) * placed.scale) * metresPerPixel };
  };
  const walls: TraceWall[] = plan.walls.map((wall) => ({ id: wall.id, start: toTrace(wall.start), end: toTrace(wall.end), thickness: Math.min(1.5, Math.max(.03, (wall.thickness ?? wall.estimatedThickness ?? .2 / perPlanUnit) * perPlanUnit)) }))
    .filter((wall) => Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y) >= .05);
  const hosts = new Set(walls.map((wall) => wall.id));
  const openings: TraceOpening[] = [...plan.doors, ...plan.windows].filter((opening) => opening.hostWallId && hosts.has(opening.hostWallId) && opening.positionOnWall !== undefined && opening.width)
    .map((opening) => ({ id: opening.id, wallId: opening.hostWallId!, type: opening.type as 'door' | 'window', t: Math.min(1, Math.max(0, opening.positionOnWall!)), width: opening.width! * perPlanUnit,
      height: (opening.height ?? (opening.type === 'door' ? 2.1 : 1.25) / perPlanUnit) * perPlanUnit, sill: (opening.elevationZ ?? (opening.type === 'door' ? 0 : .9) / perPlanUnit) * perPlanUnit }));
  return { walls, openings, warnings: converted.warnings, metresPerPixel };
}
