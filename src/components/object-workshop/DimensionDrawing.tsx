'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { designBounds, type ObjectDesign } from '@/lib/object-workshop/design';
import { frontContour } from '@/lib/object-workshop/dimension-outline';
export function DimensionDrawing({design,selected,onSelect,view,compact=false}: {compact?:boolean;design:ObjectDesign;selected:string;onSelect:(id:string)=>void;view:'front'|'top'}) {
  const ui = useTranslations();
  const b=designBounds(design),height=view==='front'?b.height:b.depth,scale=Math.min(800/b.width,550/height);
  return <svg viewBox={compact?`80 ${625-height*scale} ${b.width*scale+40} ${height*scale+50}`:"0 0 1000 780"} role="img" aria-label={ui(view==='front'?'Vue de face cotée en centimètres':'Vue du dessus cotée en centimètres')} style={{width:'100%',height:'100%',background:'#fbfcf7'}}>
    {design.parts.map(p=>{
      const x=100+(p.x-b.min.x)*scale,y=650-((view==='front'?p.y-b.min.y:p.z-b.min.z)+(view==='front'?p.height:p.depth))*scale,w=p.width*scale,h=(view==='front'?p.height:p.depth)*scale;
      const rawContour=p.shape==='gem'?frontContour(p):(view==='front'&&(!p.profileView||p.profileView==='front'))||(view==='top'&&p.profileView==='top')?frontContour(p):null;
      const contour=view==='top'?rawContour?.map(point=>({x:point.x,y:1-point.y})):rawContour;
      return <g key={p.id} onClick={()=>onSelect(p.id)} style={{cursor:'pointer'}}><title>{p.name}</title>{p.shape==='sphere'||((p.shape==='cylinder'||p.shape==='lathe')&&view==='top')?<ellipse cx={x+w/2} cy={y+h/2} rx={w/2} ry={h/2} fill={p.color} stroke={selected===p.id?'#bb7c23':'#52644f'} strokeWidth={selected===p.id?5:2}/>:contour?<polygon points={contour.map(a=>`${x+a.x*w},${y+a.y*h}`).join(' ')} fill={p.color} stroke={selected===p.id?'#bb7c23':'#52644f'} strokeWidth={selected===p.id?5:2}/>:<rect x={x} y={y} width={w} height={h} rx={p.shape==='rounded'?Math.min(w,h)*.07:0} fill={p.color} stroke={selected===p.id?'#bb7c23':'#52644f'} strokeWidth={selected===p.id?5:2}/>}</g>;
    })}
    {!compact&&<><path d={`M100 675v30m0-15h${b.width*scale}m0-15v30M65 650h20m-10 0v-${height*scale}m-10 0h20`} fill="none" stroke="#365841" strokeWidth="2"/>
    <text x={100+b.width*scale/2} y="740" textAnchor="middle" fontSize="28" fill="#294933">{Number(b.width.toFixed(1))}{ui(" cm")}</text>
    <text x="48" y={650-height*scale/2} textAnchor="middle" fontSize="26" fill="#294933" transform={`rotate(-90 48 ${650-height*scale/2})`}>{Number(height.toFixed(1))}{ui(" cm")}</text>
    </>}
  </svg>;
}
