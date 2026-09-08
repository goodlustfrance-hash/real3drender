import { Shape, Path, ShapeGeometry, ExtrudeGeometry, BufferGeometry, Float32BufferAttribute } from 'three';
import type { Coordinate } from '../../types/index.ts';
import type { CanonicalElement } from '../architecture/canonical-elements.ts';
import { waterFeatureEligibility } from '../architecture/water-feature.ts';
const path=(points:Coordinate[])=>{const shape=new Shape();points.forEach((p,i)=>i?shape.lineTo(p.x,p.y):shape.moveTo(p.x,p.y));shape.closePath();return shape;};
const place=(geometry:BufferGeometry,z:number)=>{geometry.rotateX(Math.PI/2);geometry.translate(0,z,0);return geometry;};
export function waterFeatureGeometry(element:CanonicalElement) {
 if(!waterFeatureEligibility(element))return null;
 const detail=element.waterFeature!,z=element.dimensions.elevation;
 const parts:Array<{kind:'water'|'rim'|'basin'|'support';geometry:BufferGeometry;presentationProfile?:boolean}>=[];
 parts.push({kind:'water',geometry:place(new ShapeGeometry(path(detail.waterContour)),z+.001)});
 if(detail.rim){
  const shape=path(detail.rim.outer),hole=new Path(path(detail.waterContour).getPoints());shape.holes.push(hole);
  // Vertical rim thickness is a display convention unless explicitly measured. It is NOT depth.
  const thickness=element.dimensions.rimThickness>0?element.dimensions.rimThickness:.025;
  parts.push({kind:'rim',geometry:place(new ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false}),z+thickness),presentationProfile:!element.dimensions.rimThickness});
 }
 if(detail.depthStatus==='documented'){
  const depth=element.dimensions.depth,vertices:number[]=[];
  detail.waterContour.forEach((a,i)=>{const b=detail.waterContour[(i+1)%detail.waterContour.length];vertices.push(a.x,z,a.y,b.x,z,b.y,b.x,z-depth,b.y,a.x,z,a.y,b.x,z-depth,b.y,a.x,z-depth,a.y);});
  const sides=new BufferGeometry();sides.setAttribute('position',new Float32BufferAttribute(vertices,3));sides.computeVertexNormals();parts.push({kind:'basin',geometry:sides},{kind:'basin',geometry:place(new ShapeGeometry(path(detail.waterContour)),z-depth)});
 }
 if(detail.support){const support=detail.support,shape=path(support.footprint);if(detail.depthStatus==='documented')shape.holes.push(new Path(path(detail.waterContour).getPoints()));parts.push({kind:'support',geometry:place(new ExtrudeGeometry(shape,{depth:support.thickness,bevelEnabled:false}),support.elevation)});}
 return {parts,depthStatus:detail.depthStatus,footprint:element.geometry!.footprint,elevation:z};
}
