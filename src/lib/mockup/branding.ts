import { CanvasTexture, Group, Matrix3, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, Vector3, type Material } from 'three';
import type { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { surfaceDecal } from '../3d/surface-decal.ts';
import { MOCKUP_ENTITY } from './model.ts';
import { registerMockupCleanup } from './resource-cleanups.ts';

export interface MockupArtwork { id: string; name: string; canvas: HTMLCanvasElement }
export interface MockupLogo {
  id: string; meshId: string; artwork: MockupArtwork;
  position: [number, number, number]; normal: [number, number, number];
  width: number; rotation: number;
}
export interface MockupPattern { meshId: string; artwork: MockupArtwork; repeat: number; rotation: number }
export interface MockupDecorations { logos: MockupLogo[]; patterns: MockupPattern[] }
export interface MockupHit { meshId: string; name: string; position: [number, number, number]; normal: [number, number, number]; hasUv: boolean }
export const EMPTY_DECORATIONS: MockupDecorations = {logos: [], patterns: []};

export function mockupHit(mesh: Mesh, point: Vector3, normal: Vector3): MockupHit {
  if ('isSkinnedMesh' in mesh || 'isInstancedMesh' in mesh) throw Error('Choisissez une partie fixe du modèle pour poser votre visuel.');
  return {meshId: mesh.uuid, name: mesh.name || 'Partie du meuble', position: point.toArray(),
    normal: normal.clone().applyMatrix3(new Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize().toArray(), hasUv: !!mesh.geometry.getAttribute('uv')};
}

export function projectMockupLogo(mesh: Mesh, logo: MockupLogo): DecalGeometry {
  return surfaceDecal(mesh, new Vector3(...logo.position), new Vector3(...logo.normal), logo.width, logo.artwork.canvas.width / logo.artwork.canvas.height, logo.rotation * Math.PI / 180).geometry;
}

/** Changes affect only the preview instance. Restore original material references on every cleanup. */
export function applyMockupDecorations(model: Group, decorations: MockupDecorations) {
  const logos = new Group(); logos.userData.entityId = MOCKUP_ENTITY; logos.name = 'Logos du mockup';
  const textures = new Set<CanvasTexture>(), materials = new Set<Material>();
  const restored: Array<{mesh: Mesh; material: Material | Material[]}> = [];
  let disposed = false, unregister = () => {};
  const dispose = () => {
    if (disposed) return;
    disposed = true; unregister();
    for (const entry of restored) entry.mesh.material = entry.material;
    logos.traverse(node => {if (node instanceof Mesh) node.geometry.dispose();});
    textures.forEach(texture => texture.dispose()); materials.forEach(material => material.dispose());
  };
  model.updateMatrixWorld(true);
  const textureFor = (artwork: MockupArtwork) => {const texture = new CanvasTexture(artwork.canvas); texture.colorSpace = SRGBColorSpace; textures.add(texture); return texture;};
  try {
    for (const pattern of decorations.patterns) {
      const mesh = model.getObjectByProperty('uuid', pattern.meshId);
      if (!(mesh instanceof Mesh) || !mesh.geometry.getAttribute('uv')) continue;
      const texture = textureFor(pattern.artwork);
      texture.wrapS = texture.wrapT = RepeatWrapping; texture.repeat.set(pattern.repeat, pattern.repeat);
      texture.center.set(.5, .5); texture.rotation = pattern.rotation * Math.PI / 180; texture.updateMatrix();
      const original = mesh.material;
      const paint = (material: Material) => {
        const copy = material instanceof MeshStandardMaterial ? material.clone() : new MeshStandardMaterial({side: material.side});
        copy.map = texture; copy.color.set('#ffffff'); copy.needsUpdate = true; materials.add(copy); return copy;
      };
      restored.push({mesh, material: original}); mesh.material = Array.isArray(original) ? original.map(paint) : paint(original);
    }
    const logoTextures = new Map<string, CanvasTexture>();
    for (const logo of decorations.logos) {
      const mesh = model.getObjectByProperty('uuid', logo.meshId); if (!(mesh instanceof Mesh)) continue;
      const geometry = projectMockupLogo(mesh, logo);
      const texture = logoTextures.get(logo.artwork.id) ?? textureFor(logo.artwork); logoTextures.set(logo.artwork.id, texture);
      const material = new MeshStandardMaterial({map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: .7});
      materials.add(material);
      const decal = new Mesh(geometry, material); decal.name = `Logo · ${logo.artwork.name}`;
      decal.userData.graphicDecal = true; decal.userData.decalId = logo.id; decal.raycast = () => {}; logos.add(decal);
    }
    unregister = registerMockupCleanup(model, dispose);
    return {logos, dispose};
  } catch (error) {dispose(); throw error;}
}
