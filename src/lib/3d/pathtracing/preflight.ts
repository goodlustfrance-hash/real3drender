import { Mesh, Texture, type Scene, type WebGLRenderer } from 'three';
import { capabilityProblem, checkAbort, PATH_BUDGET, validatePathSettings, type DeviceFacts, type PathSettings } from './policy.ts';

export type GpuKind = 'integrated' | 'dedicated' | 'unknown' | 'software';
export interface SceneCost { triangles:number; meshes:number; textures:number; textureBytes:number; estimatedBytes:number }
export interface GpuPreflight { allowed:boolean; gpu:GpuKind; device:DeviceFacts; reasons:string[]; cost?:SceneCost; settings:PathSettings }

/** Read the already-open context. Never allocate another context or run a benchmark. */
export function deviceFacts(renderer:WebGLRenderer):DeviceFacts {
 const gl=renderer.getContext(),info=gl.getExtension('WEBGL_debug_renderer_info');
 return {renderer:info?String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)):String(gl.getParameter(gl.RENDERER)),webgl2:typeof WebGL2RenderingContext!=='undefined'&&gl instanceof WebGL2RenderingContext,floatTarget:!!gl.getExtension('EXT_color_buffer_float'),floatLinear:!!gl.getExtension('OES_texture_float_linear'),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE),maxArrayLayers:gl.getParameter((gl as WebGL2RenderingContext).MAX_ARRAY_TEXTURE_LAYERS),memoryGB:typeof navigator==='undefined'?undefined:(navigator as Navigator&{deviceMemory?:number}).deviceMemory};
}
export function gpuKind(renderer:string):GpuKind {
 if(/swiftshader|llvmpipe|softpipe|software|microsoft basic|lavapipe/i.test(renderer))return 'software';
 // Intel Arc A/B discrete boards are not the integrated Arc GPUs in Core Ultra laptops.
 if(/Intel.*Arc\s+(?:[AB]\d{3}|Pro\s+[AB]\d{2,3})\b/i.test(renderer))return 'dedicated';
 if(/NVIDIA|GeForce|Quadro|RTX|Radeon.*(?:\bRX\s*\d|\bPro\b|\bVII\b)/i.test(renderer))return 'dedicated';
 if(/intel|iris|\bUHD\b|\bHD Graphics\b|Apple\s+(?:M\d|GPU)|Mali|Adreno|PowerVR|Radeon.*(?:\bGraphics\b|\b[6789]\d{2}M\b|Vega\s*\d)/i.test(renderer))return 'integrated';
 return 'unknown';
}

/** Conservative admission limits, not a measurement of watts, temperature or free VRAM. */
export function assessGpu(facts:DeviceFacts,settings:PathSettings,cost?:SceneCost):GpuPreflight {
 validatePathSettings(settings);
 const gpu=gpuKind(facts.renderer),reasons:string[]=[];
 const compatibility=capabilityProblem(facts);if(compatibility)reasons.push(compatibility);
 if(gpu==='integrated')reasons.push('GPU intégré ou à mémoire partagée détecté. Ce calcul est trop gourmand pour être lancé prudemment sur cet appareil et peut figer le PC, dès la préparation.');
 if(gpu==='unknown')reasons.push('Le navigateur ne permet pas d’identifier suffisamment la carte graphique. Le calcul intensif reste désactivé par précaution.');
 if(facts.memoryGB!==undefined&&facts.memoryGB<=4)reasons.push('La mémoire annoncée par le navigateur est trop limitée pour ce calcul intensif.');
 if(settings.longEdge**2*settings.samples>1600**2*128)reasons.push('Ces réglages demandent une charge de calcul trop élevée. Réduisez la résolution ou les échantillons, par exemple 800 px et 32 échantillons.');
 if(cost){
  if(!cost.meshes)reasons.push('Aucun objet 3D disponible pour le calcul.');
  if(cost.triangles>PATH_BUDGET.maxTriangles||cost.meshes>PATH_BUDGET.maxMeshes)reasons.push('Cette scène est trop complexe pour le budget du rendu local.');
  if(cost.textures>PATH_BUDGET.maxTextures||cost.estimatedBytes>PATH_BUDGET.maxBytes)reasons.push('Les objets et textures dépassent le budget mémoire prudent du rendu local.');
 }
 return {allowed:reasons.length===0,gpu,device:facts,reasons,cost,settings:{...settings}};
}

/** Metadata only: no cloning, vertex conversion, BVH, shader compilation or GPU allocation. */
export async function inspectSceneCost(scene:Scene,settings:PathSettings,signal:AbortSignal):Promise<SceneCost> {
 const stack=[scene as import('three').Object3D],textures=new Set<Texture>(),images=new Set<object>();
 let triangles=0,meshes=0,textureBytes=0,visited=0;
 const texture=(value:unknown)=>{
  if(!(value instanceof Texture)||value.isRenderTargetTexture)return;
  textures.add(value);const image=value.image as {width?:number;height?:number;data?:{byteLength:number}}|undefined;
  if(image&&!images.has(image)){images.add(image);textureBytes+=image.data?.byteLength??(image.width??0)*(image.height??0)*4;}
 };
 texture(scene.background);texture(scene.environment);
 while(stack.length){
  checkAbort(signal);const node=stack.pop()!;
  if(!node.visible||node.userData.renderHelper||node.userData.pathtracingOmit)continue;
  if(++visited>50_000)throw Error('La scène contient trop d’éléments pour une vérification légère. Utilisez l’image rapide.');
  if(node instanceof Mesh){
   const instances='isInstancedMesh' in node?(node as import('three').InstancedMesh).count:1;
   meshes+=instances;triangles+=(node.geometry.index?.count??node.geometry.getAttribute('position')?.count??0)/3*instances;
   for(const material of Array.isArray(node.material)?node.material:[node.material])for(const value of Object.values(material))texture(value);
  }
  stack.push(...node.children);
  if(visited%200===0)await new Promise(resolve=>setTimeout(resolve,0));
 }
 checkAbort(signal);
 return {triangles,meshes,textures:textures.size,textureBytes,estimatedBytes:triangles*200+textures.size*PATH_BUDGET.textureSize**2*4+textureBytes+settings.longEdge**2*64};
}
export async function preflightGpu(source:Scene,renderer:WebGLRenderer,settings:PathSettings,signal:AbortSignal):Promise<GpuPreflight> {
 checkAbort(signal);const facts=deviceFacts(renderer),deviceCheck=assessGpu(facts,settings);
 if(!deviceCheck.allowed)return deviceCheck;
 return assessGpu(facts,settings,await inspectSceneCost(source,settings,signal));
}
export function requireGpuAdmission(report:GpuPreflight){if(!report.allowed)throw Error(`Rendu GPU non lancé. ${report.reasons.join(' ')} Utilisez l’image studio rapide, moins exigeante.`);}
