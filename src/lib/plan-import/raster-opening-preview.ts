import type { Opening, ProjectPlan } from '../../types/index.ts';
import { DEFAULT_BAY_HEIGHT_M, DEFAULT_DOOR_HEIGHT_M, DEFAULT_WINDOW_HEIGHT_M, DEFAULT_WINDOW_SILL_M } from '../building/opening-completion.ts';
import { openingEvidenceBlock } from '../building/opening-evidence.ts';

/** Applied only to the local filled-masonry candidate, before canonicalization. XY comes
 * from the drawing. Missing vertical dimensions remain explicitly provisional. Existing
 * canonical/documentary joinery and uncertain symbols must never acquire invented cuts. */
export function withRasterOpeningPreview(plan: ProjectPlan): ProjectPlan {
  if (plan.unit !== 'm') return plan;
  const wallById = new Map(plan.walls.map(w => [w.id, w]));
  const complete = <T extends Opening>(o: T): T => {
    if (o.canonical || o.documentaryOpening || o.height !== undefined || openingEvidenceBlock(o)) return o;
    if (!['glazing', 'swing', 'double-swing'].includes(o.drawnSymbol ?? '') || !['door', 'window'].includes(o.type)) return o;
    const wall = wallById.get(o.hostWallId ?? '');
    if (!wall || !Number.isFinite(wall.height) || wall.height <= 0) return o;
    const sill = o.elevationZ ?? (o.type === 'window' ? DEFAULT_WINDOW_SILL_M : 0);
    const defaultHeight = o.type === 'window' ? DEFAULT_WINDOW_HEIGHT_M : o.drawnSymbol === 'glazing' ? DEFAULT_BAY_HEIGHT_M : DEFAULT_DOOR_HEIGHT_M;
    const height = Math.min(defaultHeight, wall.height - sill - .1);
    if (!Number.isFinite(sill) || sill < 0 || height < .4) return o;
    return { ...o, height, elevationZ: sill, heightStatus: 'preview-default',
      reconstructionStatus: 'needs_confirmation', reconstructionConcerns: ['dimensions'],
      reconstructionNote: `${o.reconstructionNote ?? 'Ouverture lue sur le dessin'}. Hauteur et allège d’aperçu à recouper avec les façades et la nomenclature.` };
  };
  return { ...plan, doors: plan.doors.map(complete), windows: plan.windows.map(complete), openings: plan.openings.map(complete) };
}
