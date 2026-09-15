import type { Coordinate } from '../../types/index.ts';
import { insideRoom } from './furnishing-zones.ts';

/** Geometry is in metres. The viewport is the canvas, after the inspector takes its space. */
export function roomCamera(polygon: Coordinate[], base: number, height: number, aspect: number, interior: boolean, top = false) {
  const minX=Math.min(...polygon.map(p=>p.x)), maxX=Math.max(...polygon.map(p=>p.x));
  const minY=Math.min(...polygon.map(p=>p.y)), maxY=Math.max(...polygon.map(p=>p.y));
  const center={x:(minX+maxX)/2,y:(minY+maxY)/2};
  const safeAspect=Math.max(.15,aspect);
  if (!interior) {
    // Project every vertex of the room prism onto the camera basis. Fit both screen axes.
    const fov=45, tangent=Math.tan(fov*Math.PI/360);
    const norm=top?1:Math.hypot(.45,.8,.4), dx=top?0:.45/norm, dy=top?Math.sqrt(1-.001**2):.8/norm, dz=top?.001:.4/norm, horizontalLength=Math.hypot(dx,dz);
    const target={x:center.x,y:base+height*.25,z:center.y};
    let distance=1;
    for(const p of polygon) for(const y of [base,base+height]) {
      const x=p.x-target.x,z=p.y-target.z,v=y-target.y;
      const depth=x*dx+v*dy+z*dz, vertical=-x*dy*dx/horizontalLength+v*horizontalLength-z*dy*dz/horizontalLength;
      const horizontal=x*dz/horizontalLength-z*dx/horizontalLength;
      distance=Math.max(distance,depth+Math.abs(horizontal)/(tangent*safeAspect)*1.18,depth+Math.abs(vertical)/tangent*1.18);
    }
    return {fov,position:{x:center.x+dx*distance,y:target.y+dy*distance,z:center.y+dz*distance},target};
  }
  // Sample the actual interior, not the room label or its bounding-box centre (which may be outside).
  const points:Coordinate[]=[];
  const clearance=(p:Coordinate)=>Math.min(...polygon.map((a,i)=>{
    const b=polygon[(i+1)%polygon.length],dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
  }));
  for(let i=0;i<22;i++)for(let j=0;j<22;j++) {
    const p={x:minX+(maxX-minX)*(i+.5)/22,y:minY+(maxY-minY)*(j+.5)/22};
    if(insideRoom(p,polygon))points.push(p);
  }
  const cross=(a:Coordinate,b:Coordinate,c:Coordinate)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const visible=(a:Coordinate,b:Coordinate)=>!polygon.some((c,i)=>{
    const d=polygon[(i+1)%polygon.length];
    return cross(a,b,c)*cross(a,b,d)<-1e-10 && cross(c,d,a)*cross(c,d,b)<-1e-10;
  });
  const fov=70, halfAngle=Math.atan(Math.tan(fov*Math.PI/360)*safeAspect)*.92;
  let best=-Infinity, eye=points[0]??center, aim=points[Math.floor(points.length/2)]??center;
  for(const p of points) {
    if(clearance(p)<Math.min(.3,(maxX-minX)/8,(maxY-minY)/8))continue;
    const seen=points.filter(q=>visible(p,q));
    for(let angle=0;angle<Math.PI*2;angle+=Math.PI/18) {
      const ux=Math.cos(angle),uy=Math.sin(angle);
      const inView=seen.filter(q=>{const dx=q.x-p.x,dy=q.y-p.y;return (dx*ux+dy*uy)/Math.max(.001,Math.hypot(dx,dy))>Math.cos(halfAngle);});
      // Maximise visible floor area, prefer depth over a close wall. No furniture is moved.
      const score=inView.reduce((s,q)=>s+Math.min(1,Math.hypot(q.x-p.x,q.y-p.y)/2),0)+(p.y-minY)*1e-6+(p.x-minX)*1e-7;
      if(score>best && inView.length) {
        best=score;eye=p;
        const distance=inView.reduce((s,q)=>s+Math.hypot(q.x-p.x,q.y-p.y),0)/inView.length;
        let reach=distance;
        aim={x:p.x+ux*reach,y:p.y+uy*reach};
        while(reach>.01 && (!insideRoom(aim,polygon) || !visible(p,aim))) { reach*=.8; aim={x:p.x+ux*reach,y:p.y+uy*reach}; }
      }
    }
  }
  return {fov,position:{x:eye.x,y:base+Math.min(1.6,height*.65),z:eye.y},target:{x:aim.x,y:base+Math.min(1,height*.4),z:aim.y}};
}
