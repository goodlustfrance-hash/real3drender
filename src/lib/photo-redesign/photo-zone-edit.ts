// Édition d'une zone déjà tracée (étape "REFONTE VISUELLE", point 2 : "une zone sélectionnée doit
// pouvoir être déplacée, agrandie, réduite, redessinée, supprimée, remplacée").
//
// Tout ce qui suit est PUR et travaille en coordonnées normalisées [0, 1] — exactement celles que
// `PhotoZone` transporte déjà et que le backend reçoit (voir photo-zone.ts) : déplacer ou
// redimensionner met donc à jour la zone RÉELLEMENT envoyée, jamais un simple rectangle décoratif.
// Le composant ne fait que convertir des pixels de pointeur en fractions puis appeler ces
// fonctions ; c'est ce découpage qui rend l'interaction testable sans navigateur (voir
// tests/photo-zone-edit.test.ts).
import type { PhotoZone } from "@/lib/photo-redesign/photo-zone";

/** Les 8 poignées d'un rectangle : 4 coins (demandés) + 4 côtés ("idéalement poignées latérales si
 *  simple" — elles le sont, c'est la même fonction de redimensionnement avec un axe figé). */
export const ZONE_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;
export type ZoneHandle = (typeof ZONE_HANDLES)[number];

/** Cible d'un appui : une poignée, le corps du rectangle (déplacement), ou rien (hors zone → un
 *  nouveau tracé peut commencer). */
export type ZoneTarget = ZoneHandle | "move" | null;

/** Même plancher que `zoneFromPointerDrag` (MIN_ZONE_FRACTION) : une zone ne peut jamais être
 *  réduite en-dessous de ce qui serait refusé au tracé. */
export const MIN_ZONE_SIZE = 0.02;

export const ZONE_HANDLE_CURSOR: Record<ZoneHandle, string> = {
  nw: "nwse-resize", se: "nwse-resize",
  ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize",
  e: "ew-resize", w: "ew-resize",
};

function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }

/** Centre d'une poignée, en fractions [0, 1] — sert au rendu ET à la détection de l'appui, pour que
 *  la zone cliquable coïncide toujours exactement avec la poignée affichée. */
export function zoneHandlePoint(zone: PhotoZone, handle: ZoneHandle): { x: number; y: number } {
  const left = zone.x, right = zone.x + zone.width, top = zone.y, bottom = zone.y + zone.height;
  const centerX = zone.x + zone.width / 2, centerY = zone.y + zone.height / 2;
  switch (handle) {
    case "nw": return { x: left, y: top };
    case "n": return { x: centerX, y: top };
    case "ne": return { x: right, y: top };
    case "e": return { x: right, y: centerY };
    case "se": return { x: right, y: bottom };
    case "s": return { x: centerX, y: bottom };
    case "sw": return { x: left, y: bottom };
    case "w": return { x: left, y: centerY };
  }
}

/** Ce que vise un appui à `point` (fractions), sachant la taille RÉELLE affichée (`bounds`, px) et
 *  le rayon de préhension en pixels. Les poignées priment sur le corps : sur mobile le rayon est
 *  volontairement plus grand (voir PhotoRedesignForm), sans quoi redimensionner au doigt est
 *  impossible — c'est exactement le "ne pas dépendre uniquement du drag précis" du point 2. */
export function zoneTargetAt(zone: PhotoZone | null, point: { x: number; y: number }, bounds: { width: number; height: number }, handleRadiusPx: number): ZoneTarget {
  if (!zone || !(bounds.width > 0) || !(bounds.height > 0)) return null;
  const radiusX = handleRadiusPx / bounds.width;
  const radiusY = handleRadiusPx / bounds.height;
  for (const handle of ZONE_HANDLES) {
    const anchor = zoneHandlePoint(zone, handle);
    if (Math.abs(point.x - anchor.x) <= radiusX && Math.abs(point.y - anchor.y) <= radiusY) return handle;
  }
  if (point.x >= zone.x && point.x <= zone.x + zone.width && point.y >= zone.y && point.y <= zone.y + zone.height) return "move";
  return null;
}

/** Déplace la zone entière. La zone reste TOUJOURS entièrement dans l'image : on borne l'origine
 *  plutôt que de rogner la taille, pour qu'un déplacement contre un bord ne rétrécisse jamais
 *  silencieusement la sélection de l'utilisateur. */
export function moveZone(zone: PhotoZone, deltaX: number, deltaY: number): PhotoZone {
  return {
    x: clamp(zone.x + deltaX, 0, Math.max(0, 1 - zone.width)),
    y: clamp(zone.y + deltaY, 0, Math.max(0, 1 - zone.height)),
    width: zone.width,
    height: zone.height,
  };
}

/** Redimensionne par une poignée. Les bords non concernés ne bougent pas, le résultat reste dans
 *  l'image et ne descend jamais sous MIN_ZONE_SIZE : tirer une poignée au-delà du bord opposé
 *  bloque la zone à sa taille minimale au lieu de la retourner (un rectangle inversé produirait une
 *  zone négative, refusée par isValidPhotoZone côté serveur). */
export function resizeZone(zone: PhotoZone, handle: ZoneHandle, deltaX: number, deltaY: number): PhotoZone {
  let left = zone.x, top = zone.y;
  let right = zone.x + zone.width, bottom = zone.y + zone.height;

  if (handle === "nw" || handle === "w" || handle === "sw") left = clamp(left + deltaX, 0, right - MIN_ZONE_SIZE);
  if (handle === "ne" || handle === "e" || handle === "se") right = clamp(right + deltaX, left + MIN_ZONE_SIZE, 1);
  if (handle === "nw" || handle === "n" || handle === "ne") top = clamp(top + deltaY, 0, bottom - MIN_ZONE_SIZE);
  if (handle === "sw" || handle === "s" || handle === "se") bottom = clamp(bottom + deltaY, top + MIN_ZONE_SIZE, 1);

  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Agrandit/réduit la zone autour de son centre — c'est ce que branchent les boutons "+ / −" du
 *  bandeau, utilisables au doigt là où viser une poignée de 20 px ne l'est pas. */
export function scaleZone(zone: PhotoZone, factor: number): PhotoZone {
  const centerX = zone.x + zone.width / 2;
  const centerY = zone.y + zone.height / 2;
  const width = clamp(zone.width * factor, MIN_ZONE_SIZE, 1);
  const height = clamp(zone.height * factor, MIN_ZONE_SIZE, 1);
  return {
    x: clamp(centerX - width / 2, 0, 1 - width),
    y: clamp(centerY - height / 2, 0, 1 - height),
    width,
    height,
  };
}

/** Libellé compact des proportions de la zone, affiché dans le bandeau : l'utilisateur voit que ce
 *  qu'il manipule est bien une fraction de l'image, et non un rectangle décoratif. */
export function describeZoneSize(zone: PhotoZone): string {
  return `${Math.round(zone.width * 100)} % × ${Math.round(zone.height * 100)} % de l'image`;
}
