import {
  Color,
  Mesh,
  MeshBasicMaterial,
  NoBlending,
  NoToneMapping,
  WebGLRenderTarget,
  type Camera,
  type Material,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from "three";
import type { SelectionMask } from "../render/selection-mask-types.ts";

export function belongsToSelection(
  object: Object3D,
  entityId: string,
): boolean {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (
      node.userData.entityId === entityId ||
      node.userData.partId === entityId ||
      node.name === entityId
    )
      return true;
  }
  return false;
}

/** Visible pixels only: black geometry still occludes the white target. Restored even on GPU failure. */
export function captureSelectionMask(
  gl: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  entityId: string,
  width: number,
  height: number,
): SelectionMask {
  if (
    !entityId ||
    ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 4096)
  )
    throw Error("Sélection ou dimensions du masque invalides.");
  const target = new WebGLRenderTarget(width, height, { depthBuffer: true });
  const previous = {
    target: gl.getRenderTarget(),
    clear: gl.getClearColor(new Color()),
    alpha: gl.getClearAlpha(),
    tone: gl.toneMapping,
    xr: gl.xr.enabled,
    autoClear: gl.autoClear,
    background: scene.background,
    override: scene.overrideMaterial,
  };
  const changed: Array<{ mesh: Mesh; material: Material | Material[] }> = [];
  const hidden: Object3D[] = [],
    owned: Material[] = [];
  try {
    gl.xr.enabled = false;
    gl.toneMapping = NoToneMapping;
    gl.autoClear = true;
    gl.setClearColor(0x000000, 1);
    scene.background = null;
    scene.overrideMaterial = null;
    scene.traverseVisible((object) => {
      if (
        object.userData.renderHelper ||
        object.userData.pathtracingOmit ||
        /Line|Sprite|Points/.test(object.type)
      ) {
        hidden.push(object);
        return;
      }
      if (!(object instanceof Mesh)) return;
      const selected = belongsToSelection(object, entityId);
      const originals = Array.isArray(object.material)
        ? object.material
        : [object.material];
      // Glass does not hide a product that is visible through a window.
      if (
        !selected &&
        originals.every(
          (m) =>
            (m.transparent && m.opacity < 0.9) ||
            ("transmission" in m && Number(m.transmission) > 0.5),
        )
      ) {
        hidden.push(object);
        return;
      }
      const materials = originals.map((original) => {
        const source = original as MeshBasicMaterial;
        const m = new MeshBasicMaterial({
          color: selected ? 0xffffff : 0,
          side: original.side,
          alphaTest: source.alphaTest,
          map: source.map,
          alphaMap: source.alphaMap,
          blending: NoBlending,
          toneMapped: false,
        });
        m.onBeforeCompile = (shader) => {
          shader.fragmentShader = shader.fragmentShader.replace(
            "#include <opaque_fragment>",
            `gl_FragColor = vec4(vec3(${selected ? "1.0" : "0.0"}), 1.0);`,
          );
        };
        m.customProgramCacheKey = () => `selection-mask-${selected}`;
        owned.push(m);
        return m;
      });
      changed.push({ mesh: object, material: object.material });
      object.material = Array.isArray(object.material)
        ? materials
        : materials[0];
    });
    hidden.forEach((object) => {
      object.visible = false;
    });
    gl.setRenderTarget(target);
    gl.clear();
    gl.render(scene, camera);
    const pixels = new Uint8Array(width * height * 4);
    gl.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Capture du masque indisponible.");
    const output = ctx.createImageData(width, height);
    let white = 0;
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const from = (y * width + x) * 4,
          to = ((height - y - 1) * width + x) * 4;
        const value = pixels[from] >= 128 ? 255 : 0;
        white += value ? 1 : 0;
        output.data.set([value, value, value, 255], to);
      }
    if (!white)
      throw Error(
        "La sélection n’est pas visible dans ce cadrage. Cadrez-la avant la retouche.",
      );
    ctx.putImageData(output, 0, 0);
    return { image: canvas.toDataURL("image/png"), width, height, entityId };
  } finally {
    changed.forEach(({ mesh, material }) => {
      mesh.material = material;
    });
    hidden.forEach((object) => {
      object.visible = true;
    });
    owned.forEach((material) => material.dispose());
    target.dispose();
    scene.background = previous.background;
    scene.overrideMaterial = previous.override;
    gl.xr.enabled = previous.xr;
    gl.toneMapping = previous.tone;
    gl.autoClear = previous.autoClear;
    gl.setClearColor(previous.clear, previous.alpha);
    gl.setRenderTarget(previous.target);
  }
}
