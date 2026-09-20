// DU POINTEUR AU SOL : LA SEULE PROJECTION DU GLISSER D'OBJET (ticket « TACTILE : LE DRAG EST INVERSÉ »).
//
// Le contrat : l'objet SUIT LE POINTEUR À L'ÉCRAN. Si le doigt va vers la droite de l'écran, l'objet
// va vers la droite de l'écran — quels que soient l'orbite de la caméra, l'orientation de la pièce ou
// le niveau de l'objet. Ce n'est pas un signe qu'on règle : c'est une construction. Le point saisi
// est l'intersection du rayon du pointeur avec le plan horizontal de l'objet ; tant que le geste
// dure, l'objet est placé là où ce même rayon recoupe ce même plan, décalé de l'écart initial entre
// le point saisi et l'origine de l'objet. Souris et doigt passent par la même fonction : il n'existe
// pas de « moteur tactile » séparé dont le repère pourrait diverger.
//
// Pur (Three sans DOM) : testé sous plusieurs caméras dans tests/pointer-drag.test.ts.
import { Plane, Raycaster, Vector2, Vector3, type Camera } from "three";

export interface ScreenRect { left: number; top: number; width: number; height: number }

/** Coordonnées normalisées du pointeur : x de −1 (gauche) à +1 (droite), y de −1 (BAS) à +1 (haut).
 *  L'axe Y de l'écran descend, celui de la caméra monte : c'est ici, et nulle part ailleurs, que
 *  l'inversion a lieu. */
export function pointerNdc(rect: ScreenRect, clientX: number, clientY: number, target = new Vector2()): Vector2 {
  return target.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
}

/** Où le rayon du pointeur recoupe le plan horizontal d'altitude `planeY`. `null` quand il ne le
 *  recoupe pas DEVANT la caméra (pointeur au-dessus de l'horizon) : l'objet ne bouge alors pas,
 *  plutôt que de partir à l'opposé par une intersection située derrière l'œil. */
export function pointOnHorizontalPlane(camera: Camera, rect: ScreenRect, clientX: number, clientY: number, planeY: number, raycaster = new Raycaster(), target = new Vector3()): Vector3 | null {
  raycaster.setFromCamera(pointerNdc(rect, clientX, clientY), camera);
  return raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -planeY), target);
}

/** Portée maximale d'un glisser, en mètres depuis le point saisi : près de l'horizon, un pixel vaut
 *  des dizaines de mètres — l'objet ne doit pas s'envoler hors de la maison sous le doigt. */
export const MAX_DRAG_REACH_M = 40;

export interface PlaneDrag { planeY: number; offsetX: number; offsetZ: number; grabX: number; grabZ: number }

/** Début du geste : le point du plan sous le pointeur, et l'écart à l'origine de l'objet. */
export function beginPlaneDrag(camera: Camera, rect: ScreenRect, clientX: number, clientY: number, objectWorld: { x: number; y: number; z: number }, raycaster = new Raycaster()): PlaneDrag | null {
  const hit = pointOnHorizontalPlane(camera, rect, clientX, clientY, objectWorld.y, raycaster);
  if (!hit) return null;
  return { planeY: objectWorld.y, offsetX: objectWorld.x - hit.x, offsetZ: objectWorld.z - hit.z, grabX: hit.x, grabZ: hit.z };
}

/** Pendant le geste : la nouvelle position MONDE de l'origine de l'objet (x, z), ou `null` si le
 *  pointeur ne désigne plus le plan ou s'en éloigne au-delà de la portée. */
export function continuePlaneDrag(drag: PlaneDrag, camera: Camera, rect: ScreenRect, clientX: number, clientY: number, raycaster = new Raycaster()): { x: number; z: number } | null {
  const hit = pointOnHorizontalPlane(camera, rect, clientX, clientY, drag.planeY, raycaster);
  if (!hit || Math.hypot(hit.x - drag.grabX, hit.z - drag.grabZ) > MAX_DRAG_REACH_M) return null;
  return { x: hit.x + drag.offsetX, z: hit.z + drag.offsetZ };
}

/** Un point du monde, à l'écran (pixels client). */
export function worldToScreen(camera: Camera, rect: ScreenRect, point: { x: number; y: number; z: number }): { x: number; y: number } {
  const projected = new Vector3(point.x, point.y, point.z).project(camera);
  return { x: rect.left + ((projected.x + 1) / 2) * rect.width, y: rect.top + ((1 - projected.y) / 2) * rect.height };
}

/** Rotation au doigt : l'angle dont le pointeur a tourné autour du centre de l'objet À L'ÉCRAN, rendu
 *  dans le sens où l'objet doit tourner autour de la verticale pour suivre ce mouvement. Vu de dessus
 *  (caméra au-dessus du plan, le cas de toutes les vues du Studio), un tour horaire à l'écran est une
 *  rotation négative autour de Y ; vu de dessous, l'inverse — c'est `cameraAbove` qui tranche, pas
 *  une constante. */
export function screenTurnToYaw(startAngle: number, currentAngle: number, cameraAbove: boolean): number {
  const turned = Math.atan2(Math.sin(currentAngle - startAngle), Math.cos(currentAngle - startAngle));
  return cameraAbove ? -turned : turned;
}

/** Où le rayon du pointeur recoupe le plan VERTICAL passant par `point`, de normale horizontale
 *  `normal` (x, z). C'est le plan de glissement d'un objet MURAL : sur le plan horizontal de sa
 *  hauteur — presque dans l'axe de l'œil en vue intérieure — quelques pixels de doigt envoyaient le
 *  point à des dizaines de mètres, et le miroir se retrouvait accroché ailleurs. `null` quand le
 *  rayon est parallèle au mur ou le regarde de dos. */
export function pointOnVerticalPlane(camera: Camera, rect: ScreenRect, clientX: number, clientY: number, point: { x: number; y: number; z: number }, normal: { x: number; z: number }, raycaster = new Raycaster(), target = new Vector3()): Vector3 | null {
  const length = Math.hypot(normal.x, normal.z);
  if (!(length > 1e-9)) return null;
  raycaster.setFromCamera(pointerNdc(rect, clientX, clientY), camera);
  const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(normal.x / length, 0, normal.z / length), new Vector3(point.x, point.y, point.z));
  return raycaster.ray.intersectPlane(plane, target);
}

/** QUEL PLAN pour glisser un objet mural : celui que le regard coupe le plus franchement. Face au
 *  mur (vue intérieure), le plan vertical du mur ; en vue plongeante (dessus), ce plan est vu par la
 *  tranche et c'est le plan horizontal qui est stable. Dans les deux cas le point est ensuite projeté
 *  sur le rail du mur : l'objet ne le quitte jamais. */
export function wallDragPlane(rayDirection: { x: number; y: number; z: number }, wallNormal: { x: number; z: number }): "wall" | "floor" {
  const length = Math.hypot(wallNormal.x, wallNormal.z) || 1;
  const facing = Math.abs((rayDirection.x * wallNormal.x + rayDirection.z * wallNormal.z) / length);
  return facing >= Math.abs(rayDirection.y) ? "wall" : "floor";
}
