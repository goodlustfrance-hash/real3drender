"use client";
import { useState } from 'react';
import type { Coordinate, ProjectPlan } from '@/types';
import type { SceneEditOperation, SceneEdits, RoofDefinition } from '@/lib/3d/types';
import { levelReviewOperation } from '@/lib/3d/level-review';

type Props={plan:ProjectPlan;source:ProjectPlan;levelId:string;initialWallId?:string;onSelectWall:(id:string)=>void;edits:SceneEdits;onPreview:(op:SceneEditOperation|null)=>boolean;onCommit:(op:SceneEditOperation)=>boolean};
const openRing=(r:Coordinate[])=>r.length>1&&r[0].x===r.at(-1)?.x&&r[0].y===r.at(-1)?.y?r.slice(0,-1):r;
export function BoundaryReviewEditor({plan,source,levelId,initialWallId,onSelectWall,edits,onPreview,onCommit}:Props){
 const level=plan.levels.find(l=>l.id===levelId)!;
 const walls=plan.walls.filter(w=>w.levelId===levelId);
 const initial=walls.find(w=>w.id===initialWallId);
 const drawing=source.sourceDrawings?.find(d=>d.levelId===levelId);
 const [mode,setMode]=useState<'wall'|'level'|'roof'>(level.role==='roof'?'roof':'wall');
 const [wallId,setWallId]=useState(initial?.id??'');
 const [start,setStart]=useState<Coordinate>(initial?.start??{x:0,y:0}),[end,setEnd]=useState<Coordinate>(initial?.end??{x:0,y:0});
 const [height,setHeight]=useState(String(initial?.height??level.height)),[thickness,setThickness]=useState(String(initial?.thickness??.2));
 const [levelHeight,setLevelHeight]=useState(String(level.height)),[elevation,setElevation]=useState(String(level.elevationZ)),[shift,setShift]=useState(false);
 const roof=edits.roof?.levelId===levelId?edits.roof:null;
 const [outline,setOutline]=useState<Coordinate[]>(roof?.outline??[]),[holes,setHoles]=useState<Coordinate[][]>(roof?.holes??[]),[ring,setRing]=useState(-1);
 const [base,setBase]=useState(roof?String(roof.baseElevationZ):''),[ridge,setRidge]=useState(roof?String(roof.ridgeHeight):'0');
 const [section,setSection]=useState(-1),[slope,setSlope]=useState(String(roof?.slopePercent??0)),[slopeAxis,setSlopeAxis]=useState<'x'|'y'>(roof?.slopeAxis??'x');
 const [roofKind,setRoofKind]=useState<'flat'|'gable'>(roof?.kind??'flat'),[axis,setAxis]=useState<'x'|'y'>(roof?.ridgeAxis??'x');
 const [pick,setPick]=useState<'start'|'end'|null>(null),[draft,setDraft]=useState<SceneEditOperation|null>(null);
 const [note,setNote]=useState('');
 const reset=()=>{setDraft(null);onPreview(null);setNote('');};
 const points=[...walls.flatMap(w=>[w.start,w.end]),...drawing?.paths.flat()??[],...outline,...holes.flat()];
 const minX=Math.min(0,...points.map(p=>p.x)),minY=Math.min(0,...points.map(p=>p.y)),width=Math.max(1,...points.map(p=>p.x-minX)),depth=Math.max(1,...points.map(p=>p.y-minY)),pad=Math.max(width,depth)*.035;
 const selectWall=(id:string)=>{reset();const w=walls.find(w=>w.id===id);setWallId(id);if(w){setStart(w.start);setEnd(w.end);setHeight(String(w.height));setThickness(String(w.thickness??w.estimatedThickness??.2));}setMode('wall');if(w)onSelectWall(w.id);};
 const preview=(op:SceneEditOperation)=>{if(onPreview(op)){setDraft(op);setNote('Aperçu dans la 3D. Rien n’est enregistré avant votre confirmation.');}};
 function prepare(){
  const confirmedAt=new Date().toISOString();
  if(mode==='level'){preview(levelReviewOperation(plan,levelId,Number(levelHeight),Number(elevation),shift,confirmedAt));return;}
  if(mode==='wall'){
   if(wallId)preview({kind:'building-review',entityId:wallId,changes:[{id:wallId,decision:{kind:'wall',action:'confirm',fields:['role','dimensions'],confirmedAt},wall:{start,end,height:Number(height),thickness:Number(thickness)}}]});
   else preview({kind:'wall-add',wall:{id:crypto.randomUUID(),start,end,height:Number(height),thickness:Number(thickness),baseElevationZ:0,levelId,confidence:1,architecturalRole:'wall',heightStatus:'known',thicknessStatus:'known',reconstructionStatus:'inferred',provenance:{source:'user',provider:'boundary-review'},userConfirmation:{source:'user',fields:['role','dimensions','boundary'],confirmedAt}}});
   return;
  }
  if(!base.trim()){setNote('Renseignez l’altitude de la couverture après examen de la source.');return;}
  const candidate:RoofDefinition={kind:roofKind,levelId,outline,holes,footprint:{minX:Math.min(...outline.map(p=>p.x)),minY:Math.min(...outline.map(p=>p.y)),maxX:Math.max(...outline.map(p=>p.x)),maxY:Math.max(...outline.map(p=>p.y))},baseElevationZ:Number(base),ridgeHeight:Number(ridge),ridgeAxis:axis,thickness:Number(thickness),overhang:0,materialId:roof?.materialId??null,userConfirmedAt:confirmedAt};
  if(roofKind==='flat'){candidate.slopePercent=Number(slope);candidate.slopeAxis=slopeAxis;}
  if(roof&&section>=0){const sections=[...(roof.sections??[])];sections[section]=candidate;preview({kind:'roof-set',roof:{...roof,sections}});}else preview({kind:'roof-set',roof:{...candidate,...(roof?.sections?{sections:roof.sections}:{})}});
 }
 return <details className="boundary-review-editor" open><summary>Corriger les limites, hauteurs et couverture</summary>
 <p>Choisissez l’élément sur le plan, vérifiez la source puis prévisualisez. Vos saisies sont des décisions utilisateur, jamais des cotes automatiquement lues.</p>
 <label>Correction à préparer<select value={mode} onChange={e=>{reset();setMode(e.target.value as typeof mode);setPick(null);}}><option value="wall">Limite / mur</option><option value="level">Hauteur et altitude du niveau</option><option value="roof">Contour et hauteur de couverture</option></select></label>
 <svg role="img" aria-label="Plan de correction des limites" viewBox={`${minX-pad} ${minY-pad} ${width+pad*2} ${depth+pad*2}`} style={{width:'100%',height:330,background:'#f8fafc',touchAction:'none'}} onClick={e=>{
   const svg=e.currentTarget,matrix=svg.getScreenCTM();if(!matrix)return;const pt=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
   const tolerance=(width+2*pad)/svg.getBoundingClientRect().width*8;
   const nearest=points.reduce<Coordinate|null>((best,p)=>Math.hypot(p.x-pt.x,p.y-pt.y)<Math.min(tolerance,best?Math.hypot(best.x-pt.x,best.y-pt.y):Infinity)?p:best,null);
   const p=nearest??{x:Math.round(pt.x*100)/100,y:Math.round(pt.y*100)/100};reset();
   if(mode==='wall'&&pick){if(pick==='start'){setStart(p);setPick('end');}else{setEnd(p);setPick(null);}}
   if(mode==='roof'){if(ring<0)setOutline([...outline,p]);else setHoles(holes.map((h,i)=>i===ring?[...h,p]:h));}
 }}>
 {drawing?.paths.map((p,i)=><polyline key={i} points={p.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="#94a3b8" strokeWidth={pad/18}/>)}
 {walls.map(w=><line key={w.id} x1={w.start.x} y1={w.start.y} x2={w.end.x} y2={w.end.y} stroke={w.id===wallId?'#e11d48':'#334155'} strokeWidth={w.thickness??.15} onClick={e=>{if(mode==='wall'&&!pick){e.stopPropagation();selectWall(w.id);}}}/>)}
 {mode==='wall'&&<line x1={start.x} y1={start.y} x2={end.x} y2={end.y} stroke="#e11d48" strokeWidth={Number(thickness)||.15}/>}
 {mode==='roof'&&<>{roof&&<><label>Partie de couverture<select value={section} onChange={e=>{reset();const index=Number(e.target.value),part=index<0?roof:roof.sections?.[index];setSection(index);if(part){setOutline(part.outline??[]);setHoles(part.holes??[]);setBase(String(part.baseElevationZ));setRoofKind(part.kind);setRidge(String(part.ridgeHeight));setAxis(part.ridgeAxis);setSlope(String(part.slopePercent??0));setSlopeAxis(part.slopeAxis??'x');}}}><option value={-1}>Partie principale</option>{roof.sections?.map((p,i)=><option key={i} value={i}>Partie {i+2} · altitude {p.baseElevationZ} m</option>)}{section===(roof.sections?.length??0)&&<option value={section}>Nouvelle partie</option>}</select></label><button onClick={()=>{reset();setSection(roof.sections?.length??0);setOutline([]);setHoles([]);setRing(-1);setBase('');setSlope('0');}}>Ajouter une partie à une autre altitude</button></>}<polygon points={outline.map(p=>`${p.x},${p.y}`).join(' ')} fill="#c4a48455" stroke="#9a3412" strokeWidth={pad/6}/>{holes.map((h,i)=><polygon key={i} points={h.map(p=>`${p.x},${p.y}`).join(' ')} fill="#f8fafc" stroke="#0d9488" strokeWidth={pad/6}/>)}</>}
 </svg><p className="panel-hint">Gris : source CAD. Rouge : limite à corriger. Les clics proches d’une extrémité s’y accrochent. Les coordonnées restent ajustables au clavier.</p>
 {mode==='wall'&&<><label>Mur à corriger<select value={wallId} onChange={e=>selectWall(e.target.value)}><option value="">Tracer un nouveau mur</option>{walls.map((w,i)=><option key={w.id} value={w.id}>Mur {i+1} · {Math.hypot(w.end.x-w.start.x,w.end.y-w.start.y).toFixed(2)} {plan.unit}</option>)}</select></label>
 <button onClick={()=>{reset();setPick('start');}}>Placer les deux extrémités sur le plan</button>{pick&&<p>Cliquez {pick==='start'?'le début':'la fin'} du mur.</p>}
 {([['Début',start,setStart],['Fin',end,setEnd]] as const).map(([label,p,set])=><div key={label}>{(['x','y'] as const).map(k=><label key={k}>{label} {k} ({plan.unit})<input type="number" step=".01" value={p[k]} onChange={e=>{reset();set({...p,[k]:Number(e.target.value)});}}/></label>)}</div>)}
 <label>Hauteur du mur ({plan.unit})<input type="number" step=".01" value={height} onChange={e=>{reset();setHeight(e.target.value);}}/></label></>}
 {mode==='level'&&<><p>La hauteur s’applique aux murs de ce niveau encore provisoires. Les murs déjà cotés ou confirmés gardent leurs dimensions. Les ouvertures incompatibles font refuser la correction.</p><label>Hauteur du niveau ({level.unit})<input type="number" step=".01" value={levelHeight} onChange={e=>{reset();setLevelHeight(e.target.value);}}/></label><label>Altitude du plancher ({level.unit})<input type="number" step=".01" value={elevation} onChange={e=>{reset();setElevation(e.target.value);}}/></label><label><input type="checkbox" checked={shift} onChange={e=>{reset();setShift(e.target.checked);}}/>Décaler aussi les niveaux au-dessus et leurs couvertures</label>{level.userConfirmedAt&&<p>Hauteur/altitude confirmées par vous, source originale conservée.</p>}</>}
 {mode==='roof'&&<>{roof&&<><label>Partie de couverture<select value={section} onChange={e=>{reset();const index=Number(e.target.value),part=index<0?roof:roof.sections?.[index];setSection(index);if(part){setOutline(part.outline??[]);setHoles(part.holes??[]);setBase(String(part.baseElevationZ));setRoofKind(part.kind);setRidge(String(part.ridgeHeight));setAxis(part.ridgeAxis);setSlope(String(part.slopePercent??0));setSlopeAxis(part.slopeAxis??'x');}}}><option value={-1}>Partie principale</option>{roof.sections?.map((p,i)=><option key={i} value={i}>Partie {i+2} · altitude {p.baseElevationZ} m</option>)}{section===(roof.sections?.length??0)&&<option value={section}>Nouvelle partie</option>}</select></label><button onClick={()=>{reset();setSection(roof.sections?.length??0);setOutline([]);setHoles([]);setRing(-1);setBase('');setSlope('0');}}>Ajouter une partie à une autre altitude</button></>}{(edits.roof||edits.roofDismissed)&&<button onClick={()=>preview({kind:'roof-reset',entityId:'roof'})}>Revenir aux couvertures provisoires</button>}<p>Dessinez le contour exact, puis chaque patio ou trémie à laisser ouvert. Une terrasse extérieure doit rester hors du contour. Aucun mur ni étage habitable ne sera créé. La pente et l’altitude saisies restent vos décisions.</p>
 <label>Reprendre une couverture provisoire<select defaultValue="" onChange={e=>{reset();const c=plan.building?.covers.find(c=>c.id===e.target.value);if(c){setOutline(openRing(c.outer));setHoles(c.holes.map(openRing));setBase(String(c.baseElevationZ));setRing(-1);}}}><option value="">Choisir un contour ou le dessiner</option>{plan.building?.covers.map((c,i)=><option key={c.id} value={c.id}>Couverture {i+1} · {plan.levels.find(l=>l.id===c.levelId)?.name} · {c.area.toFixed(1)} m² (provisoire)</option>)}</select></label>
 <button onClick={()=>{reset();setRing(-1);}}>Dessiner le contour extérieur</button><button onClick={()=>{reset();setRing(holes.length);setHoles([...holes,[]]);}}>Ajouter un vide à conserver</button><button onClick={()=>{reset();if(ring<0)setOutline([]);else{setHoles(holes.filter((_,i)=>i!==ring));setRing(-1);}}}>Effacer le contour sélectionné</button><p>{ring<0?'Contour extérieur':'Vide '+(ring+1)} : cliquez les sommets dans l’ordre. {outline.length} sommets extérieurs, {holes.length} vides.</p>
 <label>Contour à ajuster<select value={ring} onChange={e=>{reset();setRing(Number(e.target.value));}}><option value={-1}>Extérieur</option>{holes.map((_,i)=><option key={i} value={i}>Vide {i+1}</option>)}</select></label>
 <details><summary>Ajuster les sommets au clavier</summary>{(ring<0?outline:holes[ring]??[]).map((p,i)=><div key={i}>{(['x','y'] as const).map(k=><label key={k}>Sommet {i+1} {k} ({plan.unit})<input type="number" step=".01" value={p[k]} onChange={e=>{reset();const update=(r:Coordinate[])=>r.map((q,j)=>i===j?{...q,[k]:Number(e.target.value)}:q);if(ring<0)setOutline(update(outline));else setHoles(holes.map((h,j)=>j===ring?update(h):h));}}/></label>)}<button onClick={()=>{reset();if(ring<0)setOutline(outline.filter((_,j)=>j!==i));else setHoles(holes.map((h,j)=>j===ring?h.filter((_,n)=>n!==i):h));}}>Retirer le sommet {i+1}</button></div>)}</details>
 <label>Forme de couverture<select value={roofKind} onChange={e=>{reset();setRoofKind(e.target.value as typeof roofKind);}}><option value="flat">Plate</option><option value="gable">Deux pans sur ce contour</option></select></label>
 {roofKind==='flat'&&<><label>Pente simple (%)<input type="number" step=".1" value={slope} onChange={e=>{reset();setSlope(e.target.value);}}/></label><label>Direction de montée<select value={slopeAxis} onChange={e=>{reset();setSlopeAxis(e.target.value as 'x'|'y');}}><option value="x">Vers X croissant du plan</option><option value="y">Vers Y croissant du plan</option></select></label><p>L’altitude saisie se situe au bord de coordonnée minimale. Une pente négative descend dans la direction choisie.</p></>}
 <label>Altitude de naissance (m)<input type="number" step=".01" value={base} onChange={e=>{reset();setBase(e.target.value);}}/></label>
 {roofKind==='gable'&&<><label>Hauteur du faîtage au-dessus (m)<input type="number" step=".01" value={ridge} onChange={e=>{reset();setRidge(e.target.value);}}/></label><label>Axe du faîtage<select value={axis} onChange={e=>{reset();setAxis(e.target.value as 'x'|'y');}}><option value="x">X du plan</option><option value="y">Y du plan</option></select></label></>}
 </>}
 {mode!=='level'&&<label>Épaisseur ({mode==='roof'?'m':plan.unit})<input type="number" step=".01" value={thickness} onChange={e=>{reset();setThickness(e.target.value);}}/></label>}
 <button onClick={prepare}>Prévisualiser cette correction en 3D</button>{note&&<p role="status">{note}</p>}
 {draft&&<div><button onClick={()=>{if(onCommit(draft)){setDraft(null);onPreview(null);setNote('Correction enregistrée dans l’historique, annulable et conservée à la réouverture.');}}}>Confirmer la correction affichée</button><button onClick={reset}>Annuler cet aperçu</button></div>}
 </details>;
}
