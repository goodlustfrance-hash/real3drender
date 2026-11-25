/** Deliberately bounded first release. No automatic retries or software override. */
export const PATH_BUDGET = { maxTriangles: 750_000, maxMeshes: 12_000, maxTextures: 64, textureSize: 1024, maxBytes: 512 * 1024 ** 2, maxMs: 600_000, preparationMs: 30_000, compileMs: 30_000, probeMs: 8_000, bounces: 6, transmissiveBounces: 2 } as const;
export type PathSettings = { longEdge: 800 | 1200 | 1600 | 2048; samples: 32 | 128 | 256 | 500 };
export type PathProgress = { phase: string; samples: number; target: number; elapsedMs: number; preparationProgress?: number; steps?: import('./report.ts').PathStep[] };
export type DeviceFacts = { renderer: string; webgl2: boolean; floatTarget: boolean; floatLinear: boolean; maxTextureSize: number; maxArrayLayers: number; memoryGB?: number };
export function capabilityProblem(f: DeviceFacts): string | null {
 if (!f.webgl2 || !f.floatTarget || !f.floatLinear) return 'WebGL 2, les cibles couleur flottantes et leur filtrage linéaire sont nécessaires.';
 if (/swiftshader|llvmpipe|softpipe|software|microsoft basic|lavapipe/i.test(f.renderer)) return `Rendu logiciel détecté (${f.renderer}). Le calcul haute qualité est réservé au GPU de votre appareil.`;
 if (!f.renderer || /^(WebKit WebGL|WebGL|unknown)$/i.test(f.renderer)) return 'Le navigateur ne permet pas de vérifier le GPU matériel. Essayez un navigateur avec accélération matérielle.';
 if (f.maxTextureSize < 4096 || f.maxArrayLayers < 64 || (f.memoryGB !== undefined && f.memoryGB < 4)) return 'Les ressources graphiques annoncées sont insuffisantes pour cet export.';
 return null;
}
export function validatePathSettings(s: PathSettings) {
 if (![800,1200,1600,2048].includes(s.longEdge) || ![32,128,256,500].includes(s.samples)) throw new Error('Budget de calcul invalide.');
}
export function checkAbort(signal: AbortSignal) { if(signal.aborted) throw signal.reason ?? new DOMException('Calcul annulé','AbortError'); }
export async function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
 checkAbort(signal);
 let listener: () => void = () => {};
 try { return await Promise.race([work,new Promise<never>((_,reject)=>{listener=()=>reject(signal.reason ?? new DOMException('Calcul annulé','AbortError'));signal.addEventListener('abort',listener,{once:true});})]); }
 finally {signal.removeEventListener('abort',listener);}
}
/** Same abort path for user cancellation, context loss, and resource exhaustion. */
export function bindContextLoss(target: EventTarget, controller: AbortController) {
 const lost=(event:Event)=>{event.preventDefault();controller.abort(new Error('Contexte graphique perdu. Réessayez après récupération ou utilisez l’export actuel.'));};
 target.addEventListener('webglcontextlost',lost);
 return ()=>target.removeEventListener('webglcontextlost',lost);
}
