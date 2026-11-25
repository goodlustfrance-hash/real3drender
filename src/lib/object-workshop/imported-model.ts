import { Box3, Group, Mesh, MeshStandardMaterial, MeshPhongMaterial, MeshBasicMaterial, Vector3, type Euler, type Material, type Object3D } from 'three';
import { disposeMockupModel, frameMockupModel, MOCKUP_MAX_BYTES } from '../mockup/model.ts';

export interface ImportedPartEdit { name?: string; color?: string; roughness?: number; metalness?: number; hidden?: boolean; scale?: number; scaleX?: number; scaleY?: number; scaleZ?: number; x?: number; y?: number; z?: number; rotation?: number; rotationX?: number; rotationZ?: number }
export interface ImportedEdits { size: { width: number; height: number; depth: number }; parts: Record<string, ImportedPartEdit> }
export interface ImportedPart { id: string; name: string; mesh: Mesh; pivot?: Object3D; position: Vector3; scale: Vector3; rotationY: number; rotationBase: Euler; materials: Material[] }
export interface ImportedModel { root: Group; parts: ImportedPart[]; size: ImportedEdits['size']; sourceUnit?: 'm' | 'mm'; archivedParts?: ImportedPart[] }
export const IMPORTED_WORKSHOP_TAG = 'object-workshop-import-v1';

/** A source with mistaken units can still be edited. Never claim its real-world size. */
export function importedPreviewSize(size: ImportedEdits['size']) {
  const dimensions = Object.values(size);
  if (dimensions.some(n => !Number.isFinite(n) || n <= 0)) throw Error('Le modèle doit avoir un volume et une échelle valides.');
  const largest = Math.max(...dimensions), smallest = Math.min(...dimensions);
  const adjusted = largest > 2000 || smallest < .1;
  const factor = adjusted ? 200 / largest : 1;
  const result = { width: size.width * factor, height: size.height * factor, depth: size.depth * factor };
  if (Object.values(result).some(n => n < .1 || n > 2000)) throw Error('Les proportions du modèle sont trop extrêmes. Réexportez un objet avec un volume exploitable.');
  return { size: result, adjusted };
}

/** Reinterpret source numbers explicitly, without rewriting the source geometry. */
export function importedSizeInUnit(size: ImportedEdits['size'], unit: 'm' | 'cm' | 'mm', sourceUnit: 'm' | 'mm' = 'm') {
  const factor = {m: 1, cm: .01, mm: .001}[unit] / (sourceUnit === 'mm' ? .001 : 1);
  const result = {width: size.width * factor, height: size.height * factor, depth: size.depth * factor};
  if (Object.values(result).some(n => !Number.isFinite(n) || n < .1 || n > 2000)) throw Error('Cette unité donne des dimensions hors de l’atelier (0,1 à 2 000 cm). Choisissez une autre unité ou renseignez les dimensions.');
  return result;
}

export function dimensionsOf(root: Object3D) {
  root.updateMatrixWorld(true);
  const box = new Box3();
  root.traverseVisible(node => { if (node instanceof Mesh) { node.geometry.computeBoundingBox(); if(node.geometry.boundingBox) box.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld)); } });
  const size = box.getSize(new Vector3()).multiplyScalar(100);
  return { width: size.x, height: size.y, depth: size.z };
}

/** This editor owns the parsed model, including its independent materials. No shared scene cache. */
export function prepareImportedModel(root: Group): ImportedModel {
  root.scale.setScalar(1); // Undo the mockup's display normalization: glTF is expressed in metres.
  const parts: ImportedPart[] = [], originals = new Set<Material>();
  let vertices = 0;
  root.traverse(node => {
    if (!(node instanceof Mesh)) return;
    vertices += node.geometry.getAttribute('position')?.count ?? 0;
    if (vertices > 2_000_000 || parts.length >= 500) throw Error('Ce modèle est trop détaillé pour cet atelier. Simplifiez-le sous 2 millions de sommets et 500 pièces.');
    const materials = (Array.isArray(node.material) ? node.material : [node.material]).map(m => { originals.add(m); if (m instanceof MeshPhongMaterial || m instanceof MeshBasicMaterial) return new MeshStandardMaterial({color:m.color,map:m.map,transparent:m.transparent,opacity:m.opacity,side:m.side,roughness:.5}); return m.clone(); });
    node.material = Array.isArray(node.material) ? materials : materials[0];
    const id = `part-${parts.length + 1}`;
    node.userData.workshopPartId = id; node.castShadow = true; node.receiveShadow = true;
    // A saved separated piece carries its own pivot, preserving quantized vertices.
    const pivot = node.parent && node.parent.userData.workshopPartPivot === true && node.parent.children.length === 1 ? node.parent : undefined;
    const target = pivot ?? node;
    parts.push({ id, name: (typeof node.userData.workshopPartName === 'string' ? node.userData.workshopPartName.trim().slice(0, 120) : node.name.trim()) || `Pièce ${parts.length + 1}`, mesh: node, pivot, position: target.position.clone(), scale: target.scale.clone(), rotationY: target.rotation.y, rotationBase: target.rotation.clone(), materials: materials.map(m => m.clone()) });
  });
  originals.forEach(m => m.dispose());
  const size = dimensionsOf(root);
  // Physical editing limits apply to the fitted preview, not to untrusted source units.
  if (!parts.length) throw Error('Le modèle doit avoir un volume et une échelle valides.');
  importedPreviewSize(size);
  return { root, parts, size };
}

export async function importEditableModel(input: File | string, signal: AbortSignal): Promise<ImportedModel> {
  if(typeof input==='string'&&/\.(obj|stl)(?:$|\?)/i.test(input)){
    const response=await fetch(input,{signal});if(!response.ok)throw Error('Modèle indisponible.');
    if(Number(response.headers.get('content-length'))>MOCKUP_MAX_BYTES)throw Error('Modèle limité à 30 Mo.');
    const bytes=await response.arrayBuffer();const name=decodeURIComponent(input.split('?')[0].split('/').at(-1)!);
    return importEditableModel(new File([bytes],name),signal);
  }
  let root: Group | undefined;
  try {
    if (typeof input === 'string' || /\.(glb|gltf)$/i.test(input.name)) { const {loadMockupModel}=await import('../mockup/load-model'); root = await loadMockupModel(input, signal); }
    else {
      if (!input.size || input.size > MOCKUP_MAX_BYTES) throw Error('Choisissez un fichier de moins de 30 Mo.');
      if (/\.obj$/i.test(input.name)) {
        const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
        root = frameMockupModel(new OBJLoader().parse(await input.text()));
      } else if (/\.stl$/i.test(input.name)) {
        const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
        const geometry = new STLLoader().parse(await input.arrayBuffer());
        geometry.scale(.001, .001, .001); // STL has no unit; default mm is stated and editable in the UI.
        const model = new Group(); model.add(new Mesh(geometry, new MeshStandardMaterial({ color: '#c9b99e', roughness: .5 })));
        root = frameMockupModel(model);
      } else throw Error('Formats acceptés : GLB, glTF autonome, OBJ et STL.');
    }
    signal.throwIfAborted();
    const model = prepareImportedModel(root);
    model.sourceUnit = typeof input !== 'string' && /\.stl$/i.test(input.name) ? 'mm' : 'm';
    return model;
  } catch (error) { if (root) disposeMockupModel(root); throw error; }
}

export function applyImportedEdits(model: ImportedModel, edits: ImportedEdits) {
  if (Object.values(edits.size).some(n => !Number.isFinite(n) || n < .1 || n > 2000)) throw Error('Les dimensions doivent être comprises entre 0,1 et 2 000 cm.');
  model.root.scale.set(edits.size.width/model.size.width, edits.size.height/model.size.height, edits.size.depth/model.size.depth);
  for (const part of model.parts) {
    const edit = edits.parts[part.id] ?? {};
    const values = [edit.scale ?? 1, edit.x ?? 0, edit.y ?? 0, edit.z ?? 0, edit.rotation ?? 0, edit.rotationX ?? 0, edit.rotationZ ?? 0, edit.roughness ?? .5, edit.metalness ?? 0];
    if (!values.every(Number.isFinite) || (edit.scale ?? 1) <= 0 || (edit.scale ?? 1) > 10) throw Error('Réglages de pièce invalides.');
    if ([edit.scaleX??1,edit.scaleY??1,edit.scaleZ??1].some(n=>!Number.isFinite(n)||n<.02||n>10) || [edit.x??0,edit.y??0,edit.z??0].some(n=>Math.abs(n)>2000)) throw Error("Gardez chaque échelle entre 2 et 1 000 % et chaque déplacement dans 20 m.");
    const mesh = part.pivot ?? part.mesh;
    mesh.position.copy(part.position);
    model.root.updateMatrixWorld(true);
    if (mesh.parent && (edit.x || edit.y || edit.z)) {
      const origin=mesh.getWorldPosition(new Vector3());
      const moved=origin.clone().add(new Vector3(edit.x??0,edit.y??0,edit.z??0).multiplyScalar(.01));
      mesh.position.copy(mesh.parent.worldToLocal(moved));
    }
    mesh.scale.copy(part.scale).multiply(new Vector3(edit.scaleX??1,edit.scaleY??1,edit.scaleZ??1)).multiplyScalar(edit.scale ?? 1); mesh.rotation.copy(part.rotationBase);mesh.rotation.x += (edit.rotationX??0)*Math.PI/180;mesh.rotation.y += (edit.rotation??0)*Math.PI/180;mesh.rotation.z += (edit.rotationZ??0)*Math.PI/180;
    part.mesh.visible = !edit.hidden;
    part.mesh.name = edit.name?.trim().slice(0, 120) || part.name;
    part.mesh.userData.workshopPartName = part.mesh.name;
    const materials = Array.isArray(part.mesh.material) ? part.mesh.material : [part.mesh.material];
    materials.forEach((m, index) => {
      m.copy(part.materials[index]);
      if (!(m instanceof MeshStandardMaterial)) return;
      if (edit.color && /^#[\da-f]{6}$/i.test(edit.color)) { m.color.set(edit.color); m.map = null; }
      if (edit.roughness !== undefined) { m.roughness = Math.max(0, Math.min(1, edit.roughness)); m.roughnessMap = null; }
      if (edit.metalness !== undefined) { m.metalness = Math.max(0, Math.min(1, edit.metalness)); m.metalnessMap = null; }
      m.needsUpdate = true;
    });
  }

  model.root.updateMatrixWorld(true);
}

export function disposeImportedModel(model: ImportedModel) {
  // Restore retained maps before collecting textures, including a map replaced by a plain colour.
  for (const part of [...model.parts, ...(model.archivedParts ?? [])]) {
    (Array.isArray(part.mesh.material) ? part.mesh.material : [part.mesh.material]).forEach(m => m.dispose());
    part.mesh.material = part.materials;
  }
  disposeMockupModel(model.root);
}

export async function exportImportedModel(model: ImportedModel): Promise<File> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  let bytes = await new GLTFExporter().parseAsync(model.root, { binary: true, onlyVisible: true });
  if (!(bytes instanceof ArrayBuffer)) throw Error('L’export 3D a échoué.');
  if (bytes.byteLength > MOCKUP_MAX_BYTES) {
    const source = bytes;
    bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const worker = new Worker(new URL('./compress-export.worker.ts', import.meta.url));
      const timeout = setTimeout(() => { worker.terminate(); reject(Error('La compression du modèle a pris trop de temps. Réessayez son export.')); }, 60000);
      worker.onmessage = (event: MessageEvent<{bytes?: ArrayBuffer; error?: string}>) => {
        clearTimeout(timeout); worker.terminate();
        if (event.data.bytes instanceof ArrayBuffer) resolve(event.data.bytes);
        else reject(Error(event.data.error ?? 'La compression du modèle a échoué. Réessayez son export.'));
      };
      worker.onerror = () => { clearTimeout(timeout); worker.terminate(); reject(Error('La compression du modèle a échoué. Réessayez son export.')); };
      worker.postMessage(source, [source]);
    });
  }
  return new File([bytes], 'objet-real3drender-personnalise.glb', { type: 'model/gltf-binary' });
}
