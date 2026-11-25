import { Color, DoubleSide, Mesh, MeshBasicMaterial, MeshDepthMaterial, MeshNormalMaterial, BasicDepthPacking, NoBlending, NoToneMapping, RGBAFormat, UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Material, type Object3D, type Scene, type WebGLRenderer } from "three";
import { GUIDE_CLASSES, type GeometryGuides } from "../render/geometry-lock.ts";

type GuideClass = keyof typeof GUIDE_CLASSES;
export function guideClass(object: Object3D, named: Record<string, GuideClass>): GuideClass | null {
  for (let current: Object3D | null = object; current; current = current.parent) {
    if (named[current.name]) return named[current.name];
    const t = current.userData.entityType;
    if (["door", "window", "opening", "facade-span"].includes(t)) return "opening";
    if (t === "site-pool") return "pool";
    if (t === "boundary" || t === "boundary-opening") return "fence";
    if (t === "site-vegetation") return "vegetation";
    if (t === "stair") return "stairs";
    if (["wall", "wall-segment", "wall-sill", "wall-lintel"].includes(t)) return current.userData.levelId === "level-0" ? "building" : "upper";
    if (t === "roof") return "roof";
  }
  return null;
}

/** Temporary material passes only; transforms, geometry and camera are never edited. */
export function captureGeometryGuides(gl: WebGLRenderer, scene: Scene, camera: Camera, named: Record<string, GuideClass> = {}, aspect?: number): GeometryGuides {
  const size = gl.getDrawingBufferSize(new Vector2());
  if (aspect) size.y = size.x / aspect;
  const scale = Math.min(1, 1024 / Math.max(size.x, size.y));
  const width = Math.max(1, Math.round(size.x * scale)), height = Math.max(1, Math.round(size.y * scale));
  const target = new WebGLRenderTarget(width, height, { format: RGBAFormat, type: UnsignedByteType });
  const previous = { target: gl.getRenderTarget(), background: scene.background, override: scene.overrideMaterial, toneMapping: gl.toneMapping, clear: gl.getClearColor(new Color()), alpha: gl.getClearAlpha(), autoClear: gl.autoClear, xr: gl.xr.enabled };
  const meshes: Array<{ mesh: Mesh; material: Material | Material[] }> = [];
  const hidden: Array<Object3D> = [];
  const allocated: Material[] = [];
  const normal = new MeshNormalMaterial({ side: DoubleSide });
  const depth = new MeshDepthMaterial({ depthPacking: BasicDepthPacking, side: DoubleSide });
  const clip = camera as Camera & { near: number; far: number };
  depth.onBeforeCompile = shader => {
    shader.uniforms.guideNear = { value: clip.near }; shader.uniforms.guideFar = { value: clip.far };
    shader.fragmentShader = "uniform float guideNear; uniform float guideFar;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace("gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );", "float viewDepth = (guideNear * guideFar) / (guideFar - fragCoordZ * (guideFar - guideNear)); gl_FragColor = vec4(vec3(1.0 - (viewDepth - guideNear) / (guideFar - guideNear)), 1.0);");
  };
  allocated.push(normal, depth);
  const read = () => {
    gl.setRenderTarget(target); gl.clear(); gl.render(scene, camera);
    const bytes = new Uint8Array(width * height * 4); gl.readRenderTargetPixels(target, 0, 0, width, height, bytes);
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("CAPTURE_UNAVAILABLE");
    const data = ctx.createImageData(width, height);
    for (let y = 0; y < height; y++) data.data.set(bytes.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
    ctx.putImageData(data, 0, 0); return canvas.toDataURL("image/png");
  };
  try {
    gl.xr.enabled = false; gl.toneMapping = NoToneMapping; gl.autoClear = true; gl.setClearColor(0, 1); scene.background = null;
    scene.traverse(object => {
      if (object.userData.renderHelper && object.visible) { hidden.push(object); object.visible = false; return; }
      if ((object as Mesh).isMesh) meshes.push({ mesh: object as Mesh, material: (object as Mesh).material });
      else if ((object.type.includes("Line") || object.type === "Sprite" || object.type === "Points") && object.visible) { hidden.push(object); object.visible = false; }
    });
    scene.overrideMaterial = depth; const depthImage = read();
    scene.overrideMaterial = normal; const normalImage = read();
    scene.overrideMaterial = null;
    for (const { mesh } of meshes) {
      const category = guideClass(mesh, named); const id = category ? GUIDE_CLASSES[category] : 0;
      // Encoded in the red byte; unclassified surfaces still occlude classified geometry.
      const material = new MeshBasicMaterial({ color: new Color(id / 255, 0, 0), side: DoubleSide, toneMapped: false, blending: NoBlending });
      material.onBeforeCompile = shader => {
        shader.uniforms.guideClassId = { value: id / 255 };
        shader.fragmentShader = "uniform float guideClassId;\n" + shader.fragmentShader.replace("#include <opaque_fragment>", "gl_FragColor = vec4(guideClassId, 0.0, 0.0, 1.0);").replace("#include <colorspace_fragment>", "");
      };
      allocated.push(material); mesh.material = material;
    }
    const segmentation = read();
    return { version: 1, width, height, depth: depthImage, normal: normalImage, segmentation, camera: { projection: camera.projectionMatrix.toArray(), world: camera.matrixWorld.toArray(), near: clip.near, far: clip.far } };
  } finally {
    for (const { mesh, material } of meshes) mesh.material = material;
    for (const object of hidden) object.visible = true;
    scene.background = previous.background; scene.overrideMaterial = previous.override;
    gl.toneMapping = previous.toneMapping; gl.autoClear = previous.autoClear; gl.xr.enabled = previous.xr;
    gl.setClearColor(previous.clear, previous.alpha); gl.setRenderTarget(previous.target);
    for (const material of allocated) material.dispose(); target.dispose();
  }
}
