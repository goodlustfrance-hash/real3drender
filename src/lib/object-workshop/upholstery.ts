import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ObjectPart } from './design.ts';

/** Real recessed diamond quilting on the front face. Geometry exports and path traces normally. */
export function quiltedBox(part:ObjectPart):BufferGeometry {
  const geometry=new BoxGeometry(1,1,1,120,64,6), position=geometry.getAttribute('position');
  const point=new Vector3(),inner=new Vector3();
  if(part.shape==='rounded')for(let i=0;i<position.count;i++) {point.fromBufferAttribute(position,i);inner.copy(point).clampScalar(-.4,.4);point.sub(inner).normalize().multiplyScalar(.1).add(inner);position.setXYZ(i,point.x,point.y,point.z);}
  geometry.computeVertexNormals();quiltGeometry(geometry,part);return geometry;
}
/** Recess along the original surface normal: rolled arms retain their rounded silhouette. */
export function quiltGeometry(geometry: BufferGeometry, part: ObjectPart) {
  const position=geometry.getAttribute('position'), normal=geometry.getAttribute('normal');
  const surface=part.upholsterySurface??'front',cell=part.upholsterySize??18;
  const seam=(n:number)=>Math.exp(-Math.pow((n-Math.round(n))/.12,2));
  const pattern=(a:number,b:number)=>{const s=seam(a+b),t=seam(a-b);return .22*(s+t)+.65*s*t;};
  for(let i=0;i<position.count;i++) {
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    const nx=normal.getX(i),ny=normal.getY(i),nz=normal.getZ(i);
    const front=pattern((x+.5)*part.width/cell,(y+.5)*part.height/cell);
    const top=pattern((x+.5)*part.width/cell,(z+.5)*part.depth/cell);
    const side=pattern((z+.5)*part.depth/cell,(y+.5)*part.height/cell);
    let depth:number;
    if(surface==='front')depth=front*Math.max(0,nz);
    else if(surface==='top')depth=top*Math.max(0,ny);
    else {const ax=Math.pow(Math.abs(nx),4),ay=Math.pow(Math.abs(ny),4),az=Math.pow(Math.abs(nz),4);depth=(side*ax+top*ay+front*az)/Math.max(.001,ax+ay+az);}
    // At most 1.09 cm, and never more than 12% of the narrowest dimension.
    depth*=Math.min(1,Math.min(part.width,part.height,part.depth)*.12/1.09);
    position.setXYZ(i,x-nx*depth/part.width,y-ny*depth/part.height,z-nz*depth/part.depth);
  }
  position.needsUpdate=true;geometry.computeVertexNormals();
}

/** Dashed thread as merged mesh geometry, rather than screen-only lines or decals. */
export function stitchMesh(part:ObjectPart) {
  const w=part.width/100,h=part.height/100,d=part.depth/100;
  const pieces:BufferGeometry[]=[],insetX=w*.085,insetZ=d*.085;
  for(const offset of [0,.004]) {
    const x=w/2-insetX-offset,z=d/2-insetZ-offset,y=h/2-.000325;
    if(x<=0||z<=0)continue;
    const corners=[new Vector3(-x,y,-z),new Vector3(x,y,-z),new Vector3(x,y,z),new Vector3(-x,y,z)];
    for(let side=0;side<4;side++) {
      const a=corners[side],b=corners[(side+1)%4],length=a.distanceTo(b),direction=b.clone().sub(a).normalize();
      const count=Math.min(250,Math.max(2,Math.floor(length/.009)));
      for(let i=0;i<count;i++) {
        const midpoint=a.clone().lerp(b,(i+.5)/count);
        const g=new BoxGeometry(Math.min(.0045,length/count*.55),.00065,.0011);
        // Local X follows the edge; all stitching lies on the top plane.
        g.rotateY(-Math.atan2(direction.z,direction.x));g.translate(midpoint.x,midpoint.y,midpoint.z);pieces.push(g);
      }
    }
  }
  if(!pieces.length)return null;
  const geometry=mergeGeometries(pieces);pieces.forEach(g=>g.dispose());
  if(!geometry)return null;
  const mesh=new Mesh(geometry,new MeshStandardMaterial({color:'#ecd9b5',roughness:.85}));
  mesh.name='Double surpiqûre';mesh.userData.upholsteryDetail=true;mesh.castShadow=true;return mesh;
}
