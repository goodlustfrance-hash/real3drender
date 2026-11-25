import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { preparePresentation } from './presentation-quality.ts';
import { deviceFacts } from './pathtracing/preflight.ts';
import { rasterSettings } from './raster-policy.ts';
import { rasterAntialias } from './raster-antialias.ts';
import { HalfFloatType, LinearSRGBColorSpace, RGBAFormat, UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';

export function exportDimensions(width: number, height: number, longEdge: number, maxTextureSize: number) {
  if (![width,height,longEdge,maxTextureSize].every(n=>Number.isFinite(n)&&n>0)) throw new Error('Dimensions de capture invalides');
  const edge=Math.min(longEdge,maxTextureSize,4096);
  const scale=Math.min(edge/Math.max(width,height),Math.sqrt(8_000_000/(width*height)));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
/** Render directly at the final resolution. Never resize a screenshot or alter the camera/edits. */
export function capturePresentation(gl:WebGLRenderer,scene:Scene,camera:Camera,longEdge:number, quality: "studio" | "presentation" = "studio", aspect?: number) {
  const admission=rasterSettings(deviceFacts(gl),longEdge,quality);
  longEdge=admission.longEdge;quality=admission.quality;
  const started=performance.now();
  const size=gl.getDrawingBufferSize(new Vector2());
  if (aspect) size.y = size.x / aspect;
  const {width,height}=exportDimensions(size.x,size.y,longEdge,gl.capabilities.maxTextureSize);
  const target=new WebGLRenderTarget(width,height,{format:RGBAFormat,type:UnsignedByteType,depthBuffer:false});
  const encoded=target.clone();
  // OutputPass writes encoded display bytes; keep the target untagged to avoid
  // a second sRGB encoding by the framebuffer.
  const linear=new WebGLRenderTarget(width,height,{format:RGBAFormat,type:HalfFloatType});
  linear.texture.colorSpace=LinearSRGBColorSpace;
  if(quality==='presentation')linear.samples=Math.min(4,gl.capabilities.maxSamples);
  const {output,smoothing}=rasterAntialias(width,height);
  const previous=gl.getRenderTarget();
  let prepared:ReturnType<typeof preparePresentation>|undefined;
  let ao:GTAOPass|undefined;
  let shaded:WebGLRenderTarget|undefined;
  try {
    if(quality==='presentation') prepared=preparePresentation(gl,scene,camera);
    gl.setRenderTarget(linear);gl.clear();gl.render(scene,camera);
    let outputInput=linear;
    if(prepared) {
      shaded=linear.clone();
      ao=new GTAOPass(scene,camera,width,height);
      ao.updateGtaoMaterial({radius:.5,thickness:.08,distanceFallOff:1,scale:1,samples:12,screenSpaceRadius:false});
      ao.updatePdMaterial({radius:4,samples:8});ao.blendIntensity=1.15;
      // Glass is not an opaque occluder. Preserve it in RGB, omit it from AO depth only.
      const visibility=prepared.glass.map(mesh=>mesh.visible);
      try {prepared.glass.forEach(mesh=>{mesh.visible=false;});ao.render(gl,shaded,linear,0,false);}
      finally {prepared.glass.forEach((mesh,i)=>{mesh.visible=visibility[i];});}
      outputInput=shaded;
    }
    // Three omits tone mapping on offscreen targets. Apply the same exposure and
    // output transfer explicitly, preserving HDR values until this final pass.
    output.render(gl,encoded,outputInput,0,false);
    // Offscreen Studio targets do not inherit the canvas antialias option.
    // A bounded FXAA pass also smooths textures/foliage, on every export route.
    smoothing.render(gl,target,encoded,0,false);
    const pixels=new Uint8Array(width*height*4);gl.readRenderTargetPixels(target,0,0,width,height,pixels);
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Capture indisponible');
    const image=ctx.createImageData(width,height);
    for(let y=0;y<height;y++)image.data.set(pixels.subarray(y*width*4,(y+1)*width*4),(height-1-y)*width*4);
    ctx.putImageData(image,0,0);
    const dataUrl=canvas.toDataURL('image/png');
    const metadata={mode:quality==='presentation'?'WebGL · reflets locaux + occlusion GTAO':'WebGL Studio',antialiasing:'FXAA',width,height,warning:admission.warning,calculationMs:Math.round(performance.now()-started),camera:{position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),projection:camera.projectionMatrix.toArray()},diagnostics:prepared?.diagnostics};
    console.info('presentation-export',JSON.stringify(metadata));
    return {dataUrl,width,height,metadata};
  } finally {prepared?.restore();gl.setRenderTarget(previous);ao?.dispose();shaded?.dispose();target.dispose();encoded.dispose();linear.dispose();output.dispose();smoothing.dispose();}
}
