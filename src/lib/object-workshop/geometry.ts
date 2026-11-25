import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { quiltGeometry, quiltedBox, stitchMesh } from './upholstery.ts';
import { organicGeometry } from "./organic.ts";
import { Box3, BoxGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, OctahedronGeometry, Shape, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { designBounds, validateObjectDesign, type ObjectDesign, type ObjectPart } from './design.ts';
import { createObjectMaterial } from './material-finish.ts';

export function objectPartMaterial(part: ObjectPart): MeshStandardMaterial {
  return createObjectMaterial(part);
}
export function buildObjectDesign(design: ObjectDesign, materialFactory: (part:ObjectPart)=>MeshStandardMaterial=objectPartMaterial): Group {
  const clean=validateObjectDesign(design), bounds=designBounds(clean), group=new Group();
  group.name=clean.name;group.userData.real3dObjectDesign=clean;
  for(const p of clean.parts) {
    let geometry:BufferGeometry;
    if(p.upholstery==='tufted'&&['box','rounded'].includes(p.shape))geometry=quiltedBox(p);
    else if(p.shape==='spline'||p.shape==='lathe') geometry=organicGeometry(p.points!,p.shape==='lathe');
    else if(p.shape==='contour') {
      const shape=new Shape();p.points!.forEach((point,i)=>i?shape.lineTo(point.x,1-point.y):shape.moveTo(point.x,1-point.y));shape.closePath();
      geometry=new ExtrudeGeometry(shape,{depth:1,bevelEnabled:false,steps:1,curveSegments:1});
    } else if(p.shape==='rounded')geometry=new RoundedBoxGeometry(1,1,1,5,.08);
    else if(p.shape==='cylinder')geometry=new CylinderGeometry(.5,.5,1,p.upholstery==='tufted'?128:32,p.upholstery==='tufted'?80:1);
    else if(p.shape==='sphere')geometry=new SphereGeometry(.5,p.upholstery==='tufted'?160:48,p.upholstery==='tufted'?96:32);
    else if(p.shape==='gem')geometry=new OctahedronGeometry(.5,0);
    else geometry=new BoxGeometry(1,1,1);
    if(p.shape==='contour'||p.shape==='spline'){if(p.profileView==='top')geometry.rotateX(-Math.PI/2);else if(p.profileView==='side')geometry.rotateY(Math.PI/2);}
    geometry.computeBoundingBox();const box=geometry.boundingBox!, size=box.getSize(new Vector3()),center=box.getCenter(new Vector3());
    geometry.translate(-center.x,-center.y,-center.z);geometry.scale(1/size.x,1/size.y,1/size.z);
    if(p.upholstery==='tufted'&&!['box','rounded'].includes(p.shape)){
      if(['contour','spline','lathe','gem'].includes(p.shape)){
        const tessellated=new TessellateModifier(.065,7).modify(geometry);geometry.dispose();geometry=mergeVertices(tessellated);tessellated.dispose();
      }
      quiltGeometry(geometry,p);
    }
    geometry.computeBoundingBox();const detailed=geometry.boundingBox!,detailSize=detailed.getSize(new Vector3()),detailCenter=detailed.getCenter(new Vector3());
    geometry.translate(-detailCenter.x,-detailCenter.y,-detailCenter.z);
    geometry.scale(p.width/100/detailSize.x,p.height/100/detailSize.y,p.depth/100/detailSize.z);
    const mesh=new Mesh(geometry,materialFactory(p));mesh.name=p.name;mesh.userData.partId=p.id;
    mesh.position.set((p.x-bounds.min.x+p.width/2-bounds.width/2)/100,(p.y-bounds.min.y+p.height/2)/100,(p.z-bounds.min.z+p.depth/2-bounds.depth/2)/100);
    mesh.castShadow=true;mesh.receiveShadow=true;if(p.upholstery==='stitched'){const stitching=stitchMesh(p);if(stitching){geometry.scale(1,(p.height/100-.0008)/(p.height/100),1);geometry.translate(0,-.0004,0);mesh.add(stitching);}}group.add(mesh);
  }
  group.updateMatrixWorld(true);return group;
}
export function measureObjectDesign(group: Group) { const size=new Box3().setFromObject(group).getSize(new Vector3());return {width:size.x,height:size.y,depth:size.z}; }
export function disposeObjectDesign(group: Group) { group.traverse(node=>{if(node instanceof Mesh){node.geometry.dispose();for(const m of Array.isArray(node.material)?node.material:[node.material]){if(m instanceof MeshStandardMaterial){m.map?.dispose();m.normalMap?.dispose();}m.dispose();}}}); }
