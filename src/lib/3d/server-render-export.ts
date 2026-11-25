import { Color, DirectionalLight, SpotLight, Mesh, OrthographicCamera, PerspectiveCamera, Source, Texture, type Camera, type Scene } from 'three';
import { GLTFExporter, type GLTFWriter } from 'three/addons/exporters/GLTFExporter.js';
import { snapshotScene } from './pathtracing/snapshot';
import { checkAbort } from './pathtracing/policy';

/** No shader compilation, render target, GPU benchmark or ray tracing on the client. */
export async function exportServerScene(source: Scene, camera: Camera, aspect: number, exposure: number, signal: AbortSignal) {
  const copy = source.clone();
  copy.traverse(node => { if (node.userData.renderHelper || node.userData.pathtracingOmit) node.visible = false; });
  const snapshot = await snapshotScene(copy, camera, signal, 1600);
  const derived = new Set<Texture>();
  try {
    // The exporter converts normal/MR maps once per MATERIAL by default. A building can
    // share one texture across hundreds of materials: cache the derived maps per input.
    const exporter = new GLTFExporter();
    exporter.register(writer => cacheTextureConversions(writer, derived));
    const images = new Map<object, HTMLCanvasElement>();
    const lights: (DirectionalLight | SpotLight)[] = [];
    snapshot.scene.traverse(node => {
      node.userData = {};
      if (node instanceof DirectionalLight || node instanceof SpotLight) {
        node.lookAt(node.target.position);
        lights.push(node);
      }
      if (!(node instanceof Mesh)) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        material.userData = {};
        for (const value of Object.values(material)) {
          if (!(value instanceof Texture) || !value.image || value.image.data) continue;
          const image = value.image;
          if (Math.max(image.width, image.height) <= 1024) continue;
          if (!images.has(image)) {
            const canvas = document.createElement('canvas'), ratio = 1024 / Math.max(image.width, image.height);
            canvas.width = Math.max(1, Math.round(image.width * ratio)); canvas.height = Math.max(1, Math.round(image.height * ratio));
            canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
            images.set(image, canvas);
          }
          // Texture.clone shares Source; replacing image would mutate the live scene.
          value.source = new Source(images.get(image)!);
        }
      }
    });
    for (const light of lights) { light.target.position.set(0, 0, -1); light.add(light.target); }
    const view = snapshot.camera;
    view.name = 'real3drender-camera';
    // Three r185 GLTFExporter writes right*2/top*2 and ignores camera.zoom.
    if (view instanceof OrthographicCamera) {
      const width = (view.right - view.left) / view.zoom, height = (view.top - view.bottom) / view.zoom;
      if (Math.abs(view.left + view.right) > 1e-6 || Math.abs(view.top + view.bottom) > 1e-6) throw Error('Recentrez la caméra avant le rendu serveur.');
      view.right = width / 4; view.left = -width / 4; view.top = height / 4; view.bottom = -height / 4; view.zoom = 1;
    } else if (view instanceof PerspectiveCamera) {
      if (view.filmOffset || view.view?.enabled) throw Error('Le cadrage décentré n’est pas pris en charge par ce moteur.');
      view.fov = view.getEffectiveFOV(); view.zoom = 1; view.aspect = aspect;
    } else throw Error('Caméra non prise en charge par le rendu serveur.');
    snapshot.scene.add(view);
    checkAbort(signal);
    const bytes = await exporter.parseAsync(snapshot.scene, { binary: true, maxTextureSize: 1024 }) as ArrayBuffer;
    checkAbort(signal);
    if (bytes.byteLength > 32 * 1024 ** 2) throw Error('Cette scène dépasse les 32 Mo autorisés pour le calcul serveur.');
    const environment = snapshot.scene.environment;
    const sky = environment?.image as { data?: Float32Array; width: number; height: number } | undefined;
    const hdr = sky?.data instanceof Float32Array ? encodeSky(sky.data, sky.width, sky.height) : undefined;
    const background = snapshot.scene.background instanceof Color ? snapshot.scene.background.toArray() : [.5, .6, .7];
    return { bytes, hdr, settings: { aspect, exposure, background, environmentIntensity: snapshot.scene.environmentIntensity, diagnostics: snapshot.diagnostics } };
  } finally { derived.forEach(texture => texture.dispose()); snapshot.dispose(); }
}

/** This plugin targets the installed r185 exporter; fail explicitly if it changes. */
function cacheTextureConversions(writer: GLTFWriter, owned: Set<Texture>) {
  const engine = writer as unknown as {
    buildNormalMapTextureAsync: (map: Texture, x: boolean, y: boolean) => Promise<Texture>;
    buildMetalRoughTextureAsync: (metal: Texture | null, rough: Texture | null) => Promise<Texture>;
  };
  if (!engine.buildNormalMapTextureAsync || !engine.buildMetalRoughTextureAsync) throw Error('Version de l’exporteur 3D incompatible.');
  const normals = new Map<string, Promise<Texture>>(), surfaces = new Map<string, Promise<Texture>>();
  const normal = engine.buildNormalMapTextureAsync.bind(engine), surface = engine.buildMetalRoughTextureAsync.bind(engine);
  const own = (texture: Texture) => { owned.add(texture); return texture; };
  engine.buildNormalMapTextureAsync = (map, x, y) => {
    const key = `${map.uuid}:${x}:${y}`;
    if (!normals.has(key)) normals.set(key, normal(map, x, y).then(own));
    return normals.get(key)!;
  };
  engine.buildMetalRoughTextureAsync = (metal, rough) => {
    const key = `${metal?.uuid}:${rough?.uuid}`;
    if (!surfaces.has(key)) surfaces.set(key, surface(metal, rough).then(own));
    return surfaces.get(key)!;
  };
  return { beforeParse: () => undefined };
}

/** Uncompressed Radiance RGBE, reversed vertically from Three's DataTexture. */
export function encodeSky(pixels: Float32Array, width: number, height: number) {
  if (width !== 512 || height !== 256) throw Error('Format de ciel non pris en charge.');
  const header = new TextEncoder().encode(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`);
  const result = new Uint8Array(header.length + width * height * 4); result.set(header);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const src = ((height - 1 - y) * width + x) * 4, dst = header.length + (y * width + x) * 4;
    const max = Math.max(pixels[src], pixels[src + 1], pixels[src + 2]);
    if (max < 1e-32) continue;
    const exponent = Math.floor(Math.log2(max)) + 1, scale = 256 / 2 ** exponent;
    result[dst] = pixels[src] * scale; result[dst + 1] = pixels[src + 1] * scale; result[dst + 2] = pixels[src + 2] * scale; result[dst + 3] = exponent + 128;
  }
  return result;
}
