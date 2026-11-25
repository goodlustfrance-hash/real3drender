import type { ObjectDesign, ObjectPart } from './design.ts';

export type WorkshopStep = 1 | 2 | 3 | 4;
export type FinishScope = 'element' | 'material' | 'all';
export const WORKSHOP_STEPS = [
  { title: 'Mon modèle', instruction: 'Choisissez le meuble qui ressemble à votre idée. Il apparaît aussitôt dans la vue 3D.', next: 'Régler les dimensions' },
  { title: 'Mes dimensions', instruction: 'Mesurez votre meuble ou l’espace disponible. Saisissez les dimensions en centimètres : la maquette se met à jour.', next: 'Choisir mon style' },
  { title: 'Mon style', instruction: 'Choisissez une partie du meuble, puis une couleur et une matière. Vous pouvez aussi appliquer un style à plusieurs parties.', next: 'Garder et présenter' },
  { title: 'Mon résultat', instruction: 'Votre maquette est prête à être conservée ou présentée. Choisissez le format adapté à votre usage.', next: '' },
] as const;

/** Start with an easily visible component, not the first tiny foot in the recipe. */
export function preferredPart(design: ObjectDesign): ObjectPart {
  return design.parts.find(p => /dossier|plateau|porte gauche/i.test(p.name)) ?? design.parts[0];
}

export function applyFinish(design: ObjectDesign, selectedId: string, scope: FinishScope, patch: Pick<Partial<ObjectPart>, 'color' | 'finish' | 'materialPreset' | 'texture'>): ObjectDesign {
  const selected = design.parts.find(p => p.id === selectedId);
  if (!selected) return design;
  return { ...design, parts: design.parts.map(part => {
    const applies = scope === 'all' || part.id === selectedId || (scope === 'material' && part.finish === selected.finish);
    if (!applies) return part;
    return { ...part, ...(patch.finish&&patch.finish!==part.finish?{materialPreset:undefined}:{}), ...patch, ...(patch.color && patch.color !== part.color ? { colorReference: undefined } : {}) };
  }) };
}
