import { Mesh, type Object3D, type Raycaster } from 'three';

export interface MeasuredPoint { x: number; y: number; z: number; entityId: string; label: string; }

/** All coordinates are world metres: Three.js Y is altitude. No screen-pixel approximation. */
export function pointDistance(a: Pick<MeasuredPoint, 'x' | 'y' | 'z'>, b: Pick<MeasuredPoint, 'x' | 'y' | 'z'>) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  return { direct: Math.hypot(dx, dy, dz), horizontal: Math.hypot(dx, dz), height: dy };
}

function measurableEntity(object: Object3D): { id: string; type: string } | null {
  let entity: { id: string; type: string } | null = null;
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (!node.visible || node.userData.renderHelper || node.userData.isHelper || /TransformControls|Helper$/.test(node.type)) return null;
    const data = node.userData;
    if (!entity && typeof data.entityId === 'string') entity = { id: data.sourceWallId ?? data.entityId, type: data.entityType ?? 'surface' };
  }
  return entity;
}

const TYPE_NAMES: Record<string, string> = { wall: 'Mur', 'wall-segment': 'Mur', 'wall-sill': 'Mur', 'wall-lintel': 'Mur', room: 'Sol', surface: 'Surface', furniture: 'Meuble', exterior: 'Objet extérieur', door: 'Porte', window: 'Fenêtre', roof: 'Toit', stair: 'Escalier', boundary: 'Clôture' };

export function pickMeasurementPoint(scene: Object3D, raycaster: Raycaster, labels: ReadonlyMap<string, string> = new Map()): MeasuredPoint | null {
  const meshes: Mesh[] = [];
  scene.updateMatrixWorld(true);
  scene.traverseVisible(object => {
    if (object instanceof Mesh && measurableEntity(object)) meshes.push(object);
  });
  for (const hit of raycaster.intersectObjects(meshes, false)) {
    const mesh = hit.object as Mesh;
    const material = Array.isArray(mesh.material) ? mesh.material[hit.face?.materialIndex ?? 0] : mesh.material;
    if (!material?.visible || (material.transparent && material.opacity === 0)) continue;
    const entity = measurableEntity(mesh);
    if (entity) return { x: hit.point.x, y: hit.point.y, z: hit.point.z, entityId: entity.id,
      label: labels.get(entity.id) ?? TYPE_NAMES[entity.type] ?? 'Élément' };
  }
  return null;
}

export function formatPointDistance(metres: number): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(metres * 100)} cm`;
}
