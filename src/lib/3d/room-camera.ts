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
  // LA VUE DE TRAVAIL D'UNE PIÈCE — §5 du ticket « pièces incompréhensibles + studio trop lent ».
  //
  // Elle échantillonne l'intérieur RÉEL (ni l'étiquette de la pièce, ni le centre de son englobant,
  // qui peut être dehors sur un L). Deux exigences, mesurées, pas supposées :
  //
  //  · SE TENIR DANS L'ESPACE, pas contre un mur. Le seuil de dégagement d'origine — 30 cm — laissait
  //    l'œil au coin d'un séjour de 82 m², le nez dans l'angle : ce qu'on voyait alors était un pan
  //    de mur, pas la pièce. Le dégagement visé est celui d'une personne debout qui recule pour
  //    embrasser la pièce, ramené à ce que la pièce permet vraiment.
  //  · REGARDER DE LA SURFACE LIBRE, et le plus loin possible sans traverser un mur.
  //
  // Et elle doit être RAPIDE : la version précédente comparait chaque point échantillonné à tous les
  // autres, 36 fois — 400 ms par pièce sur un CPU de serveur, à chaque changement de pièce, sur le
  // fil principal. Les candidats d'œil et les points de visée sont donc deux grilles bornées : le
  // coût ne dépend plus de la taille de la pièce.
  const clearance=(p:Coordinate)=>Math.min(...polygon.map((a,i)=>{
    const b=polygon[(i+1)%polygon.length],dx=b.x-a.x,dy=b.y-a.y;
    const t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));
    return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);
  }));
  /** Grille régulière des points intérieurs, au plus `budget` points quelle que soit la pièce. */
  const sample=(budget:number):Coordinate[]=>{
    const span=Math.max(maxX-minX,1e-3)*Math.max(maxY-minY,1e-3);
    const step=Math.max(.25,Math.sqrt(span/Math.max(1,budget)));
    const points:Coordinate[]=[];
    for(let x=minX+step/2;x<maxX;x+=step)for(let y=minY+step/2;y<maxY;y+=step){
      const p={x,y};
      if(insideRoom(p,polygon))points.push(p);
    }
    return points.length?points:[center];
  };
  const targets=sample(260);
  const cross=(a:Coordinate,b:Coordinate,c:Coordinate)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const visible=(a:Coordinate,b:Coordinate)=>!polygon.some((c,i)=>{
    const d=polygon[(i+1)%polygon.length];
    return cross(a,b,c)*cross(a,b,d)<-1e-10 && cross(c,d,a)*cross(c,d,b)<-1e-10;
  });
  // Dégagement recherché : 1,10 m quand la pièce le permet, sinon le meilleur qu'elle offre. Une
  // salle d'eau de 1,40 m de large n'a pas 1,10 m à donner, et n'est pas pour autant sans vue.
  const STANDING_CLEARANCE_M=1.1;
  const withClearance=sample(160).map(p=>({p,clear:clearance(p)})).sort((a,b)=>b.clear-a.clear);
  const reachable=Math.min(STANDING_CLEARANCE_M,withClearance[0]?.clear??0);
  const eyes=withClearance.filter(entry=>entry.clear>=reachable*.85).slice(0,28);
  const fov=70, halfAngle=Math.atan(Math.tan(fov*Math.PI/360)*safeAspect)*.92;
  let best=-Infinity, eye=eyes[0]?.p??center, aim=targets[Math.floor(targets.length/2)]??center;
  for(const {p,clear} of eyes) {
    const seen=targets.filter(q=>visible(p,q));
    if(!seen.length)continue;
    for(let angle=0;angle<Math.PI*2;angle+=Math.PI/18) {
      const ux=Math.cos(angle),uy=Math.sin(angle);
      const inView=seen.filter(q=>{const dx=q.x-p.x,dy=q.y-p.y;return (dx*ux+dy*uy)/Math.max(.001,Math.hypot(dx,dy))>Math.cos(halfAngle);});
      if(!inView.length)continue;
      // Surface libre visible, la profondeur comptant davantage qu'un mur proche, plus le confort
      // du recul réellement disponible. Aucun meuble n'est déplacé, aucune géométrie touchée.
      const score=inView.reduce((s,q)=>s+Math.min(1,Math.hypot(q.x-p.x,q.y-p.y)/2),0)*(1+Math.min(clear,STANDING_CLEARANCE_M)/4)+(p.y-minY)*1e-6+(p.x-minX)*1e-7;
      if(score>best) {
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
