import type { Opening, Wall } from '../../types/index.ts';
import type { BuildingReviewDecision } from './types.ts';

const FIELDS = new Set(['existence', 'host', 'type', 'dimensions', 'semantic', 'role', 'level-height']);
export function isBuildingReviewDecision(value: unknown): value is BuildingReviewDecision {
  if (!value || typeof value !== 'object') return false;
  const d = value as BuildingReviewDecision;
  return ['opening', 'wall', 'element', 'room'].includes(d.kind) && ['confirm', 'ignore'].includes(d.action)
    && Array.isArray(d.fields) && d.fields.every(f => FIELDS.has(f))
    && typeof d.confirmedAt === 'string' && Number.isFinite(Date.parse(d.confirmedAt))
    && (d.action === 'ignore' ? typeof d.reason === 'string' && d.reason.trim().length >= 3 : d.fields.length > 0);
}

/** An explicit decision is a user assertion; original provenance and source notes survive. */
export function reviewOpening(opening: Opening, decision?: BuildingReviewDecision): Opening {
  if (!decision || decision.kind !== 'opening' || decision.action !== 'confirm') return opening;
  const remaining = (opening.reconstructionConcerns ?? (['needs_confirmation', 'unresolved'].includes(opening.reconstructionStatus ?? '') ? ['existence'] : []))
    .filter(field => !decision.fields.includes(field)) as Opening['reconstructionConcerns'];
  return { ...opening, reconstructionConcerns: remaining,
    reconstructionStatus: remaining?.length ? 'needs_confirmation' : 'inferred',
    userConfirmation: { fields: decision.fields, confirmedAt: decision.confirmedAt, source: 'user' },
    ...(decision.fields.includes('dimensions') ? { heightStatus: 'known' as const } : {}),
    ...(decision.fields.includes('host') && opening.canonical ? { canonical: { ...opening.canonical, physicalStatus: 'confirmed' as const } } : {}),
  };
}
export function reviewWall(wall: Wall, decision?: BuildingReviewDecision): Wall {
  if (!decision || decision.kind !== 'wall' || decision.action !== 'confirm') return wall;
  const role = decision.fields.includes('role') ? 'wall' : wall.architecturalRole;
  return { ...wall, architecturalRole: role,
    ...(decision.fields.includes("dimensions") ? {heightStatus:"known" as const} : {}),
    reconstructionStatus: role === 'unconfirmed' ? 'needs_confirmation' : 'inferred',
    userConfirmation: { fields: decision.fields, confirmedAt: decision.confirmedAt, source: 'user' },
  };
}
