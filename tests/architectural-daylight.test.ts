import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Texture, Mesh, BoxGeometry, MeshStandardMaterial, DirectionalLight, PerspectiveCamera, type WebGLRenderer } from 'three';
import { daylightDirection, daylightTexture } from '../src/lib/3d/daylight.ts';
import { roofPaneUVs } from '../src/lib/3d/cad-roof-geometry.ts';
import { preparePresentation } from '../src/lib/3d/presentation-quality.ts';

test('day and golden hour have different sun elevation and finite local HDR radiance',()=>{
 const day=daylightDirection('light-clear-day'),golden=daylightDirection('light-golden-hour');
 assert(Math.abs(day.length()-1)<1e-10);assert(day.y>golden.y);assert(golden.y>0);
 const texture=daylightTexture('light-golden-hour',64);const data=texture.image.data as Float32Array;
 assert.equal(texture.image.width,64);assert.equal(data.length,64*32*4);assert(data.every(Number.isFinite));assert(Math.max(...data)>1);texture.dispose();
});
test('roof UVs preserve real distances along an inclined pane, without changing geometry',()=>{
 const points=[0,2,0, 6,2,0, 6,5,4, 0,5,4];const before=[...points];const uv=roofPaneUVs(points);
 assert.equal(uv.length,8);assert.deepEqual(points,before);
 for(let i=0;i<4;i++){const j=(i+1)%4;const world=Math.hypot(points[i*3]-points[j*3],points[i*3+1]-points[j*3+1],points[i*3+2]-points[j*3+2]);assert(Math.abs(world-Math.hypot(uv[i*2]-uv[j*2],uv[i*2+1]-uv[j*2+1]))<1e-8);}
});
test('export shadows fit a distant building, exclude the presentation floor and restore the original light',()=>{
 const scene=new Scene();scene.environment=new Texture();
 const building=new Mesh(new BoxGeometry(12,4,8),new MeshStandardMaterial());building.position.set(100,2,100);building.userData.entityType='wall';scene.add(building);
 const stage=new Mesh(new BoxGeometry(1000,.01,1000),new MeshStandardMaterial());stage.userData.renderHelper=true;scene.add(stage);
 const light=new DirectionalLight();light.position.set(130,50,130);light.target.position.copy(building.position);scene.add(light,light.target);light.castShadow=true;
 Object.assign(light.shadow.camera,{left:-40,right:40,top:40,bottom:-40});light.shadow.camera.updateProjectionMatrix();
 const camera=new PerspectiveCamera();camera.position.set(125,15,125);scene.updateMatrixWorld(true);
 const before=building.matrixWorld.clone();const prepared=preparePresentation({} as WebGLRenderer,scene,camera);
 assert(light.shadow.camera.right-light.shadow.camera.left<25);assert.deepEqual(building.matrixWorld,before);
 prepared.restore();assert.equal(light.shadow.camera.left,-40);assert.equal(light.shadow.camera.right,40);assert.equal(light.intensity,1);
});
