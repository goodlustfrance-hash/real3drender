import { resolvedPlanOpenings } from './opening-reconciliation.ts';
import { resolvedPlanElements } from './resolved-plan-elements.ts';
import { validateReconciledOpenings } from "./facade-opening-check.ts";
import type { ProjectPlan } from '../../types/index.ts';
import { buildSceneModel } from '../3d/scene-model.ts';
import { segmentWallWithOpenings } from '../3d/geometry.ts';
import { validFacadeElement, validReferences } from './documented-presentation.ts';
import { canonicalSurfaceEligibility } from './canonical-elements.ts';
import { waterFeatureEligibility } from './water-feature.ts';

/** A keyword is evidence of a mention, never evidence of a reconstructed object. */
export const ARCHITECTURAL_CATEGORIES = {
  wall: 'Murs', opening: 'Ouvertures', door: 'Portes', window: 'Fenêtres / baies',
  interior_stair: 'Escaliers intérieurs', exterior_stair: 'Escaliers extérieurs',
  terrace: 'Terrasses', roof: 'Toitures', parapet: 'Acrotères', guardrail: 'Garde-corps',
  pergola: 'Pergolas', pool: 'Piscines', water_feature: 'Jacuzzis / bassins', boundary: 'Clôtures', wood: 'Habillage bois',
  stone: 'Pierre', plaster: 'Enduit', colour: 'Couleur documentée', sunshade: 'Brise-soleil',
  attachment: 'Éléments rapportés', joinery: 'Menuiseries visibles', parking: 'Stationnement',
  path: 'Cheminements', planting: 'Massifs', vegetated: 'Zones végétalisées', tree: 'Arbres',
  exterior_level: 'Niveaux extérieurs',
} as const;
export type ArchitecturalCategory = keyof typeof ARCHITECTURAL_CATEGORIES;
export type CompletionState = 'user_resolved' | 'requires_user_resolution' | 'reconstructed' | 'partially_reconstructed' | 'unresolved' | 'missing' | 'intentionally_not_modeled';
export interface ArchitecturalEvidence {
  id: string;
  category: ArchitecturalCategory;
  label: string;
  source: { documentId: string; page: number; text?: string; documentType?: string; x?: number; y?: number };
  state: CompletionState;
  reason: string;
  entityIds?: string[];
  userConfirmation?: { actor:string; confirmedAt:string };
  classification: 'geometry' | 'documented_finish' | 'presentation';
  evidenceKind?: 'mention' | 'element';
}
export interface ArchitecturalCompleteness {
  entries: ArchitecturalEvidence[];
  /** Not finding a keyword is not a negative architectural finding. */
  coverage: Array<{ category: ArchitecturalCategory; status: 'requires_review' | 'reviewed'; reason?: string; sources?: ArchitecturalEvidence['source'][] }>;
  ready: boolean;
}
const terms: Partial<Record<ArchitecturalCategory, RegExp>> = {
  wall: /\bmurs?\b/i, opening: /ouvertures?/i, door: /portes?/i,
  window: /fen[eê]tres?|baies?/i, interior_stair: /escalier.*int[eé]rieur/i,
  exterior_stair: /escalier.*ext[eé]rieur/i, terrace: /terrasses?/i,
  roof: /toitures?|toits?/i, parapet: /acrot[eè]res?/i, guardrail: /garde[ -]?corps/i,
  pergola: /pergolas?/i, pool: /piscines?/i, water_feature: /jacuzzi|\bspa\b|bassins?/i, boundary: /cl[oô]tures?/i,
  wood: /habillage.*bois|lamelles.*bois/i, stone: /pierre/i, plaster: /enduit/i,
  colour: /couleur/i, sunshade: /brise[ -]?soleil/i, attachment: /[eé]l[eé]ment.*rapport[eé]/i,
  joinery: /menuiserie|ch[aâ]ssis/i, parking: /parking|stationnement/i,
  path: /cheminement|all[eé]e/i, planting: /massif|jardini[eè]re/i,
  vegetated: /v[eé]g[eé]tal|gazon/i, tree: /arbre|palmier/i,
  exterior_level: /terrain naturel|niveau ext[eé]rieur/i,
};

export function detectArchitecturalMentions(texts: Array<{ text: string; x: number; y: number }>, documentId: string, page: number): ArchitecturalEvidence[] {
  return texts.flatMap((text, index) => Object.entries(terms).flatMap(([key, expression]) => {
    if (!expression.test(text.text)) return [];
    const category = key as ArchitecturalCategory;
    return [{ id: `${documentId}:${page}:${index}:${category}`, category,
      label: text.text, source: { documentId, page, ...text }, state: 'unresolved' as const, evidenceKind:'mention' as const,
      classification: ['wood', 'stone', 'plaster', 'colour'].includes(category) ? 'documented_finish' as const : 'geometry' as const,
      reason: 'Mention documentaire détectée — emplacement et correspondance 3D à réconcilier entre plans, façades, coupes et nomenclature.' }];
  }));
}

export function buildArchitecturalCompleteness(plan: ProjectPlan, entries: ArchitecturalEvidence[], reviews: ArchitecturalCompleteness['coverage'] = []): ArchitecturalCompleteness {
  const resolvedElements=resolvedPlanElements(plan);
  const reconciledIds=new Set(resolvedElements.filter(e=>e.geometry).flatMap(e=>e.sourceEvidenceIds??[]));
  entries=entries.filter(e=>!reconciledIds.has(e.id));
  for(const opening of resolvedPlanOpenings(plan).filter(o=>o.status==='unresolved')){
    const source=opening.sourceRefs.find(s=>s.documentType==='schedule')??opening.sourceRefs[0];
    if(!source)continue;
    const id=`opening-conflict:${opening.id}`;
    entries=entries.filter(e=>e.id!==id);
    entries.push({id,category:'opening',label:opening.source.joinery?.reference??'Ouverture à confirmer',
      source:{documentId:source.documentId,page:source.page,documentType:source.documentType},
      state:'unresolved',reason:opening.reason,entityIds:[opening.id],classification:'geometry',evidenceKind:'element'});
  }
  const canonicalEntries: ArchitecturalEvidence[] = resolvedElements.map(element => {
    const source = element.sourceRefs[0];
    const categories: Record<string, ArchitecturalCategory> = { WaterFeature:'water_feature', SwimmingPool:'pool', VegetationZone:'vegetated', Planter:'planting', Roof:'roof', RoofTerrace:'roof', Slab:'roof', Parapet:'parapet', Railing:'guardrail', ExteriorStair:'exterior_stair', Stair:'interior_stair', Window:'window', Door:'door', Opening:'opening', SlidingDoor:'window', Wall:'wall', SurfaceFinish:'attachment' };
    const eligibility = canonicalSurfaceEligibility(element);
    const water = !!element.waterFeature;
    return {id:element.id,category:categories[element.type] ?? 'attachment',label:element.label,
      source:{documentId:source?.documentId ?? 'unknown',page:source?.page ?? 0,text:source?.label,documentType:source?.documentType??'unknown'},
      ...(element.userResolution?{userConfirmation:{actor:element.userResolution.actor,confirmedAt:element.userResolution.confirmedAt}}:{}),
      state:element.status==='requires_user_resolution'?'requires_user_resolution':water?'missing':element.status==='unresolved'?'unresolved':eligibility.eligible?'partially_reconstructed':'missing',
      reason:water?(waterFeatureEligibility(element)?'WaterFeature qualifié ; géométrie visible à confirmer par le Studio.':'Emprise ou altitude du bassin non qualifiée.'):element.status==='unresolved'?element.reason:eligibility.eligible?'Emprise rendable ; volume complet et visibilité restent à valider.':eligibility.reason,
      entityIds:[element.id],classification:'geometry',evidenceKind:'element'};
  });
  // Canonical objects replace their source mention, rather than inflating the denominator.
  entries = [...entries.filter(entry => !canonicalEntries.some(e => e.id === entry.id)), ...canonicalEntries];
  const existing = new Set([
    ...plan.walls, ...plan.doors, ...plan.windows, ...plan.openings, ...plan.stairs,
    ...(plan.facadeSpans ?? []), ...(plan.documentedSurfaces ?? []), ...(plan.facadeElements ?? []).filter(validFacadeElement),
    ...(plan.canonicalArchitecture?.elements ?? []),
  ].map(element => element.id));
  const finishIds = new Set<string>();
  for (const finish of plan.surfaceFinishes ?? []) if (existing.has(finish.targetSurface.id) && finish.confidence >= .8 && validReferences(finish.sources)) { existing.add(finish.id); finishIds.add(finish.id); }
  const cutIds = new Set<string>();
  for (const level of buildSceneModel(plan)) for (const view of level.walls) {
    for (const cut of segmentWallWithOpenings(view.wall, view.openings, plan.unit).validOpenings) cutIds.add(cut.id);
  }
  const openingChecks = validateReconciledOpenings(plan);
  for (const result of openingChecks) { cutIds.delete(result.opening.id); if (result.status === "cut_present") cutIds.add(result.opening.id); }
  // A facade span is not evidence of wall subtraction. Only actual cuts qualify.
  const reconciled = [...new Map(entries.map(entry => [entry.id, entry])).values()].map(entry => {
    // Unresolved documentary geometry is not an absent qualified mesh.
    // Keep that distinction until reconciliation supplies the missing dimensions/association.
    if (entry.state !== 'unresolved' && ['opening', 'door', 'window', 'joinery'].includes(entry.category) && entry.entityIds?.length) {
      const checks = entry.entityIds.map(id => openingChecks.find(check => check.opening.id === id));
      if (checks.every(check => check?.status === 'cut_present')) {
        return { ...entry, state: 'partially_reconstructed' as const,
          reason: `Dimensions multi-sources réconciliées : ${checks.map(check => `${check!.opening.width} × ${check!.opening.height} m`).join(' ; ')}. Découpe vérifiée dans chaque mur hôte ; visibilité à contrôler dans les vues de façade.` };
      }
    }
    if (entry.state !== 'reconstructed') return entry;
    const needsCut = ['opening', 'door', 'window', 'joinery'].includes(entry.category);
    if (!entry.entityIds?.length || entry.entityIds.some(id => !existing.has(id) || (needsCut && !cutIds.has(id)) || (entry.classification === "documented_finish" && !finishIds.has(id)))) {
      return { ...entry, state: 'missing' as const, reason: `${entry.reason} Objet absent, découpe refusée ou finition sans liaison vérifiable : reconstruction non prouvée.` };
    }
    return entry;
  });
  // Coverage of unlabelled drawings is deliberately not certified by this text detector.
  // No aggregate count, model confidence, or absence of keywords can claim 100% fidelity.
  const coverage: ArchitecturalCompleteness['coverage'] = Object.keys(ARCHITECTURAL_CATEGORIES).map(key => {
    const category = key as ArchitecturalCategory;
    const reviewed = reviews.find(review => review.category === category && review.status === 'reviewed' && review.reason && review.sources?.length && review.sources.every(source => source.documentId && source.page > 0));
    return reviewed ?? { category, status: 'requires_review' };
  });
  return { entries: reconciled, coverage, ready: coverage.every(review => review.status === 'reviewed') && reconciled.every(entry => entry.classification === 'presentation' || (entry.state === 'reconstructed'||entry.state === 'user_resolved')) };
}

/** Rendering evidence must come from actual visible hits, not the count of source IDs.
 * An occluded existing element stays partial; a genuinely absent object remains missing. */
export function reconcileSceneVisibility(report: ArchitecturalCompleteness, visibleEntityIds: readonly string[]): ArchitecturalCompleteness {
  const visible = new Set(visibleEntityIds);
  const entries = report.entries.map(entry => entry.state === 'reconstructed' && entry.entityIds?.some(id => !visible.has(id))
    ? { ...entry, state:'partially_reconstructed' as const, reason:entry.reason+' Visibilité non prouvée dans les vues contrôlées.' } : entry);
  return { ...report, entries, ready:report.ready && entries.every(entry => entry.classification === 'presentation' || (entry.state === 'reconstructed'||entry.state === 'user_resolved')) };
}
