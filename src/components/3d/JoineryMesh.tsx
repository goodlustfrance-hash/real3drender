'use client';
import type { ThreeEvent } from '@react-three/fiber';
import type { JoineryRepresentation } from '@/lib/3d/joinery-representation';
export function JoineryMesh({model:m,selected,onSelect}:{model:JoineryRepresentation;selected:boolean;onSelect:()=>void}) {
 const frameColour=selected?'#d9aa69':/bois/i.test(m.material)?'#72513a':'#39434b';
 const w=m.width,h=m.height,p=m.profile;
 const parts=[{id:'left',x:-w/2+p/2,y:0,w:p,h},{id:'right',x:w/2-p/2,y:0,w:p,h},{id:'top',x:0,y:h/2-p/2,w:w-2*p,h:p},...(m.glazing?[{id:'bottom',x:0,y:-h/2+p/2,w:w-2*p,h:p}]:[])];
 const inner=w-2*p;
 for(let i=1;i<m.leaves;i++)parts.push({id:`mullion-${i}`,x:-inner/2+inner*i/m.leaves,y:0,w:p,h:h-2*p});
 return <group userData={{joineryReference:m.reference,profileStatus:'presentation-only',leaves:m.leaves}} onClick={(e:ThreeEvent<MouseEvent>)=>{e.stopPropagation();onSelect();}}>
  {parts.map(b=><mesh key={b.id} name={b.id} position={[b.x,b.y,0]} castShadow><boxGeometry args={[b.w,b.h,p]}/><meshStandardMaterial color={frameColour} roughness={.55}/></mesh>)}
  <mesh name="joinery-panel" position={[0,m.glazing?0:-p/2,0]}><boxGeometry args={[inner,h-(m.glazing?2:1)*p,m.panelDepth]}/><meshStandardMaterial color={selected?'#d9aa69':m.glazing?'#a9ced7':frameColour} transparent={m.glazing} opacity={m.glazing ? .5 : 1} roughness={m.glazing ? .12 : .65} metalness={m.glazing ? .12 : 0} depthWrite={!m.glazing}/></mesh>
 </group>;
}
