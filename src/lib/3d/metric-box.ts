import { BoxGeometry } from 'three';
/** UV distances are metres, shared by every face regardless of a box's dimensions. */
export function metricBoxGeometry(width:number,height:number,depth:number,offset=0) {
  const geometry=new BoxGeometry(width,height,depth);
  const p=geometry.getAttribute('position'),n=geometry.getAttribute('normal'),uv=geometry.getAttribute('uv');
  for(let i=0;i<p.count;i++) {
    const nx=Math.abs(n.getX(i)),ny=Math.abs(n.getY(i));
    uv.setXY(i,nx>.5?p.getZ(i):p.getX(i)+offset,ny>.5?p.getZ(i):p.getY(i));
  }
  return geometry;
}
