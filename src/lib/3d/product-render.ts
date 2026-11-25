import { Box3, Color, DataTexture, DirectionalLight, EquirectangularReflectionMapping, FloatType, Mesh, MeshStandardMaterial, PlaneGeometry, RGBAFormat, Scene, Vector3, type BufferGeometry, type Material } from 'three';

/** An owned studio wrapper. Product meshes retain their transforms, maps and dimensions. */
export function prepareProductRender(source: Scene) {
  source.updateMatrixWorld(true);
  const scene = new Scene(), ownedGeometry = new Set<BufferGeometry>(), ownedMaterials = new Set<Material>();
  const box = new Box3();
  source.traverseVisible(node => {
    if (!(node instanceof Mesh)) return;
    let parent: typeof node.parent = node;
    while (parent) { if (parent.userData.renderHelper) return; parent = parent.parent; }
    const copy = node.clone(false);
    copy.matrixAutoUpdate = false; copy.matrix.copy(node.matrixWorld);
    copy.castShadow = copy.receiveShadow = true;
    // Ray tracers ignore raster polygonOffset. Separate the ink from its physical support.
    if (node.userData.graphicDecal) {
      copy.geometry = node.geometry.clone(); ownedGeometry.add(copy.geometry);
      const positions = copy.geometry.getAttribute('position'), normals = copy.geometry.getAttribute('normal');
      const size = new Box3().setFromObject(node).getSize(new Vector3()).length();
      if (normals) for (let i = 0; i < positions.count; i++) {
        positions.setXYZ(i, positions.getX(i) + normals.getX(i) * size * .0001, positions.getY(i) + normals.getY(i) * size * .0001, positions.getZ(i) + normals.getZ(i) * size * .0001);
      }
      positions.needsUpdate = true;
      // Older exported decals can carry floating-point spill at the atlas boundary.
      const uv = copy.geometry.getAttribute('uv');
      if (uv) for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = uv.getY(i);
        if (u >= -.000001 && u <= 1.000001 && v >= -.000001 && v <= 1.000001) uv.setXY(i, Math.max(0, Math.min(1, u)), Math.max(0, Math.min(1, v)));
      }
      if (uv) uv.needsUpdate = true;
    }
    scene.add(copy); copy.updateMatrixWorld(true); box.union(new Box3().setFromObject(copy));
  });
  if (box.isEmpty()) throw Error('Ajoutez un objet 3D avant de préparer le rendu.');
  const size = box.getSize(new Vector3()), center = box.getCenter(new Vector3()), radius = Math.max(size.x, size.y, size.z, .1);
  // CPU equirectangular soft boxes can be read by both raster and ray-traced engines.
  const width = 256, height = 128, pixels = new Float32Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, sky = .22 + .35 * (1 - y / height);
    const key = Math.exp(-Math.pow((x / width - .18) / .06, 2) - Math.pow((y / height - .32) / .16, 2)) * 3;
    const fill = Math.exp(-Math.pow((x / width - .7) / .11, 2) - Math.pow((y / height - .4) / .18, 2)) * 1.5;
    pixels[i] = sky + key + fill * .9; pixels[i + 1] = sky + key * .94 + fill; pixels[i + 2] = sky + key * .85 + fill; pixels[i + 3] = 1;
  }
  const environment = new DataTexture(pixels, width, height, RGBAFormat, FloatType);
  environment.mapping = EquirectangularReflectionMapping; environment.needsUpdate = true;
  scene.environment = environment; scene.environmentIntensity = 1; scene.background = new Color('#eee9df');
  const floorGeometry = new PlaneGeometry(radius * 30, radius * 30), floorMaterial = new MeshStandardMaterial({color: '#eee9df', roughness: .85});
  ownedGeometry.add(floorGeometry); ownedMaterials.add(floorMaterial);
  const floor = new Mesh(floorGeometry, floorMaterial); floor.name = 'Fond du studio produit'; floor.rotation.x = -Math.PI / 2; floor.position.set(center.x, box.min.y - radius * .0005, center.z); floor.receiveShadow = true; scene.add(floor);
  const key = new DirectionalLight('#fff2dc', 2.4);
  key.position.copy(center).add(new Vector3(radius * 2, radius * 3, radius * 2)); key.target.position.copy(center); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.camera.left = key.shadow.camera.bottom = -radius * 2; key.shadow.camera.right = key.shadow.camera.top = radius * 2;
  key.shadow.camera.near = .01; key.shadow.camera.far = radius * 12; key.shadow.normalBias = radius * .001; key.shadow.radius = 4;
  scene.add(key, key.target); scene.updateMatrixWorld(true);
  let disposed = false;
  return {scene, productBounds: box, dispose: () => {
    if (disposed) return; disposed = true;
    ownedGeometry.forEach(g => g.dispose()); ownedMaterials.forEach(m => m.dispose()); key.shadow.dispose(); environment.dispose(); scene.clear();
  }};
}
