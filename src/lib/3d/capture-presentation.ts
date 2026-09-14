import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { HalfFloatType, LinearSRGBColorSpace, RGBAFormat, UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';

export function exportDimensions(width: number, height: number, longEdge: number, maxTextureSize: number) {
  if (![width,height,longEdge,maxTextureSize].every(n=>Number.isFinite(n)&&n>0)) throw new Error('Dimensions de capture invalides');
  const edge=Math.min(longEdge,maxTextureSize,4096);
  const scale=Math.min(edge/Math.max(width,height),Math.sqrt(8_000_000/(width*height)));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
/** Render directly at the final resolution. Never resize a screenshot or alter the camera/edits. */
export function capturePresentation(gl:WebGLRenderer,scene:Scene,camera:Camera,longEdge:number) {
  const size=gl.getDrawingBufferSize(new Vector2());
  const {width,height}=exportDimensions(size.x,size.y,longEdge,gl.capabilities.maxTextureSize);
  const target=new WebGLRenderTarget(width,height,{format:RGBAFormat,type:UnsignedByteType});
  // OutputPass writes encoded display bytes; keep the target untagged to avoid
  // a second sRGB encoding by the framebuffer.
  const linear=new WebGLRenderTarget(width,height,{format:RGBAFormat,type:HalfFloatType});
  linear.texture.colorSpace=LinearSRGBColorSpace;
  const output=new OutputPass();
  const previous=gl.getRenderTarget();
  try {
    gl.setRenderTarget(linear);gl.clear();gl.render(scene,camera);
    // Three omits tone mapping on offscreen targets. Apply the same exposure and
    // output transfer explicitly, preserving HDR values until this final pass.
    output.render(gl,target,linear,0,false);
    const pixels=new Uint8Array(width*height*4);gl.readRenderTargetPixels(target,0,0,width,height,pixels);
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Capture indisponible');
    const image=ctx.createImageData(width,height);
    for(let y=0;y<height;y++)image.data.set(pixels.subarray(y*width*4,(y+1)*width*4),(height-1-y)*width*4);
    ctx.putImageData(image,0,0);
    return {dataUrl:canvas.toDataURL('image/png'),width,height};
  } finally {gl.setRenderTarget(previous);target.dispose();linear.dispose();output.dispose();}
}
