'use client';
import type { ThreeEvent } from '@react-three/fiber';
import type { JoineryRepresentation } from '@/lib/3d/joinery-representation';
export function JoineryMesh({model:m,selected,onSelect,color}:{color?:string;model:JoineryRepresentation;selected:boolean;onSelect:()=>void}) {
 const frameColour=color??(selected?'#d9aa69':/bois/i.test(m.material)?'#72513a':m.generic?'#deded6':'#39434b');
 const w=m.width,h=m.height,p=m.profile;
 const parts=[{id:'left',x:-w/2+p/2,y:0,w:p,h},{id:'right',x:w/2-p/2,y:0,w:p,h},{id:'top',x:0,y:h/2-p/2,w:w-2*p,h:p},...(m.glazing?[{id:'bottom',x:0,y:-h/2+p/2,w:w-2*p,h:p}]:[])];
 const inner=w-2*p;
 for(let i=1;i<m.leaves;i++)parts.push({id:`mullion-${i}`,x:-inner/2+inner*i/m.leaves,y:0,w:p,h:h-2*p});
 return <group userData={{joineryReference:m.reference,profileStatus:'presentation-only',leaves:m.leaves}} onClick={(e:ThreeEvent<MouseEvent>)=>{e.stopPropagation();onSelect();}}>
  {parts.map(b=><mesh key={b.id} name={b.id} position={[b.x,b.y,0]} castShadow><boxGeometry args={[b.w,b.h,p]}/><meshStandardMaterial color={frameColour} roughness={.55}/></mesh>)}
  <mesh name="joinery-panel" castShadow={!m.glazing} receiveShadow position={[0,m.glazing?0:-p/2,0]}><boxGeometry args={[inner,h-(m.glazing?2:1)*p,m.panelDepth]}/><meshStandardMaterial color={selected?'#d9aa69':m.glazing?'#a9ced7':color??(m.generic?'#ba9470':/bois/i.test(m.material)?'#9b7657':frameColour)} transparent={m.glazing} opacity={m.glazing ? .5 : 1} roughness={m.glazing ? .12 : .65} metalness={m.glazing ? .12 : 0} depthWrite={!m.glazing}/></mesh>
  {m.generic && !m.glazing && [-1,1].map(side=><group key={side} position={[inner*.34,-h/2+Math.min(1.02,h*.55),side*(m.panelDepth/2+.018)]}>
    <mesh castShadow><boxGeometry args={[.025,.12,.012]}/><meshStandardMaterial color="#a3a9ab" metalness={.8} roughness={.3}/></mesh>
    <mesh castShadow position={[-.035,.015,side*.012]}><boxGeometry args={[.10,.018,.022]}/><meshStandardMaterial color="#c5cbce" metalness={.8} roughness={.25}/></mesh>
  </group>)}
 </group>;
}
