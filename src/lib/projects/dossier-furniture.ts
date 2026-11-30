import type { ProjectPlan } from '../../types/index.ts';
import type { FurniturePlacement } from '../3d/types.ts';
import { demoFurnitureCatalog } from '../3d/furniture-catalog.ts';

/** LE MOBILIER DESSINÉ SUR LES PLANS, POSÉ DANS LA MAQUETTE.
 *
 *  Demande d'usage (« et les meubles s'il y en a ») : un plan d'aménagement montre des tables, des
 *  chaises, des banquettes, des lits. La consigne demandait jusqu'ici de les ignorer — à raison pour
 *  les MURS (un meuble n'est pas un mur), mais la maquette sortait vide.
 *
 *  Le modèle rend maintenant, à part de la géométrie, chaque meuble qu'il VOIT dessiné : sa nature
 *  (parmi une liste fermée, celle des objets que le catalogue sait poser), son centre, sa largeur,
 *  sa profondeur et son orientation. Chaque meuble devient un objet du catalogue, mis à l'échelle de
 *  son emprise dessinée. Le mobilier reste une COUCHE À PART du bâtiment (les modifications de
 *  scène), supprimable et déplaçable dans le Studio comme tout meuble ajouté à la main.
 *
 *  Rien n'est meublé « pour faire joli » : pas de symbole dessiné, pas de meuble. Un objet d'une
 *  nature inconnue, hors du bâtiment ou d'une taille impossible n'est pas posé. */
const ASSET_BY_KIND: Record<string, string> = {
  sofa: 'asset-sofa-placeholder', armchair: 'asset-armchair-placeholder', chair: 'asset-chair-placeholder',
  dining_table: 'asset-dining-table-placeholder', coffee_table: 'asset-table-placeholder', bed: 'asset-bed-placeholder',
  desk: 'asset-desk-placeholder', bookshelf: 'asset-bookshelf-placeholder', sideboard: 'asset-sideboard-placeholder',
  counter: 'asset-kitchen-island-placeholder', plant: 'asset-plant-placeholder', rug: 'asset-rug-placeholder',
};
export const DOSSIER_FURNITURE_KINDS = Object.keys(ASSET_BY_KIND);
export const DOSSIER_FURNITURE_LIMIT = 160;
type RawFurniture = { id?: unknown; kind?: unknown; levelId?: unknown; position?: { x?: unknown; y?: unknown } | null; width?: unknown; depth?: unknown; rotationDegrees?: unknown; confidence?: unknown };

/** Sépare le mobilier de la géométrie : le contrôle du plan ne connaît pas ce champ. */
export function splitDossierFurniture(raw: unknown): { raw: unknown; furniture: RawFurniture[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { raw, furniture: [] };
  const { furniture, ...geometry } = raw as Record<string, unknown>;
  return { raw: geometry, furniture: Array.isArray(furniture) ? furniture.filter((item): item is RawFurniture => Boolean(item) && typeof item === 'object') : [] };
}

export function placeDossierFurniture(items: RawFurniture[], plan: ProjectPlan): FurniturePlacement[] {
  if (plan.unit !== 'm' || plan.walls.length === 0) return [];
  const xs = plan.walls.flatMap((wall) => [wall.start.x, wall.end.x]), ys = plan.walls.flatMap((wall) => [wall.start.y, wall.end.y]);
  const box = { minX: Math.min(...xs) - .5, maxX: Math.max(...xs) + .5, minY: Math.min(...ys) - .5, maxY: Math.max(...ys) + .5 };
  const placements: FurniturePlacement[] = [], seen = new Set<string>();
  for (const item of items) {
    if (placements.length >= DOSSIER_FURNITURE_LIMIT) break;
    const asset = demoFurnitureCatalog.find((entry) => entry.id === ASSET_BY_KIND[String(item.kind)]);
    const x = Number(item.position?.x), y = Number(item.position?.y);
    if (!asset?.nominalDimensions || typeof item.id !== 'string' || !item.id || seen.has(item.id) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY) continue;
    const level = plan.levels.find((entry) => entry.id === item.levelId) ?? (plan.levels.length === 1 ? plan.levels[0] : undefined);
    if (!level) continue;
    // L'emprise dessinée fixe l'échelle ; sans elle, l'objet garde sa taille nominale. Une emprise
    // sans rapport avec la nature annoncée (une « chaise » de 4 m) n'est pas un meuble de ce type.
    const scaleOf = (drawn: unknown, nominal: number) => { const value = Number(drawn); return drawn === null || drawn === undefined ? 1 : Number.isFinite(value) && value > 0 ? value / nominal : NaN; };
    const sx = scaleOf(item.width, asset.nominalDimensions.width), sy = scaleOf(item.depth, asset.nominalDimensions.depth);
    if (!(sx >= .4 && sx <= 3.5) || !(sy >= .4 && sy <= 3.5)) continue;
    const degrees = Number(item.rotationDegrees), confidence = Number(item.confidence);
    seen.add(item.id);
    placements.push({ entityId: `dossier-furniture-${placements.length + 1}`, entityType: 'furniture', levelId: level.id, assetId: asset.id,
      transform: { position: { x, y }, elevationZ: 0, rotationZ: Number.isFinite(degrees) ? (degrees * Math.PI) / 180 : 0, scale: { x: sx, y: sy, z: 1 } },
      confidence: Math.min(.6, Number.isFinite(confidence) ? confidence : .5), provenance: { source: 'ai', provider: 'dossier-vision', analyzedAt: new Date().toISOString() } });
  }
  return placements;
}

export const dossierFurnitureSchema = (pointSchema: unknown, nullable: (schema: Record<string, unknown>) => unknown) => ({
  type: 'array', items: { type: 'object', additionalProperties: false,
    required: ['id', 'kind', 'levelId', 'position', 'width', 'depth', 'rotationDegrees', 'confidence'],
    properties: { id: { type: 'string', minLength: 1 }, kind: { type: 'string', enum: DOSSIER_FURNITURE_KINDS }, levelId: nullable({ type: 'string' }), position: pointSchema,
      width: nullable({ type: 'number', exclusiveMinimum: 0 }), depth: nullable({ type: 'number', exclusiveMinimum: 0 }), rotationDegrees: nullable({ type: 'number' }),
      confidence: { type: 'number', minimum: 0, maximum: 1 } } } });
