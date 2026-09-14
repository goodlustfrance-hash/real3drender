import type { Opening } from '../../types/index.ts';

/** Geometry cannot settle a question about existence or hosting. A provisional
 * height can be visualized; a hypothetical door cannot silently become a hole.
 * Legacy undifferentiated reservations remain conservative, for every provider. */
export function openingEvidenceBlock(opening: Opening): string | undefined {
  if (opening.reconstructionStatus === 'unresolved') return opening.reconstructionNote ?? 'Ouverture non résolue';
  if (opening.canonical?.physicalStatus === 'ambiguous') return 'Mur hôte ambigu';
  if (opening.reconstructionStatus !== 'needs_confirmation') return undefined;
  const concerns = opening.reconstructionConcerns ?? ['existence'];
  if (concerns.some(c => c === 'existence' || c === 'host' || c === 'semantic')) return opening.reconstructionNote ?? 'Existence ou rattachement à confirmer';
  return undefined;
}
