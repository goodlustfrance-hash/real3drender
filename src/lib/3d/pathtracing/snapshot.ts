import { EquirectangularReflectionMapping, Scene, Mesh, MeshStandardMaterial, MeshBasicMaterial, InterleavedBufferAttribute, RepeatWrapping, Vector2, LinearFilter, LinearMipmapLinearFilter, LinearMipmapNearestFilter, MeshPhysicalMaterial, BufferGeometry, BufferAttribute, Matrix4, Color, Texture, Light, DirectionalLight, SpotLight, type Camera, type Material, type InstancedMesh, type Object3D } from 'three';
import { PATH_BUDGET, checkAbort } from './policy.ts';

export function objectLabel(o: Object3D): string { return [o.parent?.name,o.name || o.type].filter(Boolean).join(' / '); }
export function assertTextureReady(t: Texture) {
 const image=t.image as {complete?:boolean;width?:number;height?:number}|undefined;
 if (!image || (image.complete === false) || !((image.width??0) > 0 && (image.height??0) > 0)) throw new Error(`Texture incomplète : ${t.name || t.source.uuid}. Attendez son chargement ou corrigez la ressource.`);
 if (t.isRenderTargetTexture) throw new Error(`Texture calculée non transférable : ${t.name || t.uuid}.`);
}
/** Owns every geometry, material and Texture object; image pixels are immutable shared inputs. */
export async function snapshotScene(source: Scene, camera: Camera, signal: AbortSignal, longEdge = 1600) {
 if(![800,1200,1600,2048].includes(longEdge))throw new Error("Résolution de calcul invalide.");
 const scene=new Scene(), geometries=new Set<BufferGeometry>(), materials=new Set<Material>(), textures=new Map<Texture,Texture>();
 const imageSources=new Set<object>();
 const warnings=new Set<string>(); const objects: Object3D[]=[];
 source.updateMatrixWorld(true); camera.updateMatrixWorld(true);
 source.traverseVisible(o=>objects.push(o));
 let triangles=0, meshCount=0, instances=0, textureBytes=0;
 const dispose=()=>{geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());scene.clear();};
 function texture(t: Texture) {
  assertTextureReady(t);
  if(!textures.has(t)) { const copy=t.clone();copy.needsUpdate=true;textures.set(t,copy); const image=t.image as {width:number;height:number;data?:{byteLength:number}};if(!imageSources.has(image)){ imageSources.add(image); textureBytes+=image.data?.byteLength ?? image.width*image.height*4; } }
  if(textures.size>PATH_BUDGET.maxTextures) throw new Error('Trop de textures pour le budget de cet export (64 maximum).');
  return textures.get(t)!;
 }
 function material(m: Material, o: Object3D): Material {
  if(!m.visible)throw new Error(`Matériau masqué non pris en charge : ${objectLabel(o)}.`);
  if(m instanceof MeshBasicMaterial && o.userData.entityType==='room') {
   const c=new MeshStandardMaterial({color:m.color,transparent:m.transparent,opacity:m.opacity,side:m.side,roughness:1});materials.add(c);warnings.add('Sols sans finition choisie : couleur de repérage conservée sur un matériau mat.');return c;
  }
  if(!(m instanceof MeshStandardMaterial)) throw new Error(`Matériau non pris en charge : ${objectLabel(o)} (${m.type}). Export actuel disponible.`);
  if(m.onBeforeCompile !== MeshStandardMaterial.prototype.onBeforeCompile) throw new Error(`Shader personnalisé non pris en charge : ${objectLabel(o)}.`);
  if(m.wireframe || m.clippingPlanes?.length || (m.envMap && m.envMap!==source.environment))throw new Error(`Matériau avec découpe, filaire ou reflet local non pris en charge : ${objectLabel(o)}.`);
  if(m instanceof MeshPhysicalMaterial && m.anisotropy>0)throw new Error(`Anisotropie non prise en charge : ${objectLabel(o)}.`);
  if(m.displacementMap || m.bumpMap || m.lightMap) throw new Error(`Relief ou éclairage précalculé non pris en charge : ${objectLabel(o)}.`);
  const glass=o.name==='joinery-panel' && m.transparent;
  const c=glass?new MeshPhysicalMaterial():m.clone();
  if(glass) { MeshStandardMaterial.prototype.copy.call(c,m);
   Object.assign(c,{transmission:.92,thickness:.008,ior:1.5,transparent:false,opacity:1,metalness:0});
   warnings.add('Vitrage de menuiserie : transmission 0,92, épaisseur 8 mm, IOR 1,5 sur la copie de rendu.');
  }
  materials.add(c);
  for(const [key,value] of Object.entries(c)) if(value instanceof Texture) {
   if(key==='aoMap') { (c as unknown as Record<string,unknown>)[key]=null; warnings.add('Occlusion précalculée désactivée : les contacts sont calculés par les rayons.'); }
   else {
    if(value.channel!==0)throw new Error(`Canal UV ${value.channel} non pris en charge : ${objectLabel(o)} / ${key}.`);
    if(value.magFilter!==LinearFilter || !new Set<number>([LinearFilter,LinearMipmapLinearFilter,LinearMipmapNearestFilter]).has(value.minFilter))throw new Error(`Filtrage de texture non pris en charge : ${objectLabel(o)} / ${key}.`);
    if(value.wrapS!==RepeatWrapping || value.wrapT!==RepeatWrapping) {
     // Atlas repeat is fixed upstream. Clamp/mirror are equivalent only inside the base UV tile.
     const uv=(o as Mesh).geometry.getAttribute('uv'), uvMatrix=value.matrixAutoUpdate ? value.matrix.clone().setUvTransform(value.offset.x,value.offset.y,value.repeat.x,value.repeat.y,value.rotation,value.center.x,value.center.y) : value.matrix;
     if(uv)for(let i=0;i<uv.count;i++){const p=new Vector2(uv.getX(i),uv.getY(i)).applyMatrix3(uvMatrix);if((value.wrapS!==RepeatWrapping&&(p.x<0||p.x>1))||(value.wrapT!==RepeatWrapping&&(p.y<0||p.y>1)))throw new Error(`Répétition de texture non prise en charge : ${objectLabel(o)} / ${key}.`);}
    }
    (c as unknown as Record<string,unknown>)[key]=texture(value);
   }
  }
  return c;
 }
 try {
  scene.background=source.background instanceof Color ? source.background.clone() : source.background instanceof Texture ? texture(source.background) : null;
  scene.backgroundIntensity=source.backgroundIntensity;scene.environmentIntensity=source.environmentIntensity;
  scene.environmentRotation.copy(source.environmentRotation);scene.backgroundRotation.copy(source.backgroundRotation);
  if(source.environment) {
   // The raster environment is a GPU-prefiltered PMREM, not an image the ray tracer can read.
   // ArchitecturalDaylight keeps the original equirectangular sky as the background.
   const environment = source.environment.isRenderTargetTexture && source.background instanceof Texture && source.background.mapping === EquirectangularReflectionMapping ? source.background : source.environment;
   scene.environment=texture(environment);
  }
  for(let i=0;i<objects.length;i++) {
   checkAbort(signal); const o=objects[i];
   if(o.userData.pathtracingOmit) { warnings.add(String(o.userData.pathtracingOmit)); continue; }
   if(o instanceof Mesh) {
    if('isBatchedMesh' in o || 'isSkinnedMesh' in o || o.morphTargetInfluences?.some(v=>v!==0)) throw new Error(`Maillage animé ou groupé non pris en charge : ${objectLabel(o)}. Aucun objet n’a été retiré.`);
    const inst='isInstancedMesh' in o ? o as InstancedMesh : null;
    if(inst?.morphTexture)throw new Error(`Instances avec morphologie animée non prises en charge : ${objectLabel(o)}.`);
    const count=inst?.count ?? 1;
    triangles+=(o.geometry.index?.count ?? o.geometry.attributes.position.count)/3*count;meshCount+=count;instances+=inst?count:0;
    if(triangles>PATH_BUDGET.maxTriangles || meshCount>PATH_BUDGET.maxMeshes) throw new Error(`Scène trop volumineuse : ${Math.round(triangles)} triangles, ${meshCount} maillages. Budget : 750 000 / 12 000.`);
    if(o.geometry.drawRange.start!==0 || o.geometry.drawRange.count!==Infinity) throw new Error(`Plage de géométrie partielle non prise en charge : ${objectLabel(o)}.`);
    const g=o.geometry.clone();geometries.add(g);
    for(const [key,a] of Object.entries(g.attributes)) if(a instanceof InterleavedBufferAttribute) {
     const values=new Float32Array(a.count*a.itemSize);
     for(let j=0;j<a.count;j++)for(let k=0;k<a.itemSize;k++)values[j*a.itemSize+k]=a.getComponent(j,k);
     g.setAttribute(key,new BufferAttribute(values,a.itemSize));
    }
    const base=Array.isArray(o.material)?o.material.map(m=>material(m,o)):material(o.material,o);
    for(let n=0;n<count;n++) {
     const mesh=new Mesh(g,base);mesh.name=objectLabel(o);mesh.matrixAutoUpdate=false;
     mesh.matrix.copy(o.matrixWorld);
     if(inst) {
      const matrix=new Matrix4();inst.getMatrixAt(n,matrix);mesh.matrix.multiply(matrix);
      if(inst.instanceColor) {
       const color=new Color();inst.getColorAt(n,color);
       const tint=(m:Material)=>{const c=(m as MeshStandardMaterial).clone();c.color.multiply(color);materials.add(c);return c;};
       mesh.material=Array.isArray(base)?base.map(tint):tint(base);
      }
     }
     scene.add(mesh);
    }
   } else if(o instanceof Light) {
    if(o.type==='AmbientLight'||o.type==='HemisphereLight') { warnings.add('Ambiante et hémisphérique du Studio remplacées par un seul ciel ; aucun éclairage artificiel de fenêtre.');continue; }
    if(!['DirectionalLight','PointLight','SpotLight','RectAreaLight'].includes(o.type)) throw new Error(`Lumière non prise en charge : ${objectLabel(o)}.`);
    const light=o.clone();light.position.setFromMatrixPosition(o.matrixWorld);light.quaternion.setFromRotationMatrix(o.matrixWorld);scene.add(light);
    for(const [key,value] of Object.entries(light))if(value instanceof Texture)(light as unknown as Record<string,unknown>)[key]=texture(value);
    if(o instanceof DirectionalLight || o instanceof SpotLight) { const l=light as DirectionalLight | SpotLight;l.target=o.target.clone();o.target.updateMatrixWorld(true);l.target.position.setFromMatrixPosition(o.target.matrixWorld);scene.add(l.target); }
   } else if('isLine' in o || 'isPoints' in o || 'isSprite' in o) throw new Error(`Élément non pris en charge : ${objectLabel(o)}. Utilisez l’export actuel.`);
   if(i%40===0) await new Promise(resolve=>setTimeout(resolve,0));
  }
  const estimatedBytes=triangles*200 + textures.size*PATH_BUDGET.textureSize**2*4 + textureBytes + longEdge**2*64;
  if(estimatedBytes>PATH_BUDGET.maxBytes) throw new Error(`Budget mémoire dépassé (${Math.ceil(estimatedBytes/1024**2)} Mio estimés, maximum 512 Mio).`);
  if(!meshCount) throw new Error('La scène ne contient aucun maillage exportable.');
  scene.updateMatrixWorld(true);
  const view=camera.clone();camera.matrixWorld.decompose(view.position,view.quaternion,view.scale);view.updateMatrixWorld(true);
  return {scene,camera:view,dispose,diagnostics:{triangles,meshes:meshCount,instances,textures:textures.size,estimatedBytes,warnings:[...warnings]}};
 } catch(error) {dispose();throw error;}
}
