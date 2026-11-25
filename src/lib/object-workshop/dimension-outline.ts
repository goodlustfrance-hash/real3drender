import { CatmullRomCurve3, SplineCurve, Vector2, Vector3 } from 'three';
import type { ObjectPart, Point2 } from './design.ts';

/** Same curve samples as organicGeometry, normalized into the part's front rectangle. */
export function frontContour(part:ObjectPart):Point2[] | null {
  let points:Point2[];
  if(part.shape==='gem')return [{x:.5,y:0},{x:1,y:.5},{x:.5,y:1},{x:0,y:.5}];
  if(part.shape==='contour') points=part.points!;
  else if(part.shape==='spline') points=new CatmullRomCurve3(part.points!.map(p=>new Vector3(p.x,p.y,0)),true,'centripetal').getPoints(96);
  else if(part.shape==='lathe') {
    const profile=new SplineCurve(part.points!.map(p=>new Vector2(p.x,p.y))).getPoints(64);
    points=[...profile.map(p=>({x:-p.x,y:p.y})),...profile.toReversed().map(p=>({x:p.x,y:p.y}))];
  } else return null;
  const minX=Math.min(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y));
  const width=Math.max(...points.map(p=>p.x))-minX,height=Math.max(...points.map(p=>p.y))-minY;
  return points.map(p=>({x:(p.x-minX)/width,y:(p.y-minY)/height}));
}
