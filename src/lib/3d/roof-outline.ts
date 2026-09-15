import type { Coordinate } from '../../types/index.ts';
import type { RoofDefinition } from './types.ts';

const area = (ring: Coordinate[]) => Math.abs(ring.reduce((a,p,i)=>{const q=ring[(i+1)%ring.length];return a+p.x*q.y-q.x*p.y;},0)/2);
const ringValid = (r: Coordinate[]) => Array.isArray(r) && r.length>=3 && r.length<=2048 && r.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)) && area(r)>1e-8;
export function outlineProblem(roof:Pick<RoofDefinition, "outline" | "holes" | "overhang">):string|null {
  if (roof.holes !== undefined && !Array.isArray(roof.holes)) return "Liste des vides invalide";
  if (!roof.outline) return roof.holes?.length ? 'Un vide demande un contour extérieur' : null;
  if (!ringValid(roof.outline) || (roof.holes??[]).some(h=>!ringValid(h))) return 'Contour incomplet ou invalide';
  if (roof.overhang!==0) return 'Le contour dessiné inclut le débord : utilisez un débord nul';
  const rings=[roof.outline,...roof.holes??[]];
  // Reject intersecting rings and self crossings; do not silently repair a user's geometry.
  const cross=(a:Coordinate,b:Coordinate,c:Coordinate)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  const intersects=(a:Coordinate,b:Coordinate,c:Coordinate,d:Coordinate)=>{
    if(Math.max(a.x,b.x)<Math.min(c.x,d.x)||Math.max(c.x,d.x)<Math.min(a.x,b.x)||Math.max(a.y,b.y)<Math.min(c.y,d.y)||Math.max(c.y,d.y)<Math.min(a.y,b.y))return false;
    return cross(a,b,c)*cross(a,b,d)<=0 && cross(c,d,a)*cross(c,d,b)<=0;
  };
  for(let r=0;r<rings.length;r++)for(let i=0;i<rings[r].length;i++)for(let s=r;s<rings.length;s++)for(let j=0;j<rings[s].length;j++){
    if(r===s && (i===j||(i+1)%rings[r].length===j||(j+1)%rings[r].length===i))continue;
    if(intersects(rings[r][i],rings[r][(i+1)%rings[r].length],rings[s][j],rings[s][(j+1)%rings[s].length]))return 'Les contours se croisent ou se touchent';
  }
  const inside=(p:Coordinate,r:Coordinate[])=>{let b=false;for(let i=0,j=r.length-1;i<r.length;j=i++){const a=r[i],c=r[j];if((a.y>p.y)!==(c.y>p.y)&&p.x<(c.x-a.x)*(p.y-a.y)/(c.y-a.y)+a.x)b=!b;}return b;};
  for(const [i,h] of (roof.holes??[]).entries())if(!inside(h[0],roof.outline)||(roof.holes??[]).some((other,j)=>j!==i&&inside(h[0],other)))return 'Chaque vide doit rester dans la couverture, sans chevauchement';
  return null;
}

