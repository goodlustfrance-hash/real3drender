import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3, type TypedArray } from 'three';
import type { ImportedEdits, ImportedModel, ImportedPart } from './imported-model.ts';
import { meshComponents } from './mesh-components.ts';

async function yieldToUI(signal: AbortSignal) {
  if (typeof window !== 'undefined') await new Promise(resolve => setTimeout(resolve, 0));
  signal.throwIfAborted();
}

async function analyze(indices: Uint32Array, vertices: number, maxParts: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (typeof Worker === 'undefined') return meshComponents(indices, vertices, maxParts);
  return new Promise<ReturnType<typeof meshComponents>>((resolve, reject) => {
    const worker = new Worker(new URL('./mesh-components.worker.ts', import.meta.url));
    const stop = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); worker.terminate(); };
    const abort = () => { stop(); reject(new DOMException('Cancelled', 'AbortError')); };
    const timer = setTimeout(() => { stop(); reject(Error('La séparation a pris trop de temps. Simplifiez le modèle avant de réessayer.')); }, 30000);
    signal.addEventListener('abort', abort, {once: true});
    worker.onerror = () => { stop(); reject(Error('Séparation impossible.')); };
    worker.onmessage = (event: MessageEvent<ReturnType<typeof meshComponents> & {error?: string}>) => {
      stop(); if (event.data.error) reject(Error(event.data.error)); else resolve(event.data);
    };
    worker.postMessage({indices, vertexCount: vertices, maxParts}, [indices.buffer]);
  });
}

function disposePieces(parts: ImportedPart[]) {
  // Textures are shared with the retained source, so only dispose new geometry/materials here.
  for (const part of parts) {
    part.mesh.geometry.dispose();
    for (const material of [...(Array.isArray(part.mesh.material) ? part.mesh.material : [part.mesh.material]), ...part.materials]) material.dispose();
  }
}

/** Split the selected mesh, keeping source geometry hidden for exact, local undo.
 * Pivots are wrappers: quantized positions, normals, UV seams and triangle order remain intact. */
export async function splitImportedPart(model: ImportedModel, id: string, edits: ImportedEdits, signal = new AbortController().signal) {
  const part = model.parts.find(p => p.id === id);
  if (!part || !part.mesh.parent || !part.mesh.visible) throw Error('Sélectionnez une pièce visible à séparer.');
  const source = part.mesh, geometry = source.geometry, index = geometry.index, position = geometry.getAttribute('position');
  if (!index || !position || 'isSkinnedMesh' in source || Object.keys(geometry.morphAttributes).length || geometry.drawRange.start !== 0 || geometry.drawRange.count < index.count) throw Error('Cette géométrie ne permet pas une séparation automatique. Importez un modèle avec des pièces distinctes.');
  const {labels, count} = await analyze(Uint32Array.from(index.array), position.count, 500 - model.parts.length + 1, signal);
  signal.throwIfAborted();
  if (count < 2) throw Error('Cette pièce est d’un seul tenant. Ses parties soudées doivent être séparées dans le fichier 3D source.');
  const vertexCounts = new Uint32Array(count), faceCounts = new Uint32Array(count), remap = new Uint32Array(position.count);
  for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) remap[i] = vertexCounts[labels[i]]++;
  for (let i = 0; i < index.count; i += 3) faceCounts[labels[index.getX(i)]]++;
  const vertices = Array.from(vertexCounts, n => new Uint32Array(n)), cursors = new Uint32Array(count);
  for (let i = 0; i < labels.length; i++) if (labels[i] >= 0) vertices[labels[i]][cursors[labels[i]]++] = i;
  const indices = Array.from(faceCounts, n => new Uint32Array(n * 3)), offsets = new Uint32Array(count);
  const groups: {start: number; count: number; materialIndex: number}[][] = Array.from({length: count}, () => []);
  let groupIndex = 0;
  for (let i = 0; i < index.count; i += 3) {
    const component = labels[index.getX(i)], offset = offsets[component];
    indices[component][offset] = remap[index.getX(i)];
    indices[component][offset + 1] = remap[index.getX(i + 1)];
    indices[component][offset + 2] = remap[index.getX(i + 2)];
    if (geometry.groups.length) {
      while (groupIndex + 1 < geometry.groups.length && i >= geometry.groups[groupIndex].start + geometry.groups[groupIndex].count) groupIndex++;
      const materialIndex = geometry.groups[groupIndex].materialIndex ?? 0, last = groups[component].at(-1);
      if (last?.materialIndex === materialIndex) last.count += 3;
      else groups[component].push({start: offset, count: 3, materialIndex});
    }
    offsets[component] += 3;
    if (i % 600_000 === 0) await yieldToUI(signal);
  }
  const parent = source.parent!, basis = new Group(), added: ImportedPart[] = [];
  source.updateMatrix();basis.matrix.copy(source.matrix);basis.matrixAutoUpdate = false;
  basis.name = `${source.name} — pièces`;
  const maxId = Math.max(0, ...[...model.parts, ...(model.archivedParts ?? [])].map(p => Number(p.id.replace('part-', '')) || 0));
  let pending: BufferGeometry | undefined;
  try {
    for (let component = 0; component < count; component++) {
      signal.throwIfAborted();
      const next = new BufferGeometry();pending = next;
      for (const [name, attribute] of Object.entries(geometry.attributes)) {
        const data = new (attribute.array.constructor as {new(length: number): TypedArray})(vertexCounts[component] * attribute.itemSize);
        const interleaved = 'isInterleavedBufferAttribute' in attribute;
        const stride = interleaved ? attribute.data.stride : attribute.itemSize, start = interleaved ? attribute.offset : 0;
        for (let i = 0; i < vertices[component].length; i++) {
          const sourceOffset = vertices[component][i] * stride + start;
          for (let axis = 0; axis < attribute.itemSize; axis++) data[i * attribute.itemSize + axis] = attribute.array[sourceOffset + axis];
          if (i % 200_000 === 0) await yieldToUI(signal);
        }
        next.setAttribute(name, new BufferAttribute(data, attribute.itemSize, attribute.normalized));
      }
      next.setIndex(new BufferAttribute(indices[component], 1));
      for (const group of groups[component]) next.addGroup(group.start, group.count, group.materialIndex);
      next.computeBoundingBox();
      const center = next.boundingBox!.getCenter(new Vector3()), pivot = new Group();
      pivot.position.copy(center);pivot.userData.workshopPartPivot = true;
      const originals = Array.isArray(source.material) ? source.material : [source.material];
      const materials = originals.map(material => material.clone());
      const mesh = new Mesh(next, Array.isArray(source.material) ? materials : materials[0]);
      mesh.name = `${(edits.parts[id]?.name ?? part.name).slice(0, 80)} · ${component + 1}`;
      mesh.position.copy(center).negate();mesh.castShadow = source.castShadow;mesh.receiveShadow = source.receiveShadow;
      const newId = `part-${maxId + component + 1}`;mesh.userData.workshopPartId = newId;
      pivot.add(mesh);basis.add(pivot);
      added.push({id: newId, name: mesh.name, mesh, pivot, position: pivot.position.clone(), scale: pivot.scale.clone(), rotationY: pivot.rotation.y, rotationBase: pivot.rotation.clone(), materials: materials.map(material => material.clone())});
      pending = undefined;
      // Give the interface a chance to show progress between components of a dense model.
      await yieldToUI(signal);
    }
    signal.throwIfAborted();
  } catch (error) { pending?.dispose();disposePieces(added); throw error; }
  const raycast = source.raycast;
  parent.add(basis);source.visible = false;source.raycast = () => {};
  const nextModel: ImportedModel = {...model, parts: model.parts.flatMap(p => p.id === id ? added : [p]), archivedParts: [...(model.archivedParts ?? []), part]};
  const nextEdits = {...edits, parts: {...edits.parts}};delete nextEdits.parts[id];
  return {model: nextModel, edits: nextEdits, selected: added[0].id, count,
    undo: () => { parent.remove(basis);source.visible = true;source.raycast = raycast;disposePieces(added);return model; }};
}
