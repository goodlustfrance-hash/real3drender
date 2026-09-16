import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,Texture,PerspectiveCamera,AmbientLight,Mesh,BoxGeometry,MeshStandardMaterial,type WebGLRenderer} from 'three';
import {preparePresentation} from '../src/lib/3d/presentation-quality.ts';
test('export restores original material references, light, environment and geometry without changing transforms',()=>{
 const scene=new Scene();scene.environment=new Texture();
 const light=new AmbientLight(0xffddbb,1.7);scene.add(light);
 const original=new MeshStandardMaterial({color:0xabcdef,transparent:true,opacity:.5});
 const mesh=new Mesh(new BoxGeometry(1,1,.01),original);mesh.name='joinery-panel';mesh.position.set(2,1,3);scene.add(mesh);
 scene.updateMatrixWorld(true);
 const geometry=mesh.geometry,environment=scene.environment,matrix=mesh.matrix.clone(),color=original.color.clone();
 const camera=new PerspectiveCamera();camera.position.set(0,0,100);
 const result=preparePresentation({} as WebGLRenderer,scene,camera);
 assert.notEqual(mesh.material,original);assert.equal(result.glass.length,1);assert.equal(scene.children.length,2);
 result.restore();assert.equal(mesh.material,original);assert.equal(mesh.geometry,geometry);assert.equal(scene.environment,environment);assert.equal(light.intensity,1.7);assert.deepEqual(mesh.matrix,matrix);assert.deepEqual(original.color,color);assert.equal(original.opacity,.5);
});
test('window lighting is bounded to six samples and is removed after capture',()=>{
 const scene=new Scene();scene.environment=new Texture();const camera=new PerspectiveCamera();
 for(let i=0;i<5;i++){const mesh=new Mesh(new BoxGeometry(1,1,.01),new MeshStandardMaterial({transparent:true,opacity:.5}));mesh.name='joinery-panel';mesh.position.set(i,1,2);scene.add(mesh);}
 scene.updateMatrixWorld(true);const originals=[...scene.children];const result=preparePresentation({} as WebGLRenderer,scene,camera);assert.equal(result.diagnostics.windowSamples,6);result.restore();assert.deepEqual(scene.children,originals);assert.equal(scene.environmentIntensity,1);
});
