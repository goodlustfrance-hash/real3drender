import { CubeCamera, WebGLCubeRenderTarget, WebGLRenderTarget, HalfFloatType, SRGBColorSpace, Scene, ShaderMaterial, PlaneGeometry, Mesh, OrthographicCamera, type WebGLRenderer } from "three";

/** Six views of the actual Studio scene, projected into one 2:1 image. No model inference. */
export function capturePanorama(renderer: WebGLRenderer, scene: Scene, position: { x: number; y: number; z: number }, signal: AbortSignal): string {
  signal.throwIfAborted();
  if (![position.x, position.y, position.z].every(Number.isFinite)) throw new Error("Position de visite invalide.");
  const width = 2048, height = 1024;
  const cube = new WebGLCubeRenderTarget(512, { type: HalfFloatType });
  const target = new WebGLRenderTarget(width, height);
  target.texture.colorSpace = SRGBColorSpace;
  const camera = new CubeCamera(.05, 1000, cube);
  camera.position.set(position.x, position.y, position.z);
  const material = new ShaderMaterial({
    uniforms: { panoramaCube: { value: cube.texture }, toneMappingExposure: { value: renderer.toneMappingExposure } },
    vertexShader: "varying vec2 panoramaUv; void main(){panoramaUv=uv;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `uniform samplerCube panoramaCube; varying vec2 panoramaUv;
      #include <common>
      #include <tonemapping_pars_fragment>
      void main(){
        float longitude=(panoramaUv.x-.5)*2.*PI;
        float latitude=(panoramaUv.y-.5)*PI;
        vec3 direction=vec3(-sin(longitude)*cos(latitude),sin(latitude),-cos(longitude)*cos(latitude));
        gl_FragColor=vec4(ACESFilmicToneMapping(textureCube(panoramaCube,direction).rgb),1.);
        #include <colorspace_fragment>
      }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), material), projection = new Scene(); projection.add(quad);
  const previous = { target: renderer.getRenderTarget(), face: renderer.getActiveCubeFace(), mip: renderer.getActiveMipmapLevel(), xr: renderer.xr.enabled };
  const hidden: import("three").Object3D[] = [];
  try {
    scene.traverse(object => {
      if (object.visible && (object.type.includes("Helper") || object.name === "studio-grid" || object.name === "dimensions-overlay")) { hidden.push(object); object.visible = false; }
    });
    renderer.xr.enabled = false;
    camera.update(renderer, scene);
    signal.throwIfAborted();
    renderer.setRenderTarget(target); renderer.render(projection, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
    const bytes = new Uint8Array(width * height * 4);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, bytes);
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("Capture 360 indisponible dans ce navigateur.");
    const pixels = context.createImageData(width, height);
    for (let y = 0; y < height; y++) pixels.data.set(bytes.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
    context.putImageData(pixels, 0, 0);
    signal.throwIfAborted();
    return canvas.toDataURL("image/jpeg", .9);
  } finally {
    for (const object of hidden) object.visible = true;
    renderer.xr.enabled = previous.xr;
    renderer.setRenderTarget(previous.target, previous.face, previous.mip);
    cube.dispose(); target.dispose(); quad.geometry.dispose(); material.dispose();
  }
}
