import { openingsOnWall } from "./opening-hosts.ts";
import type { Opening, PlanUnit, Room, Wall } from "../../types";
import type { GeometryCache, SegmentedWallResult } from "./types";
import { toMeters } from "./coordinates.ts";
import { segmentWallWithOpenings, wallExtrusionDimensions } from "./geometry.ts";

const PRECISION = 4;
const round = (value: number) => Number(value.toFixed(PRECISION));

export function createGeometryCache<T>(maxEntries = 512): GeometryCache<T> {
  if (!Number.isInteger(maxEntries) || maxEntries <= 0) throw new RangeError("La taille du cache doit être un entier strictement positif.");
  const store = new Map<string, T>();
  return {
    get(key, factory) { if (store.has(key)) return store.get(key) as T; const created = factory(); if (store.size >= maxEntries) { const oldest = store.keys().next().value; if (oldest !== undefined) store.delete(oldest); } store.set(key, created); return created; },
    has: (key) => store.has(key),
    size: () => store.size,
    clear: () => store.clear(),
  };
}

export function boxGeometryKey(width: number, height: number, depth: number): string { return `box:${round(width)}:${round(height)}:${round(depth)}`; }

export function wallGeometryKey(wall: Wall, unit: PlanUnit): string { const dimensions = wallExtrusionDimensions(wall, unit); return `wall:${round(dimensions.length)}:${round(dimensions.height)}:${round(dimensions.thickness)}`; }

// Une donnée MANQUANTE est représentée par un marqueur, jamais convertie.
//
// Bug corrigé : la signature substituait `Number.NaN` à une largeur/hauteur/position absente puis la
// passait à toMeters(), qui lève RangeError("La valeur doit être fini."). Cette exception partait
// donc de la CLÉ DE CACHE, c'est-à-dire AVANT segmentWallWithOpenings — le moteur n'avait jamais
// l'occasion d'écarter proprement l'ouverture incomplète, comme il sait pourtant le faire ("hauteur
// manquante ou invalide"). Résultat : une seule ouverture sans hauteur faisait tomber le rendu du
// mur, donc la scène entière, donc le Studio ("Nous n'avons pas réussi à afficher ce projet").
//
// Aucune valeur n'est inventée ici : l'ouverture incomplète reste incomplète, elle est simplement
// écartée du rendu par le moteur, avec son motif. Le marqueur reste DISTINCT de toute mesure réelle
// et l'identifiant de l'ouverture fait partie de la clé : deux ouvertures incomplètes ne peuvent pas
// se confondre, et compléter une hauteur change la clé — le cache se réinvalide correctement.
const MISSING = "?";
const measure = (value: number | undefined, unit: PlanUnit): string => (typeof value === "number" && Number.isFinite(value) ? String(round(toMeters(value, unit))) : MISSING);
const ratio = (value: number | undefined): string => (typeof value === "number" && Number.isFinite(value) ? String(round(value)) : MISSING);

const openingSignature = (opening: Opening, unit: PlanUnit) => [opening.id, opening.type, ratio(opening.positionOnWall), measure(opening.width, unit), measure(opening.height, unit), measure(opening.elevationZ ?? 0, unit)].join("|");

export function wallSegmentationKey(wall: Wall, openings: Opening[], unit: PlanUnit): string { const hosted = openingsOnWall(openings, wall.id).map((opening) => openingSignature(opening, unit)).sort(); return `segmentation:${wall.id}:${wallGeometryKey(wall, unit)}:${round(toMeters(wall.start.x, unit))},${round(toMeters(wall.start.y, unit))}>${round(toMeters(wall.end.x, unit))},${round(toMeters(wall.end.y, unit))}:${hosted.join(";")}`; }

export function roomSurfaceKey(room: Room, unit: PlanUnit): string { const points = room.polygon ?? (room.dimensions ? [{ x: room.position.x, y: room.position.y }, { x: room.position.x + room.dimensions.width, y: room.position.y }, { x: room.position.x + room.dimensions.width, y: room.position.y + room.dimensions.height }, { x: room.position.x, y: room.position.y + room.dimensions.height }] : []); return `room:${points.map((point) => `${round(toMeters(point.x, unit))},${round(toMeters(point.y, unit))}`).join(";")}`; }

const segmentationCache = createGeometryCache<SegmentedWallResult>();

/** Diagnostic LISIBLE d'une ouverture écartée du rendu : quel mur, quelle ouverture, pourquoi.
 *  Fonction pure — c'est cachedWallSegmentation qui décide de l'écrire, une seule fois par mur
 *  grâce au cache (la fabrique n'est appelée qu'au premier calcul), jamais à chaque image. */
export function describeOpeningRejections(wallId: string, result: SegmentedWallResult): string[] {
  return result.rejectedOpenings.map((rejected) => `Ouverture ignorée au rendu — ${rejected.id} (mur ${wallId}) : ${rejected.reason}.`);
}

export function cachedWallSegmentation(wall: Wall, openings: Opening[], unit: PlanUnit): SegmentedWallResult {
  return segmentationCache.get(wallSegmentationKey(wall, openings, unit), () => {
    const result = segmentWallWithOpenings(wall, openings, unit);
    // Une ouverture écartée doit être DITE : sans cela, elle disparaît de la scène sans que rien
    // n'explique pourquoi — c'est ce silence qui rendait le problème indiagnosticable.
    for (const line of describeOpeningRejections(wall.id, result)) console.warn(`[Real3DRender] ${line}`);
    return result;
  });
}

export function segmentationCacheSize(): number { return segmentationCache.size(); }
export function clearSegmentationCache(): void { segmentationCache.clear(); }
