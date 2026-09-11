"use client";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import type { PhotoProductReference, PhotoGlbReference } from "./types.ts";
import { productDimensionsInMeters, uniformProductScale } from "./product-glb-reference.ts";

function disposeModel(root: THREE.Object3D) {
  root.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    }
  });
}

/** Même moteur et même loader GLTF que useGLTF dans FurnitureModel. Aucun substitut en cas
 * d'échec : la retouche payante ne démarre que lorsque le vrai modèle a été rendu. */
export async function renderProductGlb(product: PhotoProductReference, signal: AbortSignal,
  cameraSettings = { azimuth: 25, elevation: 12, fov: 40 }): Promise<PhotoGlbReference> {
  const started = performance.now();
  if (![cameraSettings.azimuth, cameraSettings.elevation, cameraSettings.fov].every(Number.isFinite) || Math.abs(cameraSettings.elevation) >= 90 || cameraSettings.fov <= 0 || cameraSettings.fov >= 120) throw new Error("Perspective 3D invalide.");
  if (!product.modelUrl) throw new Error("Modèle 3D absent.");
  const dimensions = productDimensionsInMeters(product.dimensions);
  const response = await fetch(product.modelUrl, { signal });
  if (!response.ok) throw new Error(`Chargement du modèle 3D impossible (${response.status}).`);
  const draco = new DRACOLoader().setDecoderPath("https://www.gstatic.com/draco/versioned/decoders/1.5.5/");
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(1024, 1024);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  let scene: THREE.Scene | undefined;
  let modelRoot: THREE.Object3D | undefined;
  try {
    const parsing = loader.parseAsync(await response.arrayBuffer(), new URL(".", new URL(product.modelUrl, location.href)).href);
    const gltf = await new Promise<Awaited<typeof parsing>>((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      parsing.then(value => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) { disposeModel(value.scene); reject(signal.reason); } else resolve(value);
      }, error => { signal.removeEventListener("abort", abort); reject(error); });
    });
    signal.throwIfAborted();
    const model = gltf.scene;
    modelRoot = model;
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    if (Math.min(size.x, size.y, size.z) <= 0) throw new Error("Le modèle 3D ne possède pas de volume mesurable.");
    const group = new THREE.Group();
    group.add(model);
    group.scale.setScalar(uniformProductScale({ width: size.x, height: size.y, depth: size.z }, dimensions));
    const fitted = new THREE.Box3().setFromObject(group);
    const center = fitted.getCenter(new THREE.Vector3());
    group.position.set(-center.x, -fitted.min.y, -center.z);
    scene = new THREE.Scene();
    scene.add(group, new THREE.HemisphereLight(0xffffff, 0x777777, 2));
    const key = new THREE.DirectionalLight(0xffffff, 3);
    key.position.set(3, 5, 4); scene.add(key);
    const camera = new THREE.PerspectiveCamera(cameraSettings.fov, 1, 0.01, 1000);
    const radius = Math.hypot(dimensions.width, dimensions.height, dimensions.depth) / 2;
    const distance = radius / Math.sin(THREE.MathUtils.degToRad(cameraSettings.fov / 2)) * 1.1;
    const yaw = THREE.MathUtils.degToRad(cameraSettings.azimuth), pitch = THREE.MathUtils.degToRad(cameraSettings.elevation);
    const target = new THREE.Vector3(0, dimensions.height / 2, 0);
    camera.position.set(distance * Math.sin(yaw) * Math.cos(pitch), target.y + distance * Math.sin(pitch), distance * Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(target);
    renderer.setClearColor(0x000000, 0);
    renderer.render(scene, camera);
    const rgb = renderer.domElement.toDataURL("image/png");
    // Le masque vient de l'alpha effectivement rasterisé : mêmes découpes, transparences,
    // matériaux double-face et détails que le RGB, sans approximation par boîte englobante.
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1024;
    const context = canvas.getContext("2d")!;
    context.drawImage(renderer.domElement, 0, 0);
    const pixels = context.getImageData(0, 0, 1024, 1024);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const alpha = pixels.data[i + 3]; pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = alpha; pixels.data[i + 3] = 255;
    }
    context.putImageData(pixels, 0, 0);
    return { modelUrl: product.modelUrl, rgb, silhouette: canvas.toDataURL("image/png"), dimensions, camera: cameraSettings, renderMs: performance.now() - started };
  } finally {
    if (scene) disposeModel(scene);
    else if (modelRoot) disposeModel(modelRoot);
    renderer.dispose(); renderer.forceContextLoss(); draco.dispose();
  }
}
