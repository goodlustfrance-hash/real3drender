import type { Coordinate } from "../../types";
import type { FurnitureScale } from "./types";

// Calculs purs derrière les boutons du Mode Simple (Déplacer/Tourner/Taille) : chaque bouton
// n'est qu'une manière plus intuitive de produire le même FurnitureTransformOverride que l'édition
// numérique déjà fiable (voir EntityEditingApi.onTransform, scene-edits.ts) — aucun nouveau champ,
// aucune nouvelle règle de validation, aucun changement à SceneEdits.

export const NUDGE_STEP = 0.2;
export const ROTATE_STEP_DEGREES = 15;
export const SCALE_STEP_FACTOR = 1.1;
// DUPLICATE_OFFSET (Smart Placement + Duplication + Replace) : décalage initial de la copie, dans
// la même unité brute que NUDGE_STEP ci-dessus (aucune conversion d'unité n'existe pour ces
// constantes d'interaction, par cohérence avec le reste de ce fichier) — juste assez pour que la
// copie ne se superpose pas exactement à l'original et reste visible comme un objet distinct.
export const DUPLICATE_OFFSET = 0.3;

export type NudgeDirection = "up" | "down" | "left" | "right";

/** Déplace dans le plan (x/y), jamais verticalement : le meuble reste sur son niveau, comme
 *  le rappelle déjà EntityPropertiesPanel en Mode Pro. */
/** LES FLÈCHES SUIVENT L'ÉCRAN (ticket « TACTILE : LE DRAG EST INVERSÉ »). `nudgePosition` déplace selon
 *  les axes du PLAN : juste tant que la caméra regarde le plan « à l'endroit », faux dès qu'elle
 *  tourne — dans une pièce vue de l'autre côté, « → » envoyait l'objet vers la GAUCHE de l'écran.
 *  Ici la direction demandée est celle de l'ÉCRAN : `viewForward` est la direction du regard dans le
 *  plan (x = X monde, y = Z monde). « Haut » s'éloigne de la caméra, « droite » va vers la droite de
 *  l'image ; le pas reste posé sur l'axe du plan le plus proche, pour garder des déplacements d'équerre
 *  avec les murs. Sans direction exploitable (vue de dessus stricte), les axes du plan font foi. */
export function nudgeOnScreen(position: Coordinate, direction: NudgeDirection, viewForward: { x: number; y: number } | null | undefined, step: number = NUDGE_STEP): Coordinate {
  const length = viewForward ? Math.hypot(viewForward.x, viewForward.y) : 0;
  if (!viewForward || length < 1e-3) return nudgePosition(position, direction, step);
  const forward = { x: viewForward.x / length, y: viewForward.y / length };
  const right = { x: -forward.y, y: forward.x };
  const wanted = direction === "up" ? forward : direction === "down" ? { x: -forward.x, y: -forward.y } : direction === "right" ? right : { x: -right.x, y: -right.y };
  return Math.abs(wanted.x) >= Math.abs(wanted.y)
    ? { x: position.x + Math.sign(wanted.x) * step, y: position.y }
    : { x: position.x, y: position.y + Math.sign(wanted.y) * step };
}

export function nudgePosition(position: Coordinate, direction: NudgeDirection, step: number = NUDGE_STEP): Coordinate {
  switch (direction) {
    case "up": return { x: position.x, y: position.y - step };
    case "down": return { x: position.x, y: position.y + step };
    case "left": return { x: position.x - step, y: position.y };
    case "right": return { x: position.x + step, y: position.y };
  }
}

export function rotateBy(rotationZ: number, deltaDegrees: number = ROTATE_STEP_DEGREES): number {
  return rotationZ + (deltaDegrees * Math.PI) / 180;
}

/** Conserve le ratio x/y/z déjà en place (une échelle non uniforme réglée en Mode Pro n'est pas
 *  aplatie par un clic en Mode Simple) : chaque axe est multiplié par le même facteur. */
export function scaleUniformly(scale: FurnitureScale, factor: number): FurnitureScale {
  return { x: scale.x * factor, y: scale.y * factor, z: scale.z * factor };
}

export function growScale(scale: FurnitureScale, factor: number = SCALE_STEP_FACTOR): FurnitureScale { return scaleUniformly(scale, factor); }
export function shrinkScale(scale: FurnitureScale, factor: number = SCALE_STEP_FACTOR): FurnitureScale { return scaleUniformly(scale, 1 / factor); }
