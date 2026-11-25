import { AmbientLight, Box3, CubeCamera, DirectionalLight, HemisphereLight, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, SpotLight, PMREMGenerator, Vector3, WebGLCubeRenderTarget, HalfFloatType, type Camera, type Scene, type WebGLRenderer } from 'three';

/** Temporary export resources. Never edits project data or the Studio's shared materials. */
export function preparePresentation(gl: WebGLRenderer, scene: Scene, camera: Camera) {
 const undo: (()=>void)[]=[];
 const materials=new Set<MeshStandardMaterial>();
 const glass:Mesh[]=[];
 const lights:{type:string;intensity:number}[]=[];
 let environment:ReturnType<PMREMGenerator['fromCubemap']>|undefined;
 const previousEnvironment=scene.environment;
 const previousEnvironmentIntensity=scene.environmentIntensity;
 let windowSamples=0;
 try {
  scene.traverseVisible(node=>{
   if(node instanceof AmbientLight || node instanceof HemisphereLight || node instanceof DirectionalLight) {
    lights.push({type:node.type,intensity:node.intensity});
    const intensity=node.intensity;undo.push(()=>{node.intensity=intensity;});
    // Leave the chosen temperature intact; AO supplies local occlusion, not global darkness.
    node.intensity*=node instanceof DirectionalLight?1.25:.32;
   }
   if(!(node instanceof Mesh))return;
   const list=Array.isArray(node.material)?node.material:[node.material];
   for(const material of list)if(material instanceof MeshStandardMaterial)materials.add(material);
   if(node.name==='joinery-panel' && list.some(m=>m.transparent && m.opacity<1))glass.push(node);
  });
  const skyColor=(scene.children.find(n=>n instanceof DirectionalLight) as DirectionalLight|undefined)?.color;
  const daylight=lights.filter(l=>l.type==='DirectionalLight').reduce((sum,l)=>sum+l.intensity,0);
  const windows=glass.filter(mesh=>mesh.getWorldPosition(new Vector3()).distanceTo(camera.position)<10).sort((a,b)=>a.getWorldPosition(new Vector3()).distanceTo(camera.position)-b.getWorldPosition(new Vector3()).distanceTo(camera.position)).slice(0,3);
  for(const mesh of windows) {
   mesh.geometry.computeBoundingBox();const bounds=mesh.geometry.boundingBox!;
   const size=bounds.getSize(new Vector3()).multiply(mesh.getWorldScale(new Vector3()));
   const centre=mesh.getWorldPosition(new Vector3());
   const normal=new Vector3(0,0,1).transformDirection(mesh.matrixWorld);
   if(normal.dot(camera.position.clone().sub(centre))<0)normal.negate();
   const horizontal=new Vector3(1,0,0).transformDirection(mesh.matrixWorld);
   for(const side of [-1,1]) {
    const light=new SpotLight(skyColor??0xffffff,12*daylight*Math.min(3,size.x*size.y),18,Math.PI*.43,1,2);
    light.position.copy(centre).addScaledVector(normal,.08).addScaledVector(horizontal,side*size.x*.25);
    light.target.position.copy(light.position).addScaledVector(normal,4);light.target.position.y-=1.2;
    light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.shadow.bias=-.00008;light.shadow.normalBias=.012;light.shadow.radius=4;light.shadow.camera.near=.1;
    scene.add(light,light.target);windowSamples++;
    undo.push(()=>{scene.remove(light,light.target);light.dispose();});
   }
  }
  scene.environmentIntensity=.3;undo.push(()=>{scene.environmentIntensity=previousEnvironmentIntensity;});
  // Capture this building, from this camera. No stock HDRI, replacement sky or external service.
  if(!scene.environment) {
   const cube=new WebGLCubeRenderTarget(128,{type:HalfFloatType});
   const probe=new CubeCamera(.05,100,cube);probe.position.copy(camera.position);
   const pmrem=new PMREMGenerator(gl);
   const shadowAutoUpdate=gl.shadowMap.autoUpdate;
   try {gl.shadowMap.autoUpdate=false;gl.shadowMap.needsUpdate=true;probe.update(gl,scene);environment=pmrem.fromCubemap(cube.texture);scene.environment=environment.texture;}
   finally {gl.shadowMap.autoUpdate=shadowAutoUpdate;gl.shadowMap.needsUpdate=true;cube.dispose();pmrem.dispose();}
   undo.push(()=>{scene.environment=previousEnvironment;environment?.dispose();});
  }
  for(const node of glass) {
   const original=node.material;
   const source=(Array.isArray(original)?original[0]:original) as MeshStandardMaterial;
   const material=new MeshPhysicalMaterial({color:source.color,roughness:source.roughness,transmission:.92,thickness:.008,ior:1.5,metalness:0,envMapIntensity:.65});
   node.material=material;undo.push(()=>{node.material=original;material.dispose();});
  }
  // Fit shadow texels to the building, not an arbitrary 80 m square or a backdrop.
  const focus=new Box3();
  scene.updateMatrixWorld(true);
  scene.traverseVisible(node=>{
   if (!(node instanceof Mesh) || node.userData.renderHelper) return;
   let architectural=false;
   for (let parent: typeof node.parent = node; parent; parent=parent.parent) {
    if (/wall|room|roof|door|window|stair/.test(String(parent.userData.entityType ?? '')) || parent.name==='cad-roofs') {architectural=true;break;}
   }
   if(architectural)focus.expandByObject(node);
  });
  scene.traverseVisible(node=>{
   if(!(node instanceof DirectionalLight) || !node.castShadow || focus.isEmpty())return;
   const shadow=node.shadow, cam=shadow.camera;
   const old={left:cam.left,right:cam.right,top:cam.top,bottom:cam.bottom,normalBias:shadow.normalBias,radius:shadow.radius};
   shadow.updateMatrices(node);const local=focus.clone().applyMatrix4(cam.matrixWorldInverse);
   cam.left=local.min.x-.5;cam.right=local.max.x+.5;cam.bottom=local.min.y-.5;cam.top=local.max.y+.5;cam.updateProjectionMatrix();shadow.normalBias=.015;shadow.radius=3;shadow.needsUpdate=true;
   undo.push(()=>{Object.assign(cam,{left:old.left,right:old.right,top:old.top,bottom:old.bottom});shadow.normalBias=old.normalBias;shadow.radius=old.radius;cam.updateProjectionMatrix();shadow.needsUpdate=true;});
  });
  return {glass,diagnostics:{lights,materials:materials.size,textured:[...materials].filter(m=>m.map).length,normalMapped:[...materials].filter(m=>m.normalMap).length,glass:glass.length,environmentBefore:!!previousEnvironment,reflectionProbeSize:previousEnvironment?0:128,windowSamples},restore:()=>{for(const f of undo.reverse())f();}};
 }catch(error){for(const f of undo.reverse())f();throw error;}
}
