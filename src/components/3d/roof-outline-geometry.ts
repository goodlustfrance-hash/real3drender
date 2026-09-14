import * as THREE from 'three';
import type { Coordinate, PlanUnit } from '../../types/index.ts';
import type { RoofDefinition } from '../../lib/3d/types.ts';
import { toMeters } from '../../lib/3d/coordinates.ts';
import { outlineProblem } from '../../lib/3d/roof-outline.ts';
/** Same explicit outline for flat and pitched surfaces, including patios. Never add gables. */
export function roofOutlineGeometries(roof:RoofDefinition,unit:PlanUnit):THREE.BufferGeometry[] {
  if(!roof.outline || outlineProblem(roof))return [];
  const points=(r:Coordinate[])=>r.map(p=>new THREE.Vector2(toMeters(p.x,unit),toMeters(p.y,unit)));
  const shape=new THREE.Shape(points(roof.outline));shape.holes=(roof.holes??[]).map(r=>new THREE.Path(points(r)));
  const source=new THREE.ExtrudeGeometry(shape,{depth:roof.thickness,bevelEnabled:false});
  const pos=source.getAttribute('position'),uv=source.getAttribute('uv');
  const f=roof.footprint,axis=roof.ridgeAxis==='x'?1:0;
  const middle=toMeters(roof.ridgeAxis==='x'?(f.minY+f.maxY)/2:(f.minX+f.maxX)/2,unit);
  const run=toMeters(roof.ridgeAxis==='x'?(f.maxY-f.minY)/2:(f.maxX-f.minX)/2,unit);
  const vertices:number[]=[],texcoords:number[]=[];
  // Clip each already triangulated face at the ridge. This keeps the exact holes from Shape
  // and avoids stretching one flat triangle across both slopes or adding internal partitions.
  const clip=(poly:number[][],sign:number)=>{
    const out:number[][]=[];
    for(let i=0;i<poly.length;i++){
      const a=poly[i],b=poly[(i+1)%poly.length],da=(a[axis]-middle)*sign,db=(b[axis]-middle)*sign;
      if(da>=0)out.push(a);
      if((da>=0)!==(db>=0)){const t=da/(da-db);out.push(a.map((v,k)=>v+t*(b[k]-v)));}
    }
    return out;
  };
  for(let i=0;i<pos.count;i+=3){
    const triangle=Array.from({length:3},(_,j)=>[pos.getX(i+j),pos.getY(i+j),pos.getZ(i+j),uv.getX(i+j),uv.getY(i+j)]);
    const pieces=roof.kind==='gable'?[clip(triangle,-1),clip(triangle,1)]:[triangle];
    for(const poly of pieces)for(let j=1;j<poly.length-1;j++)for(const p of [poly[0],poly[j],poly[j+1]]){
      const slopeAxis=roof.slopeAxis==='y'?1:0;
      const origin=toMeters(slopeAxis===0?f.minX:f.minY,unit);
      const rise=roof.kind==='gable'?roof.ridgeHeight*Math.max(0,1-Math.abs(p[axis]-middle)/run):(p[slopeAxis]-origin)*(roof.slopePercent??0)/100;
      vertices.push(p[0],roof.baseElevationZ+rise+roof.thickness-p[2],p[1]);texcoords.push(p[3],p[4]);
    }
  }
  source.dispose();const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(texcoords,2));geometry.computeVertexNormals();return [geometry];
}
