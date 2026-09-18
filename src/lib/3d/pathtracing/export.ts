import { ACESFilmicToneMapping, HalfFloatType, RGBAFormat, SRGBColorSpace, WebGLRenderer, WebGLRenderTarget, type Camera, type Scene } from 'three';
import { WebGLPathTracer, GradientEquirectTexture } from 'three-gpu-pathtracer';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker';
import { snapshotScene } from './snapshot';
import { bindContextLoss, abortable, checkAbort, capabilityProblem, PATH_BUDGET, validatePathSettings, type DeviceFacts, type PathSettings, type PathProgress } from './policy';
import { createStepJournal, isEmptyPathResult } from './report';
import { capturePresentation, exportDimensions } from '../capture-presentation';

export function deviceFacts(renderer: WebGLRenderer): DeviceFacts {
 const gl=renderer.getContext(), info=gl.getExtension('WEBGL_debug_renderer_info');
 return { renderer: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)), webgl2:typeof WebGL2RenderingContext!=='undefined' && gl instanceof WebGL2RenderingContext, floatTarget:!!gl.getExtension('EXT_color_buffer_float'),floatLinear:!!gl.getExtension('OES_texture_float_linear'),maxTextureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE),maxArrayLayers:gl.getParameter((gl as WebGL2RenderingContext).MAX_ARRAY_TEXTURE_LAYERS),memoryGB:(navigator as Navigator & {deviceMemory?:number}).deviceMemory };
}
let occupied=false;
/** Runtime-verified engine state missing from the 0.0.24 typings: the engine exposes
 *  `isCompiling` (async shader compilation in progress) and renders nothing while it is set. */
type PathTracerWithCompileState=WebGLPathTracer&{readonly isCompiling:boolean};
const withCompileState=(t:WebGLPathTracer):PathTracerWithCompileState=>{if(typeof (t as PathTracerWithCompileState).isCompiling!=='boolean')throw new Error('Version du moteur de calcul non supportée (état de compilation indisponible).');return t as PathTracerWithCompileState;};
/** Timings of every preparation step, reported in the result metadata for diagnosis. */
type StepMs={contextMs:number;snapshotMs:number;scenePreparationMs:number;shaderCompileMs:number;probeMs:number;referenceRasterMs:number};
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
 const journal=createStepJournal();
 for(const [id,label] of [['gpu','Vérification du GPU'],['context','Contexte de calcul'],['snapshot','Copie du bâtiment complet'],['scene-preparation','Préparation de la géométrie'],['shader-compile','Compilation des shaders'],['probe','Vérification initiale 32 × 32'],['reference-raster','Image de comparaison'],['calculation','Calcul progressif'],['encoding','Encodage PNG']]) journal.declare(id,label);
 const update=(phase:string,samples=0,preparationProgress?:number)=>progress({phase,samples,target:settings.samples,elapsedMs:performance.now()-started,preparationProgress,steps:journal.snapshot()});
 const tick=()=>abortable(new Promise<void>(resolve=>requestAnimationFrame(()=>resolve())),job);
 const steps:StepMs={contextMs:0,snapshotMs:0,scenePreparationMs:0,shaderCompileMs:0,probeMs:0,referenceRasterMs:0};
 try {
  validatePathSettings(settings);checkAbort(job);
  journal.begin('gpu');update('Vérification du GPU');
  const facts=deviceFacts(input.studio), problem=capabilityProblem(facts);if(problem)throw new Error(problem);
  journal.succeed('gpu',facts.renderer);
  const contextStart=performance.now();
  journal.begin('context');
  renderer=new WebGLRenderer({canvas:input.canvas,antialias:false,preserveDrawingBuffer:true,powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});
  const exportFacts=deviceFacts(renderer), exportProblem=capabilityProblem(exportFacts);if(exportProblem)throw new Error(exportProblem);
  // Capture the driver-side diagnostics of a failed program instead of dropping them: the
  // exact shader logs go into the surfaced error and the modal diagnostic.
  renderer.debug.onShaderError=(gl,program,vertexShader,fragmentShader)=>{const vertexLog=gl.getShaderInfoLog(vertexShader)||'';const fragmentLog=gl.getShaderInfoLog(fragmentShader)||'';const excerpt=(vertexLog+' '+fragmentLog).replace(/\s+/g,' ').slice(0,300);controller.abort(new Error(`Le programme de rendu n’est pas compatible avec ce GPU. ${excerpt||'Aucun détail fourni par le pilote.'} Utilisez l’export actuel.`));};
  const checkGraphics=()=>{checkAbort(job);const gl=renderer!.getContext();if(gl.isContextLost())throw new Error("Contexte graphique perdu.");const code=gl.getError();if(code!==gl.NO_ERROR)throw new Error(`Ressources ou opération graphique indisponibles (WebGL ${code}). Aucun résultat final produit.`);};
  renderer.toneMapping=ACESFilmicToneMapping;renderer.toneMappingExposure=input.studio.toneMappingExposure;renderer.outputColorSpace=SRGBColorSpace;
  renderer.setPixelRatio(1);renderer.setSize(32,32,false);
  // Short floating framebuffer check, before geometry preparation or shader compilation.
  const target=new WebGLRenderTarget(2,2,{type:HalfFloatType,format:RGBAFormat});
  try {renderer.setRenderTarget(target);const gl=renderer.getContext();if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw new Error('Cible flottante non utilisable sur ce GPU.');}finally{renderer.setRenderTarget(null);target.dispose();}
  steps.contextMs=performance.now()-contextStart;
  journal.succeed('context',`${steps.contextMs.toFixed(0)} ms`);
  journal.begin('snapshot');update('Copie du bâtiment complet');await tick();
  const snapshotStart=performance.now();
  snapshot=await snapshotScene(input.source,input.camera,job);checkAbort(job);
  steps.snapshotMs=performance.now()-snapshotStart;
  journal.succeed('snapshot',`${snapshot.diagnostics.triangles.toFixed(0)} triangles · ${snapshot.diagnostics.meshes} maillages · ${steps.snapshotMs.toFixed(0)} ms`);
  const size=input.studio.getDrawingBufferSize(new (await import('three')).Vector2());
  const {width,height}=exportDimensions(size.x,size.y,settings.longEdge,renderer.capabilities.maxTextureSize);
  if(!snapshot.scene.environment) {
   sky=new GradientEquirectTexture(128);sky.topColor.set(input.sky.color).multiplyScalar(input.sky.intensity);sky.bottomColor.copy(sky.topColor).multiplyScalar(.15);sky.exponent=1;sky.update();snapshot.scene.environment=sky;snapshot.scene.environmentIntensity=1;
  }
  // Chosen sunlight survives. Temporary raster compensations and local reflection probes never enter the snapshot.
  snapshot.scene.traverse(o=>{if('intensity' in o && typeof o.userData.chosenIntensity==='number')o.intensity=o.userData.chosenIntensity;});
  update('Préparation de la géométrie');await tick();
  tracer=new WebGLPathTracer(renderer);worker=new GenerateMeshBVHWorker();tracer.setBVHWorker(worker);
  const engine=withCompileState(tracer);
  tracer.textureSize.set(PATH_BUDGET.textureSize,PATH_BUDGET.textureSize);tracer.bounces=PATH_BUDGET.bounces;tracer.transmissiveBounces=PATH_BUDGET.transmissiveBounces;tracer.multipleImportanceSampling=true;
  tracer.rasterizeScene=false;tracer.dynamicLowRes=false;tracer.renderDelay=0;tracer.minSamples=1;tracer.fadeDuration=0;tracer.filterGlossyFactor=0;tracer.tiles.set(2,2);
  const preparationLimit=setTimeout(()=>controller.abort(new Error('Préparation trop longue (30 s). Utilisez l’export actuel sur cet appareil.')),PATH_BUDGET.preparationMs);
  const preparationStart=performance.now();
  journal.begin('scene-preparation');
  try {await abortable(tracer.setSceneAsync(snapshot.scene,snapshot.camera,{onProgress:value=>update('Préparation de la géométrie',0,value)}),job);}finally{clearTimeout(preparationLimit);}
  checkAbort(job);
  steps.scenePreparationMs=performance.now()-preparationStart;
  journal.succeed('scene-preparation',`${steps.scenePreparationMs.toFixed(0)} ms`);
  // The engine compiles its path-tracing shader pipeline ASYNCHRONOUSLY (renderer.compileAsync
  // behind engine.isCompiling) and renderSample() deliberately renders NOTHING while a
  // compilation is pending — samples stay at 0. A rejected compilation is never caught by the
  // library: isCompiling stays true forever and the sample loop would spin silently. So the
  // compilation is awaited EXPLICITLY here, with a live progress phase (the main thread stays
  // free), and an explicit failure when it never settles.
  journal.begin('shader-compile');
  update('Compilation des shaders de calcul — le calcul démarre dès qu’elle termine');await tick();await tick();
  checkAbort(job);
  const compileStart=performance.now();let compileSeen=false,lastCompileAnnounce=0;
  while(true){
   checkAbort(job);
   if(engine.isCompiling)compileSeen=true;
   if(compileSeen&&!engine.isCompiling)break;
   const compileElapsed=performance.now()-compileStart;
   if(compileElapsed>PATH_BUDGET.compileMs) throw new Error(`La compilation des shaders n’a pas abouti sur ce GPU après ${(PATH_BUDGET.compileMs/1000).toFixed(0)} s (pilote ou GPU incompatible). Utilisez l’export actuel ; le diagnostic copiable décrit l’étape exacte.`);
   if(performance.now()-lastCompileAnnounce>250){update(`Compilation des shaders de calcul — ${(compileElapsed/1000).toFixed(0)} s`);lastCompileAnnounce=performance.now();}
   if(!compileSeen)tracer.renderSample(); // ask again until the engine starts compiling
   await tick();
  }
  steps.shaderCompileMs=performance.now()-compileStart;
  journal.succeed('shader-compile',`${(steps.shaderCompileMs/1000).toFixed(1)} s`);
  // Progress guard: real finished 32×32 samples measure how long one image takes on this GPU.
  // renderSample is only called when the engine is NOT compiling, so samples always advance
  // here — otherwise the phase budget fails explicitly instead of spinning at zero.
  journal.begin('probe');
  update('Vérification initiale — 32 × 32 pixels');
  const probeStart=performance.now();let probeSamples=0;
  while(probeSamples<3){
   checkAbort(job);
   if(engine.isCompiling){await tick();if(performance.now()-probeStart>PATH_BUDGET.compileMs)throw new Error('Le moteur recompile ses shaders sans finir. Utilisez l’export actuel sur cet appareil.');continue;}
   tracer.renderSample();probeSamples=tracer.samples;
   if(probeSamples<3){await tick();if(performance.now()-probeStart>PATH_BUDGET.probeMs)throw new Error(`Les premières images de test de 32×32 pixels n’ont pas pu être calculées en ${PATH_BUDGET.probeMs/1000} s sur ce GPU. Aucun calcul final lancé ; utilisez l’export actuel.`);}
  }
  renderer.getContext().finish();checkGraphics();
  steps.probeMs=performance.now()-probeStart;
  const perSampleMs=steps.probeMs/Math.max(1,probeSamples);
  journal.succeed('probe',`${perSampleMs.toFixed(0)} ms par image test · ${probeSamples} échantillons`);
  // Reference raster AFTER the heavy preparation: the snapshot adaptations never touch the
  // Studio scene, and a preparation failure no longer wastes a full-resolution raster pass.
  journal.begin('reference-raster');
  // Two frames before the one remaining synchronous GPU pass: the announcement is painted.
  update('Image de comparaison — rendu actuel');await tick();await tick();
  const referenceStart=performance.now();
  const reference=capturePresentation(input.studio,input.source,snapshot.camera,settings.longEdge,'presentation');checkAbort(job);
  steps.referenceRasterMs=performance.now()-referenceStart;
  if(reference.width!==width || reference.height!==height)throw new Error('Le cadrage a changé pendant la préparation. Relancez après stabilisation de la fenêtre.');
  journal.succeed('reference-raster',`${steps.referenceRasterMs.toFixed(0)} ms`);
  const preparationMs=steps.contextMs+steps.snapshotMs+steps.scenePreparationMs+steps.shaderCompileMs+steps.probeMs+steps.referenceRasterMs;
  renderer.setSize(width,height,false);tracer.tiles.set(4,4);tracer.reset();
  const calculationStart=performance.now();let lastUpdate=0,lastSampleAdvance=performance.now();
  journal.begin('calculation');
  while(tracer.samples<settings.samples) {
   checkAbort(job);
   if(engine.isCompiling){ // surprise recompilation mid-calculation: wait it out, bounded
    await tick();
    if(performance.now()-calculationStart>PATH_BUDGET.compileMs)throw new Error('Le moteur recompile ses shaders pendant le calcul sans terminer. Utilisez l’export actuel sur cet appareil.');
    continue;
   }
   const before=tracer.samples;
   tracer.renderSample();
   if(tracer.samples>before)lastSampleAdvance=performance.now();
   else if(performance.now()-lastSampleAdvance>PATH_BUDGET.probeMs*2)throw new Error(`Le calcul n’a plus progressé pendant ${PATH_BUDGET.probeMs*2/1000} s (dernier échantillon : ${tracer.samples}/${settings.samples}). Annulé proprement ; utilisez l’export actuel.`);
   if(performance.now()-lastUpdate>200){checkGraphics();update('Calcul progressif',tracer.samples);lastUpdate=performance.now();}
   await tick();
  }
  renderer.getContext().finish();checkGraphics();
  if(performance.now()-started>PATH_BUDGET.maxMs)throw new Error("Budget de calcul dépassé. Aucun résultat final produit.");
  checkAbort(job);const calculationMs=performance.now()-calculationStart;
  journal.succeed('calculation',`${tracer.samples} échantillons · ${calculationMs.toFixed(0)} ms`);
  journal.begin('encoding');update('Encodage PNG',tracer.samples);await tick();await tick();
  const encodingStart=performance.now();
  const blob=await abortable(new Promise<Blob>((resolve,reject)=>input.canvas.toBlob(b=>b?resolve(b):reject(new Error('Encodage PNG impossible.')),'image/png')),job);
  const dataUrl=await abortable(new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Lecture PNG impossible.'));reader.readAsDataURL(blob);}),job);
  checkAbort(job);
  if(isEmptyPathResult(dataUrl)) throw new Error(`Le calcul s’est terminé sans image exploitable (PNG ${blob.size} octets). Réessayez une fois ; l’export actuel reste disponible.`);
  journal.succeed('encoding',`${blob.size} octets`);
  const metadata={mode:'Path tracing WebGL 2 · brut, sans débruitage',preparationMs,calculationMs,encodingMs:performance.now()-encodingStart,referenceMs:reference.metadata.calculationMs,stepMs:steps,perSampleProbeMs:perSampleMs,steps:journal.snapshot(),samples:tracer.samples,settings,bounces:PATH_BUDGET.bounces,transmissiveBounces:PATH_BUDGET.transmissiveBounces,device:exportFacts,browser:navigator.userAgent,diagnostics:snapshot.diagnostics,camera:{position:snapshot.camera.position.toArray(),quaternion:snapshot.camera.quaternion.toArray(),projection:snapshot.camera.projectionMatrix.toArray()},exposure:renderer.toneMappingExposure,width,height};
  console.info('pathtracing-export',JSON.stringify(metadata));
  return {dataUrl,width,height,metadata,reference};
 } catch(error) {
  // The failing step is recorded before the rejection travels on: the modal diagnostic
  // shows WHERE the pipeline stopped, with the exact message, even on aborts.
  const failure=error instanceof Error?error.message:String(error);
  const running=journal.runningStep();if(running)journal.fail(running.id,failure);
  progress({phase:'Échec',samples:0,target:settings.samples,elapsedMs:performance.now()-started,steps:journal.snapshot()});
  throw error;
 } finally {
  clearTimeout(limit);signal.removeEventListener('abort',cancel);unbindContext();
  (worker as (GenerateMeshBVHWorker & {dispose():void}) | undefined)?.dispose();tracer?.dispose();snapshot?.dispose();sky?.dispose();renderer?.dispose();renderer?.forceContextLoss();occupied=false;
 }
}
