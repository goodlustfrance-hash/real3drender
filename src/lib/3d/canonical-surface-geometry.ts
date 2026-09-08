import { Shape, ShapeGeometry, ExtrudeGeometry } from 'three';
import { canonicalSurfaceEligibility, type CanonicalElement } from '../architecture/canonical-elements.ts';

/** Returns real scene geometry and a deterministic top projection from the same footprint. */
export function canonicalSurfaceGeometry(element:CanonicalElement) {
 if(!canonicalSurfaceEligibility(element).eligible) return null;
 const shape=new Shape();element.geometry!.footprint.forEach((p,i)=>i?shape.lineTo(p.x,p.y):shape.moveTo(p.x,p.y));shape.closePath();
 const water=element.type==='WaterFeature'||element.type==='SwimmingPool';
 const thickness=water?undefined:element.dimensions.thickness;
 if(thickness!==undefined&&(!Number.isFinite(thickness)||thickness<=0))return null;
 // A water footprint is a surface, never an invented pool shell or depth.
 const geometry=thickness?new ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:false}):new ShapeGeometry(shape);
 geometry.rotateX(Math.PI/2);geometry.translate(0,element.dimensions.elevation,0);
 return {geometry,water,partial:water||!thickness,projection:element.geometry!.footprint.map(p=>({...p}))};
}
