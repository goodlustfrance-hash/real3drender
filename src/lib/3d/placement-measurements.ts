import type { Coordinate, PlanUnit, Wall } from "../../types";
import type { ExteriorObject } from "./types";
import { toMeters } from "./coordinates.ts";

export interface PlacementFootprint { id: string; label: string; polygon: Coordinate[]; center: Coordinate; elevation: number; ground?: boolean; }
export function rectangleFootprint(center: Coordinate, width: number, depth: number, rotation = 0): Coordinate[] {
  const c = Math.cos(rotation), s = Math.sin(rotation);
  return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([dx,dy]) => {
    const x = dx * width / 2, y = dy * depth / 2;
    // Three.js rotation about Y: the second plan coordinate is world Z.
    return { x: center.x + c * x + s * y, y: center.y - s * x + c * y };
  });
}
export function exteriorFootprint(object: ExteriorObject, unit: PlanUnit): PlacementFootprint {
  const center = { x: toMeters(object.position.x, unit), y: toMeters(object.position.y, unit) };
  return { id: object.entityId, label: object.name, center, polygon: rectangleFootprint(center, object.dimensions.width, object.dimensions.depth, object.rotationZ), elevation: object.elevationZ, ground: object.kind === "ground" };
}
export function wallFootprint(wall: Wall, unit: PlanUnit, levelElevation = 0): PlacementFootprint | null {
  if (!wall.thickness || wall.thickness <= 0) return null; // Never invent a wall face.
  const start = { x: toMeters(wall.start.x, unit), y: toMeters(wall.start.y, unit) };
  const end = { x: toMeters(wall.end.x, unit), y: toMeters(wall.end.y, unit) };
  const center = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
  return { id: wall.id, label: `Mur ${wall.id}`, center, elevation: levelElevation + toMeters(wall.baseElevationZ ?? 0, unit), polygon: rectangleFootprint(center, Math.hypot(end.x-start.x,end.y-start.y), toMeters(wall.thickness,unit), -Math.atan2(end.y-start.y,end.x-start.x)) };
}
const distance = (a: Coordinate, b: Coordinate) => Math.hypot(a.x-b.x,a.y-b.y);
function closest(point: Coordinate, a: Coordinate, b: Coordinate): Coordinate {
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  const t=length ? Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/length)) : 0;
  return { x:a.x+t*dx,y:a.y+t*dy };
}
function inside(point: Coordinate, polygon: Coordinate[]) {
  let result=false;
  for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[i],b=polygon[j];
    if((a.y>point.y)!==(b.y>point.y)&&point.x<(b.x-a.x)*(point.y-a.y)/(b.y-a.y)+a.x)result=!result;
  }
  return result;
}
export function measureFootprints(a: PlacementFootprint, b: PlacementFootprint) {
  let start=a.polygon[0],end=b.polygon[0],gap=Infinity;
  const update=(p:Coordinate,q:Coordinate)=>{const value=distance(p,q);if(value<gap){gap=value;start=p;end=q;}};
  for(let i=0;i<a.polygon.length;i++)for(let j=0;j<b.polygon.length;j++) {
    const p=a.polygon[i],q=a.polygon[(i+1)%a.polygon.length],r=b.polygon[j],s=b.polygon[(j+1)%b.polygon.length];
    update(p,closest(p,r,s));update(q,closest(q,r,s));update(closest(r,p,q),r);update(closest(s,p,q),s);
    const dx=q.x-p.x,dy=q.y-p.y,ex=s.x-r.x,ey=s.y-r.y,det=dx*ey-dy*ex;
    if(Math.abs(det)>1e-12) {
      const t=((r.x-p.x)*ey-(r.y-p.y)*ex)/det,u=((r.x-p.x)*dy-(r.y-p.y)*dx)/det;
      if(t>=0&&t<=1&&u>=0&&u<=1){const hit={x:p.x+t*dx,y:p.y+t*dy};update(hit,hit);}
    }
  }
  if(inside(a.polygon[0],b.polygon))update(a.polygon[0],a.polygon[0]);
  if(inside(b.polygon[0],a.polygon))update(b.polygon[0],b.polygon[0]);
  return { start,end,gap,centerDistance:distance(a.center,b.center),elevationDifference:b.elevation-a.elevation,overlapping:gap<1e-8 };
}
export type PlacementMeasurement = ReturnType<typeof measureFootprints>;
export const centimeters = (meters: number) => Number((meters * 100).toFixed(1));
