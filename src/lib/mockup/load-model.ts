import type { Group } from 'three';
import { disposeMockupModel, frameMockupModel, MOCKUP_MAX_BYTES, validateMockupFile } from './model';

export async function loadMockupModel(input: File | string, signal: AbortSignal): Promise<Group> {
  const local = typeof input !== 'string';
  let bytes: ArrayBuffer, resourcePath = '';
  if (local) {
    if (input.size > MOCKUP_MAX_BYTES) throw Error('Choisissez un fichier 3D de moins de 30 Mo.');
    bytes = await input.arrayBuffer();
    validateMockupFile(input.name, new Uint8Array(bytes));
  } else {
    const response = await fetch(input, {signal});
    if (!response.ok) throw Error('Ce modèle n’est plus disponible. Choisissez un autre produit ou vérifiez votre connexion.');
    if (Number(response.headers.get('content-length')) > MOCKUP_MAX_BYTES) throw Error('Ce modèle dépasse la limite de 30 Mo du Studio Mockup.');
    bytes = await response.arrayBuffer();
    resourcePath = new URL('.', new URL(input, window.location.href)).href;
  }
  if (bytes.byteLength > MOCKUP_MAX_BYTES) throw Error('Ce modèle dépasse la limite de 30 Mo du Studio Mockup.');
  signal.throwIfAborted();
  const [{GLTFLoader}, {DRACOLoader}, {MeshoptDecoder}] = await Promise.all([
    import('three/addons/loaders/GLTFLoader.js'), import('three/addons/loaders/DRACOLoader.js'), import('three/addons/libs/meshopt_decoder.module.js'),
  ]);
  const draco = new DRACOLoader().setDecoderPath('/vendor/draco/').setWorkerLimit(2);
  const loader = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
  let parsed: import('three').Object3D | undefined;
  try {
    const gltf = await loader.parseAsync(bytes, resourcePath);
    parsed = gltf.scene;
    signal.throwIfAborted();
    return frameMockupModel(parsed);
  } catch (error) {
    if (parsed) disposeMockupModel(parsed);
    throw error;
  } finally { draco.dispose(); }
}
