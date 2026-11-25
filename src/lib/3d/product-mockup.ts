import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  PCFSoftShadowMap,
  PlaneGeometry,
  PerspectiveCamera,
  ShadowMaterial,
  Vector3,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import { belongsToSelection } from "./selection-mask.ts";
import { capturePresentation } from "./capture-presentation.ts";
/** Reversible scene preset. It owns only the shadow catcher and studio lights. */
export function prepareProductMockup(
  gl: WebGLRenderer,
  scene: Scene,
  entityId?: string,
): () => void {
  const selected: Mesh[] = [];
  scene.traverseVisible((node) => {
    if (
      node instanceof Mesh &&
      !node.userData.renderHelper &&
      (entityId ? belongsToSelection(node, entityId) : !!node.userData.partId)
    )
      selected.push(node);
  });
  if (!selected.length)
    throw Error(
      "Sélectionnez un meuble visible pour ouvrir le studio produit.",
    );
  scene.updateMatrixWorld(true);
  const bounds = new Box3();
  selected.forEach((mesh) => bounds.union(new Box3().setFromObject(mesh)));
  const size = bounds.getSize(new Vector3()),
    center = bounds.getCenter(new Vector3()),
    radius = Math.max(size.x, size.y, size.z, 0.1);
  const previous = {
    background: scene.background,
    fog: scene.fog,
    clear: gl.getClearColor(new Color()),
    alpha: gl.getClearAlpha(),
    enabled: gl.shadowMap.enabled,
    type: gl.shadowMap.type,
    autoUpdate: gl.shadowMap.autoUpdate,
  };
  const hidden: Object3D[] = [],
    shadows = selected.map((mesh) => ({
      mesh,
      cast: mesh.castShadow,
      receive: mesh.receiveShadow,
    })),
    keep = new Set(selected);
  scene.traverseVisible((node) => {
    if (
      (node instanceof Mesh && !keep.has(node)) ||
      node.userData.renderHelper ||
      /Line|Sprite|Points|Light/.test(node.type)
    )
      hidden.push(node);
  });
  hidden.forEach((node) => {
    node.visible = false;
  });
  selected.forEach((mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  scene.background = null;
  scene.fog = null;
  gl.setClearColor(0, 0);
  gl.shadowMap.enabled = true;
  gl.shadowMap.type = PCFSoftShadowMap;
  gl.shadowMap.autoUpdate = true;
  const studio = new Group();
  studio.name = "Studio produit temporaire";
  studio.userData.renderHelper = true;
  const floor = new Mesh(
    new PlaneGeometry(radius * 6, radius * 6),
    new ShadowMaterial({ opacity: 0.24, depthWrite: false }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(center.x, bounds.min.y - 0.001, center.z);
  floor.receiveShadow = true;
  studio.add(floor);
  studio.add(new AmbientLight(0xffffff, 1.2));
  const key = new DirectionalLight(0xffffff, 3);
  key.position
    .copy(center)
    .add(new Vector3(radius * 1.5, radius * 2.5, radius * 2));
  key.target.position.copy(center);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = key.shadow.camera.bottom = -radius * 2;
  key.shadow.camera.right = key.shadow.camera.top = radius * 2;
  key.shadow.camera.near = 0.01;
  key.shadow.camera.far = radius * 10;
  key.shadow.normalBias = 0.005;
  key.shadow.bias = -0.0001;
  key.shadow.radius = 4;
  studio.add(key, key.target);
  scene.add(studio);
  scene.updateMatrixWorld(true);
  return () => {
    scene.remove(studio);
    floor.geometry.dispose();
    floor.material.dispose();
    key.shadow.dispose();
    hidden.forEach((node) => {
      node.visible = true;
    });
    shadows.forEach(({ mesh, cast, receive }) => {
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
    });
    scene.background = previous.background;
    scene.fog = previous.fog;
    gl.setClearColor(previous.clear, previous.alpha);
    gl.shadowMap.enabled = previous.enabled;
    gl.shadowMap.type = previous.type;
    gl.shadowMap.autoUpdate = previous.autoUpdate;
    gl.shadowMap.needsUpdate = true;
  };
}

/** Export a selected product without moving the editor camera or architectural meshes. */
export function captureProductMockup(
  gl: WebGLRenderer,
  scene: Scene,
  sourceCamera: import("three").Camera,
  entityId: string,
  longEdge = 2048,
) {
  const restore = prepareProductMockup(gl, scene, entityId);
  try {
    const box = new Box3();
    scene.traverseVisible((node) => {
      if (node instanceof Mesh && belongsToSelection(node, entityId))
        box.union(new Box3().setFromObject(node));
    });
    const center = box.getCenter(new Vector3()),
      size = box.getSize(new Vector3());
    const aspect = gl.domElement.width / Math.max(1, gl.domElement.height),
      camera = new PerspectiveCamera(38, aspect, 0.01, 10000);
    const distance =
      (size.length() * 0.65) /
      Math.sin(Math.atan(Math.tan((19 * Math.PI) / 180) * Math.min(1, aspect)));
    const direction = sourceCamera.getWorldDirection(new Vector3()).negate();
    if (Math.abs(direction.y) < 0.15) direction.y = 0.35;
    direction.normalize();
    camera.position.copy(center).addScaledVector(direction, distance);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);
    return capturePresentation(gl, scene, camera, longEdge, "studio");
  } finally {
    restore();
  }
}
