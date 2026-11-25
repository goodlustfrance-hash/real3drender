import { Box3, Camera, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three';

/** Fit all eight product corners, including depth, to an export camera without moving the editor. */
export function productCamera(source:Camera,box:Box3,aspect:number,whole=true,supportPoints?:readonly Vector3[]):Camera {
  source.updateMatrixWorld(true);
  const camera=source.clone();source.matrixWorld.decompose(camera.position,camera.quaternion,camera.scale);camera.scale.set(1,1,1);
  if(!whole){camera.updateMatrixWorld(true);return camera;}
  if(box.isEmpty()||!Number.isFinite(aspect)||aspect<=0)throw Error('Le cadrage de cet objet est indisponible.');
  const center=box.getCenter(new Vector3()),inverse=camera.quaternion.clone().invert(),corners:Vector3[]=[];
  if(supportPoints?.length)for(const point of supportPoints)corners.push(point.clone().sub(center).applyQuaternion(inverse));
  else for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])corners.push(new Vector3(x,y,z).sub(center).applyQuaternion(inverse));
  const radius=Math.max(.01,box.getSize(new Vector3()).length()/2),margin=1.14;
  let distance=radius*3;
  if(camera instanceof PerspectiveCamera){
    camera.aspect=aspect;
    const vertical=Math.tan(camera.getEffectiveFOV()*Math.PI/360),horizontal=vertical*aspect;
    distance=corners.reduce((maximum,p)=>Math.max(maximum,p.z+Math.max(Math.abs(p.x)*margin/horizontal,Math.abs(p.y)*margin/vertical)),-Infinity)+radius*.02;
    camera.near=Math.max(.0001,radius/1000);camera.far=distance+radius*6;camera.clearViewOffset();camera.updateProjectionMatrix();
  }else if(camera instanceof OrthographicCamera){
    const halfHeight=corners.reduce((maximum,p)=>Math.max(maximum,Math.abs(p.y),Math.abs(p.x)/aspect),0)*margin;
    camera.zoom=1;camera.left=-halfHeight*aspect;camera.right=halfHeight*aspect;camera.top=halfHeight;camera.bottom=-halfHeight;
    camera.near=Math.max(.0001,radius/1000);camera.far=distance+radius*6;camera.clearViewOffset();camera.updateProjectionMatrix();
  }else throw Error('Ce type de caméra ne permet pas de cadrer le produit.');
  camera.position.copy(center).add(new Vector3(0,0,distance).applyQuaternion(camera.quaternion));camera.updateMatrixWorld(true);return camera;
}
