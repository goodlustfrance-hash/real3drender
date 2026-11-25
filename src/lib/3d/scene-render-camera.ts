import { Box3, InstancedMesh, Matrix4, Mesh, PerspectiveCamera, Vector3, type Camera, type Object3D } from "three";
import { productCamera } from "./product-camera.ts";

/** Presentation framing is independent of a sidebar, ultrawide monitor or phone. */
export function sceneRenderAspect(width: number, height: number, whole: boolean): number {
  return whole ? 16 / 9 : width / height;
}

/** Visible model bounds only: never include infinite backdrops, gizmos or hidden storeys. */
function modelSupports(scene: Object3D) {
  scene.updateMatrixWorld(true);
  const bounds = new Box3();
  const points: Vector3[] = [];
  const matrix = new Matrix4();
  scene.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    for (let parent: Object3D | null = node; parent; parent = parent.parent) {
      if (parent.userData.renderHelper || parent.userData.pathtracingOmit || parent.type.startsWith("TransformControls") || "isTransformControls" in parent) return;
    }
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (materials.every(material => !material.visible || material.opacity === 0)) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    const box = node.geometry.boundingBox;
    if (!box || box.isEmpty()) return;
    for (let instance=0; instance<(node instanceof InstancedMesh ? node.count : 1); instance++) {
      matrix.copy(node.matrixWorld);
      if (node instanceof InstancedMesh) { const local=new Matrix4(); node.getMatrixAt(instance,local); matrix.multiply(local); }
      for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]) {
        const point=new Vector3(x,y,z).applyMatrix4(matrix);
        points.push(point);bounds.expandByPoint(point);
      }
    }
  });
  return { bounds, points };
}

export function visibleModelBounds(scene: Object3D): Box3 { return modelSupports(scene).bounds; }

/** Keep the clicked view independent of controls, transitions and export preparation. */
export function snapshotCamera(source: Camera): Camera {
  source.updateWorldMatrix(true, false);
  const camera = new (source.constructor as new () => Camera)().copy(source, false);
  source.matrixWorld.decompose(camera.position, camera.quaternion, camera.scale);
  camera.scale.set(1, 1, 1);
  camera.matrixAutoUpdate = true;
  camera.matrixWorldAutoUpdate = true;
  camera.updateMatrixWorld(true);
  return camera;
}

export function sceneRenderCamera(scene: Object3D, source: Camera, aspect: number, whole: boolean): Camera {
  if (!whole) return source;
  const { bounds, points } = modelSupports(scene);
  // Fit occupied geometry rather than the empty upper corners above a wide garden.
  return productCamera(source, bounds, aspect, true, points);
}

export function cameraView(camera: Camera) {
  const position = camera.getWorldPosition(new Vector3());
  const target = position.clone().add(camera.getWorldDirection(new Vector3()));
  return {
    position: { x: position.x, y: position.y, z: position.z },
    target: { x: target.x, y: target.y, z: target.z },
    fov: camera instanceof PerspectiveCamera ? camera.fov : 45,
  };
}
