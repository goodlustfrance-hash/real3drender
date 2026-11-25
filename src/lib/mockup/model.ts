import { Box3, Group, Mesh, Texture, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { validateCatalogModel } from '../catalog/catalog-model-validation.ts';
import { ModelImportValidationError } from '../catalog/model-import-diagnostic.ts';
import { clearMockupCleanups } from './resource-cleanups.ts';

export const MOCKUP_MAX_BYTES = 30 * 1024 * 1024;
export const MOCKUP_ENTITY = 'mockup-product';

export function validateMockupFile(name: string, bytes: Uint8Array) {
  if (!bytes.byteLength || bytes.byteLength > MOCKUP_MAX_BYTES) throw Error('Choisissez un fichier 3D de moins de 30 Mo.');
  const validation = validateCatalogModel(name, bytes);
  if ('error' in validation) throw new ModelImportValidationError(validation);
  return validation;
}

/** Own the parsed scene; fitting uses a wrapper and never rewrites vertices or source files. */
export function frameMockupModel(model: Object3D): Group {
  model.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model), size = box.getSize(new Vector3());
  const extent = Math.max(size.x, size.y, size.z);
  if (box.isEmpty() || ![...box.min, ...box.max, extent].every(Number.isFinite) || extent <= 0) {
    throw Error('Ce fichier ne contient pas de volume 3D visible. Choisissez un autre modèle.');
  }
  const center = box.getCenter(new Vector3()), offset = new Group(), root = new Group();
  offset.position.set(-center.x, -box.min.y, -center.z);
  offset.add(model); root.add(offset); root.scale.setScalar(2 / extent);
  root.userData.entityId = MOCKUP_ENTITY;
  root.name = 'Produit du Studio Mockup';
  root.updateMatrixWorld(true);
  return root;
}

/** Parsed GLTFs are not shared with the Studio cache. Release all owned GPU resources once. */
export function disposeMockupModel(model: Object3D) {
  clearMockupCleanups(model);
  const geometries = new Set<BufferGeometry>(), materials = new Set<Material>(), textures = new Set<Texture>();
  model.traverse(node => {
    if (!(node instanceof Mesh)) return;
    geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    }
    if ('skeleton' in node) (node as import('three').SkinnedMesh).skeleton?.dispose();
  });
  for (const texture of textures) {
    const image = texture.source?.data;
    if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) image.close();
    texture.dispose();
  }
  materials.forEach(material => material.dispose());
  geometries.forEach(geometry => geometry.dispose());
}
