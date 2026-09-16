import { ACESFilmicToneMapping, HalfFloatType, RGBAFormat, SRGBColorSpace, WebGLRenderer, WebGLRenderTarget, type Camera, type Scene } from 'three';
import { WebGLPathTracer, GradientEquirectTexture } from 'three-gpu-pathtracer';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker';
import { snapshotScene } from './snapshot';
import { bindContextLoss, abortable, checkAbort, capabilityProblem, PATH_BUDGET, validatePathSettings, type DeviceFacts, type PathSettings, type PathProgress } from './policy';
import { capturePresentation, exportDimensions } from '../capture-presentation';

export function deviceFacts(renderer: WebGLRenderer): DeviceFacts {
 const gl=renderer.getContext(), info=gl.getExtension('WEBGL_debug_renderer_info');
 return { renderer: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)), webgl2:typeof WebGL2RenderingContext!=='undefined' && gl instanceof WebGL2RenderingContext, floatTarget:!!gl.getExtension('EXT_color_buffer_float'),floatLinear:!!gl.getExtension('OES_texture_float_linear'),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE),maxArrayLayers:gl.getParameter((gl as WebGL2RenderingContext).MAX_ARRAY_TEXTURE_LAYERS),memoryGB:(navigator as Navigator & {deviceMemory?:number}).deviceMemory };
}
let occupied=false;
export async function exportPathTracing(input:{source:Scene;camera:Camera;studio:WebGLRenderer;canvas:HTMLCanvasElement;settings:PathSettings;signal:AbortSignal;progress:(p:PathProgress)=>void;sky:{color:string;intensity:number}}) {
 if(occupied) throw new Error('Un export haute qualité est déjà en cours.');
 occupied=true;
 const {signal,settings,progress}=input,started=performance.now();
 let renderer:WebGLRenderer|undefined,tracer:WebGLPathTracer|undefined,worker:GenerateMeshBVHWorker|undefined,snapshot:Awaited<ReturnType<typeof snapshotScene>>|undefined,sky:GradientEquirectTexture|undefined;
 const controller=new AbortController();
 const cancel=()=>controller.abort(signal.reason??new DOMException('Calcul annulé','AbortError'));
 const unbindContext=bindContextLoss(input.canvas,controller);
 const job=controller.signal;
 signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();

 const limit=setTimeout(()=>controller.abort(new Error('Budget de 180 secondes atteint. Aucun résultat final produit. Réduisez la résolution ou les échantillons.')),PATH_BUDGET.maxMs);
 const update=(phase:string,samples=0,preparationProgress?:number)=>progress({phase,samples,target:settings.samples,elapsedMs:performance.now()-started,preparationProgress});
 const tick=()=>abortable(new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())),job);
 try {
  validatePathSettings(settings);checkAbort(job);update('Vérification du GPU');
  const facts=deviceFacts(input.studio), problem=capabilityProblem(facts);if(problem)throw new Error(problem);
  renderer=new WebGLRenderer({canvas:input.canvas,antialias:false,preserveDrawingBuffer:true,powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});
  const exportFacts=deviceFacts(renderer), exportProblem=capabilityProblem(exportFacts);if(exportProblem)throw new Error(exportProblem);
  renderer.debug.onShaderError=()=>controller.abort(new Error("Le programme de rendu n’est pas compatible avec ce GPU. Utilisez l’export actuel."));
  const checkGraphics=()=>{checkAbort(job);const gl=renderer!.getContext();if(gl.isContextLost())throw new Error("Contexte graphique perdu.");const code=gl.getError();if(code!==gl.NO_ERROR)throw new Error(`Ressources ou opération graphique indisponibles (WebGL ${code}). Aucun résultat final produit.`);};
  renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=input.studio.toneMappingExposure;renderer.outputColorSpace=SRGBColorSpace;
  renderer.setPixelRatio(1);renderer.setSize(32,32,false);
  // Short floating framebuffer check, before geometry preparation or shader compilation.
  const target=new WebGLRenderTarget(2,2,{type:HalfFloatType,format:RGBAFormat});
  try {renderer.setRenderTarget(target);const gl=renderer.getContext();if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Cible flottante non utilisable sur ce GPU.');}finally{renderer.setRenderTarget(null);target.dispose();}
  update('Copie du bâtiment complet');await tick();
  snapshot=await snapshotScene(input.source,input.camera,job);checkAbort(job);
  const size=input.studio.getDrawingBufferSize(new (await import('three')).Vector2());
  const {width,height}=exportDimensions(size.x,size.y,settings.longEdge,renderer.capabilities.maxTextureSize);
  // Same camera and full building, direct current presentation export, before PT lighting adaptation.
  update('Image de comparaison — rendu actuel');await tick();
  const reference=capturePresentation(input.studio,input.source,snapshot.camera,settings.longEdge,'presentation');checkAbort(job);
  if(reference.width!==width || reference.height!==height)throw new Error('Le cadrage a changé pendant la préparation. Relancez après stabilisation de la fenêtre.');
  if(!snapshot.scene.environment) {
   sky=new GradientEquirectTexture(128);sky.topColor.set(input.sky.color).multiplyScalar(input.sky.intensity);sky.bottomColor.copy(sky.topColor).multiplyScalar(.15);sky.exponent=1;sky.update();snapshot.scene.environment=sky;snapshot.scene.environmentIntensity=1;
  }
  // Chosen sunlight survives. Temporary raster compensations and local reflection probes never enter the snapshot.
  snapshot.scene.traverse(o=>{if('intensity' in o && typeof o.userData.chosenIntensity==='number')o.intensity=o.userData.chosenIntensity;});
  tracer=new WebGLPathTracer(renderer);worker=new GenerateMeshBVHWorker();tracer.setBVHWorker(worker);
  tracer.textureSize.set(PATH_BUDGET.textureSize,PATH_BUDGET.textureSize);tracer.bounces=PATH_BUDGET.bounces;tracer.transmissiveBounces=8;tracer.multipleImportanceSampling=true;
  tracer.rasterizeScene=false;tracer.dynamicLowRes=false;tracer.renderDelay=0;tracer.minSamples=1;tracer.fadeDuration=0;tracer.filterGlossyFactor=0;tracer.tiles.set(2,2);
  update('Préparation de la géométrie');await tick();
  const preparationLimit=setTimeout(()=>controller.abort(new Error('Préparation trop longue (30 s). Utilisez l’export actuel sur cet appareil.')),PATH_BUDGET.preparationMs);
  try {await abortable(tracer.setSceneAsync(snapshot.scene,snapshot.camera,{onProgress:value=>update('Préparation de la géométrie',0,value)}),job);}finally{clearTimeout(preparationLimit);}
  checkAbort(job);update('Vérification initiale — 32 × 32 pixels');
  const probeStart=performance.now();
  while(tracer.samples<1) {await tick();tracer.renderSample();if(performance.now()-probeStart>PATH_BUDGET.probeMs)throw new Error('La vérification initiale dépasse 8 secondes. Aucun calcul final lancé ; utilisez l’export actuel.');}
  renderer.getContext().finish();checkGraphics();
  if(performance.now()-probeStart>PATH_BUDGET.probeMs)throw new Error("Vérification GPU trop lente (8 s). Utilisez l’export actuel.");
  const probeMs=performance.now()-probeStart;
  const preparationMs=performance.now()-started-reference.metadata.calculationMs;
  renderer.setSize(width,height,false);tracer.tiles.set(4,4);tracer.reset();
  const calculationStart=performance.now();let lastUpdate=0;
  while(tracer.samples<settings.samples) {
   await tick();checkAbort(job);tracer.renderSample();
   if(performance.now()-lastUpdate>200){checkGraphics();update('Calcul progressif',tracer.samples);lastUpdate=performance.now();}
  }
  renderer.getContext().finish();checkGraphics();
  if(performance.now()-started>PATH_BUDGET.maxMs)throw new Error("Budget de calcul dépassé. Aucun résultat final produit.");
  checkAbort(job);const calculationMs=performance.now()-calculationStart;update('Encodage PNG',tracer.samples);await tick();
  const encodingStart=performance.now();
  const blob=await abortable(new Promise<Blob>((resolve,reject)=>input.canvas.toBlob(b=>b?resolve(b):reject(new Error('Encodage PNG impossible.')),'image/png')),job);
  const dataUrl=await abortable(new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Lecture PNG impossible.'));reader.readAsDataURL(blob);}),job);
  checkAbort(job);
  const metadata={mode:'Path tracing WebGL 2 · brut, sans débruitage',preparationMs,calculationMs,encodingMs:performance.now()-encodingStart,referenceMs:reference.metadata.calculationMs,probeMs,samples:tracer.samples,settings,bounces:PATH_BUDGET.bounces,device:exportFacts,browser:navigator.userAgent,diagnostics:snapshot.diagnostics,camera:{position:snapshot.camera.position.toArray(),quaternion:snapshot.camera.quaternion.toArray(),projection:snapshot.camera.projectionMatrix.toArray()},exposure:renderer.toneMappingExposure,width,height};
  console.info('pathtracing-export',JSON.stringify(metadata));
  return {dataUrl,width,height,metadata,reference};
 } finally {
  clearTimeout(limit);signal.removeEventListener('abort',cancel);unbindContext();
  (worker as (GenerateMeshBVHWorker & {dispose():void}) | undefined)?.dispose();tracer?.dispose();snapshot?.dispose();sky?.dispose();renderer?.dispose();renderer?.forceContextLoss();occupied=false;
 }
}
