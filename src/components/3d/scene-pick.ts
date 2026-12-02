import * as THREE from "three";

/** Le point visé pour une pose : x, z monde (m) ; `surfaceY` : la hauteur de la surface HORIZONTALE
 *  touchée (terrain, plancher, dalle), `null` quand le point vient d'un mur ou du plan de repli. */
export type HorizontalPick = { x: number; z: number; surfaceY: number | null };

const normal = new THREE.Vector3(), pointer = new THREE.Vector2(), planeHit = new THREE.Vector3();

const shown = (object: THREE.Object3D) => { for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false; return true; };
const opaque = (material: THREE.Material | THREE.Material[]) => {
  const list = Array.isArray(material) ? material : [material];
  return list.some((item) => item.visible !== false && !(item.transparent && item.opacity < 0.35));
};

/** VISER LÀ OÙ L'ON CLIQUE (demande d'usage : « quand je clique à l'endroit pour installer un sol ou
 *  un meuble il s'installe ailleurs »). Le rayon du pointeur touche d'abord ce qui est réellement
 *  affiché : terrain, plancher, dalle, mur — vitrages, traits, étiquettes et aides transparentes
 *  sont traversés. L'objet est posé à la verticale de ce point : c'est exactement ce que l'on voit
 *  sous le curseur, dans toutes les vues. Le plan horizontal de pose ne sert qu'en repli (rien sous
 *  le curseur), et jamais pour un rayon rasant — une vue de façade le ferait couper le plan à des
 *  dizaines de mètres derrière le bâtiment. */
export function pickHorizontal(event: { clientX: number; clientY: number }, canvas: HTMLCanvasElement, camera: THREE.Camera, scene: THREE.Object3D, elevation: number, raycaster: THREE.Raycaster): HorizontalPick | null {
  const rect = canvas.getBoundingClientRect();
  pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  let hits: THREE.Intersection[] = [];
  try { hits = raycaster.intersectObjects(scene.children, true); } catch { hits = []; }
  for (const hit of hits) {
    const object = hit.object as THREE.Mesh & { isLineSegments2?: boolean };
    if (!object.isMesh || object.isLineSegments2 || object.userData?.noPick || !shown(object) || !opaque(object.material)) continue;
    let surfaceY: number | null = null;
    if (hit.face) { normal.copy(hit.face.normal).transformDirection(object.matrixWorld); if (normal.y > 0.9) surfaceY = hit.point.y; }
    return { x: hit.point.x, z: hit.point.z, surfaceY };
  }
  if (Math.abs(raycaster.ray.direction.y) < 0.05) return null;
  if (!raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -elevation), planeHit)) return null;
  if (planeHit.distanceTo(raycaster.ray.origin) > 3000) return null;
  return { x: planeHit.x, z: planeHit.z, surfaceY: null };
}
