import type { Coordinate } from '../../types/index.ts';
import { insideRoom } from './furnishing-zones.ts';

/** Geometry is in metres. The viewport is the canvas, after the inspector takes its space. */
export function roomCamera(polygon: Coordinate[], base: number, height: number, aspect: number, interior: boolean, top = false, obstacles: Coordinate[][] = []) {
  const minX=Math.min(...polygon.map(p=>p.x)), maxX=Math.max(...polygon.map(p=>p.x));
  const minY=Math.min(...polygon.map(p=>p.y)), maxY=Math.max(...polygon.map(p=>p.y));
  const center={x:(minX+maxX)/2,y:(minY+maxY)/2};
  const safeAspect=Math.max(.15,aspect);
  if (!interior) {
    // Project every vertex of the room prism onto the camera basis. Fit both screen axes.
    // DESSUS : un angle ÉTROIT vu de loin, presque une vue de plan. À 45°, les murs de 3 m se
    // couchaient vers le centre de l'image comme de grands pans inclinés.
    const fov=top?24:45, tangent=Math.tan(fov*Math.PI/360);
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
  // LA VUE INTÉRIEURE D'UNE PIÈCE — celle d'une photo d'agence : debout, dos à une paroi, on embrasse
  // la pièce du regard.
  //
  // La version précédente plaçait l'œil au point le PLUS DÉGAGÉ, c'est-à-dire au centre, puis visait
  // dans la direction la plus profonde — donc un angle : deux pans de mur nus, et la moitié de la pièce
  // dans le dos. L'œil est maintenant choisi pour ce qu'il VOIT : la part de la pièce qui tient dans
  // le champ, sans jamais avoir un mur sous le nez, à plus de 70 cm des murs et hors des meubles.
  //
  // Coût borné : les points de visée et les candidats d'œil sont deux grilles de taille fixe, la
  // visibilité est calculée une fois par œil et le balayage des directions compte des angles.
  const edgeDistance=(p:Coordinate,poly:Coordinate[])=>Math.min(...poly.map((a,i)=>{
    const b=poly[(i+1)%poly.length],dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
  }));
  /** Grille régulière des points intérieurs, au plus `budget` points quelle que soit la pièce. */
  const sample=(budget:number):Coordinate[]=>{
    const span=Math.max(maxX-minX,1e-3)*Math.max(maxY-minY,1e-3);
    const step=Math.max(.2,Math.sqrt(span/Math.max(1,budget)));
    const points:Coordinate[]=[];
    for(let x=minX+step/2;x<maxX;x+=step)for(let y=minY+step/2;y<maxY;y+=step){
      const p={x,y};
      if(insideRoom(p,polygon))points.push(p);
    }
    return points.length?points:[center];
  };
  const targets=sample(240);
  const cross=(a:Coordinate,b:Coordinate,c:Coordinate)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const visible=(a:Coordinate,b:Coordinate)=>!polygon.some((c,i)=>{
    const d=polygon[(i+1)%polygon.length];
    return cross(a,b,c)*cross(a,b,d)<-1e-10 && cross(c,d,a)*cross(c,d,b)<-1e-10;
  });
  /** Distance libre devant l'œil, dans une direction, jusqu'au contour. */
  const reach=(p:Coordinate,ux:number,uy:number)=>{
    let best=Infinity;
    for(let i=0;i<polygon.length;i++){
      const a=polygon[i],b=polygon[(i+1)%polygon.length],ex=b.x-a.x,ey=b.y-a.y,den=ux*ey-uy*ex;
      if(Math.abs(den)<1e-12)continue;
      const t=((a.x-p.x)*ey-(a.y-p.y)*ex)/den,u=((a.x-p.x)*uy-(a.y-p.y)*ux)/den;
      if(t>1e-6&&u>=0&&u<=1)best=Math.min(best,t);
    }
    return Number.isFinite(best)?best:0;
  };
  const clearest=Math.max(0,...sample(160).map(p=>edgeDistance(p,polygon)));
  const wanted=Math.min(.7,clearest*.8);
  const blocked=(p:Coordinate)=>obstacles.some(o=>o.length>=3&&(insideRoom(p,o)||edgeDistance(p,o)<.35));
  let eyes=sample(90).filter(p=>edgeDistance(p,polygon)>=wanted&&!blocked(p));
  if(!eyes.length)eyes=sample(90).filter(p=>edgeDistance(p,polygon)>=wanted);
  if(!eyes.length)eyes=[center];
  const fov=70, halfAngle=Math.atan(Math.tan(fov*Math.PI/360)*safeAspect)*.92;
  const diagonal=Math.hypot(maxX-minX,maxY-minY);
  const minDepth=Math.min(2.5,diagonal*.5);
  let best=-Infinity, eye=eyes[0], aim=targets[Math.floor(targets.length/2)]??center;
  for(const p of eyes) {
    const angles=targets.filter(q=>Math.hypot(q.x-p.x,q.y-p.y)>.3&&visible(p,q)).map(q=>Math.atan2(q.y-p.y,q.x-p.x));
    if(!angles.length)continue;
    for(let step=0;step<36;step++) {
      const angle=step*Math.PI/18, ux=Math.cos(angle), uy=Math.sin(angle);
      const depth=reach(p,ux,uy);
      if(depth<minDepth)continue;
      let seen=0;
      for(const a of angles){const d=Math.abs(Math.atan2(Math.sin(a-angle),Math.cos(a-angle)));if(d<halfAngle)seen++;}
      // Part de la pièce dans le champ, puis profondeur devant soi : à couverture égale, la vue qui
      // regarde loin l'emporte sur celle qui bute sur une cloison.
      const score=seen/targets.length+Math.min(depth,8)/80+(p.y-minY)*1e-7+(p.x-minX)*1e-8;
      if(score>best){best=score;eye=p;const distance=Math.min(depth*.6,6);aim={x:p.x+ux*distance,y:p.y+uy*distance};}
    }
  }
  return {fov,position:{x:eye.x,y:base+Math.min(1.6,height*.65),z:eye.y},target:{x:aim.x,y:base+Math.min(1.15,height*.4),z:aim.y}};
}
