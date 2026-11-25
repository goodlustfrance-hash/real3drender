import type { RoofDefinition, SceneEditContext, SceneEdits } from './types.ts';

/** Design choices applied explicitly by the user, never architectural evidence. */
export const FINISH_PALETTES = [
  { id: 'mineral', name: 'Minéral chaleureux', description: 'Enduit à la chaux et travertin clair.', wall: 'plaster-lime', floor: 'stone-travertine-light', swatch: 'travertin-008', environmentId: 'env-clear-day', lightingId: 'light-clear-day' },
  { id: 'natural', name: 'Naturel contemporain', description: 'Murs sable et parquet de chêne.', wall: 'paint-sand', floor: 'wood-oak-parquet', swatch: 'parquet-051', environmentId: 'env-golden-hour', lightingId: 'light-golden-hour' },
  { id: 'gallery', name: 'Galerie lumineuse', description: 'Enduit clair et grands carreaux gris.', wall: 'plaster-lime', floor: 'tile-ceramic-grey', swatch: 'tiles-141', environmentId: 'env-clear-day', lightingId: 'light-clear-day' },
] as const;
export type FinishPaletteId = typeof FINISH_PALETTES[number]['id'];

export function applyFinishPalette(edits: SceneEdits, context: SceneEditContext, paletteId: string, levelId: string | null, replace: boolean): SceneEdits | null {
  const palette = FINISH_PALETTES.find(p => p.id === paletteId);
  if (!palette || (levelId !== null && !context.levelIds.includes(levelId))) return null;
  const wallMaterials = { ...edits.wallMaterials }, roomMaterials = { ...edits.roomMaterials };
  const materialOverrides = { ...edits.materialOverrides }, surfaceMaterials = { ...edits.surfaceMaterials };
  const inScope = (id?: string) => (!levelId || id === levelId) && (!id || !edits.deletedLevels.includes(id));
  for (const wall of context.walls) {
    if (!inScope(wall.levelId) || edits.deletedWalls.includes(wall.id)) continue;
    const keys = [wall.id, `${wall.id}:face:front`, `${wall.id}:face:back`];
    if (!replace && keys.some(key => wallMaterials[key] || materialOverrides[key])) continue;
    // A new palette replaces old tints and face overrides only when requested.
    for (const key of keys) { delete wallMaterials[key]; delete materialOverrides[key]; }
    wallMaterials[wall.id] = palette.wall;
  }
  for (const room of context.rooms) {
    if (!inScope(room.levelId) || edits.roomDefinitions?.[room.id]?.deleted) continue;
    if (!replace && (roomMaterials[room.id] || materialOverrides[room.id])) continue;
    roomMaterials[room.id] = ['bathroom', 'toilet', 'laundry', 'garage'].includes(room.type) ? 'tile-ceramic-grey' : palette.floor;
    delete materialOverrides[room.id];
  }
  for (const roof of context.finishableRoofs ?? []) {
    if (!inScope(roof.levelId)) continue;
    if (replace || (!surfaceMaterials[roof.id] && !materialOverrides[roof.id])) {
      surfaceMaterials[roof.id] = roof.kind === 'pitched' ? 'roof-slate-003' : 'outdoor-concrete';
      delete materialOverrides[roof.id];
    }
    const closure = `${roof.id}:wall-closures`;
    if (replace || (!surfaceMaterials[closure] && !materialOverrides[closure])) { surfaceMaterials[closure] = palette.wall; delete materialOverrides[closure]; }
  }
  const finishRoof = (roof: RoofDefinition): RoofDefinition => ({ ...roof,
    ...(inScope(roof.levelId) && (replace || !roof.materialId) ? { materialId: roof.kind === 'flat' ? 'outdoor-concrete' : 'roof-slate-003' } : {}),
    ...(roof.sections ? { sections: roof.sections.map(finishRoof) } : {}),
  });
  return { ...edits, wallMaterials, roomMaterials, surfaceMaterials, materialOverrides, roof: edits.roof ? finishRoof(edits.roof) : null, environmentId: palette.environmentId, lightingId: palette.lightingId };
}
