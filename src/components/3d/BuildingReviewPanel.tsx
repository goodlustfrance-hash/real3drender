"use client";
import { readSourceArc, sourceArcPoints, wallsOnSourceArc, type SourceArc } from "@/lib/3d/source-curve";
import { calibrateDrawing } from "@/lib/3d/drawing-calibration";
import { ReviewSourceViews } from "./ReviewSourceViews";
import { BoundaryReviewEditor } from "./BoundaryReviewEditor";
import { useState } from 'react';
import type { Opening, ProjectPlan, Wall } from '@/types';
import type { SceneEditOperation, SceneEdits } from '@/lib/3d/types';
import type { UnresolvedElement } from '@/lib/building/building-model';
import { BuildingReconstructionPanel } from './BuildingReconstructionPanel';

type Change = Extract<SceneEditOperation, {kind:'building-review'}>['changes'][number];
const allOpenings = (p: ProjectPlan) => [...p.doors,...p.windows,...p.openings];

function OpeningDecision({ opening, walls, unit, onApply }: {opening:Opening; walls:Wall[]; unit:string; onApply:(c:Change)=>boolean}) {
  const [host,setHost]=useState(opening.hostWallId ?? '');
  const [type,setType]=useState(opening.type);
  const [width,setWidth]=useState(String(opening.width ?? ''));
  const [height,setHeight]=useState(String(opening.height ?? ''));
  const [sill,setSill]=useState(String(opening.elevationZ ?? 0));
  const [position,setPosition]=useState(String(opening.positionOnWall ?? .5));
  return <form onSubmit={e=>{e.preventDefault();onApply({id:opening.id,decision:{kind:'opening',action:'confirm',fields:['existence','host','type','dimensions','semantic'],confirmedAt:new Date().toISOString()},opening:{hostWallId:host,type,width:Number(width),height:Number(height),elevationZ:Number(sill),positionOnWall:Number(position)}});}}>
    <p className="panel-hint">En confirmant, vous attestez la présence, le type, le mur et les dimensions affichés. Les preuves du document sont conservées ; votre décision reste distincte d’une cote lue.</p>
    <label>Mur support<select required value={host} onChange={e=>setHost(e.target.value)}><option value="">Choisir un mur</option>{walls.filter(w=>!opening.levelId || w.levelId===opening.levelId).map(w=><option key={w.id} value={w.id}>{w.id}</option>)}</select></label>
    <label>Type<select value={type} onChange={e=>setType(e.target.value as Opening['type'])}><option value="door">Porte</option><option value="window">Fenêtre / baie vitrée</option><option value="opening">Passage sans menuiserie</option></select></label>
    {([['Largeur',width,setWidth],['Hauteur',height,setHeight],['Allège',sill,setSill],['Position sur le mur (0 à 1)',position,setPosition]] as const).map(([label,value,set])=><label key={label}>{label}{label.startsWith('Position')?'':` (${unit})`}<input type="number" step="any" required min={label==='Largeur'||label==='Hauteur'?0.001:0} max={label.startsWith('Position')?1:undefined} value={value} onChange={e=>set(e.target.value)}/></label>)}
    <button type="submit">Confirmer cette ouverture</button>
  </form>;
}
function WallDecision({wall,unit,onApply}:{wall:Wall;unit:string;onApply:(c:Change)=>boolean}) {
  const [height,setHeight]=useState(String(wall.height)); const [thickness,setThickness]=useState(String(wall.thickness ?? wall.estimatedThickness ?? ''));
  return <form onSubmit={e=>{e.preventDefault();onApply({id:wall.id,decision:{kind:'wall',action:'confirm',fields:['role','dimensions'],confirmedAt:new Date().toISOString()},wall:{height:Number(height),thickness:Number(thickness)}});}}>
    <p className="panel-hint">Confirmez la nature de cet élément {wall.provenance?.provider==='cad-solid'?'(poteau dessiné)':'(mur architectural)'} et vérifiez ses dimensions.</p>
    <label>Hauteur ({unit})<input type="number" step="any" min="0.001" required value={height} onChange={e=>setHeight(e.target.value)}/></label>
    <label>Épaisseur ({unit})<input type="number" step="any" min="0.001" required value={thickness} onChange={e=>setThickness(e.target.value)}/></label>
    <button type="submit">Confirmer le rôle et les dimensions</button>
  </form>;
}

function CurveDecision({arc,id,levelId,unit,onApply}:{arc:SourceArc;id:string;levelId:string;unit:string;onApply:(c:Change)=>boolean}) {
 const [height,setHeight]=useState('');const [thickness,setThickness]=useState('');const [preview,setPreview]=useState(false);
 return <form onSubmit={e=>{e.preventDefault();const confirmedAt=new Date().toISOString();onApply({id,decision:{kind:'element',action:'confirm',fields:['role','dimensions'],confirmedAt},createdWalls:wallsOnSourceArc(arc,id,levelId,Number(height),Number(thickness),confirmedAt)});}}>
 <p>Cette courbe reste ambiguë. Confirmez seulement si le tracé choisi représente l’axe d’un mur. Les autres faces et garde-corps restent à examiner. Approximation suivant l’arc réel : écart maximal de 1 cm.</p>
 <label>Hauteur ({unit})<input required type="number" step="any" min="0.001" value={height} onChange={e=>{setHeight(e.target.value);setPreview(false);}}/></label>
 <label>Épaisseur ({unit})<input required type="number" step="any" min="0.001" value={thickness} onChange={e=>{setThickness(e.target.value);setPreview(false);}}/></label>
 <button type="button" disabled={!(Number(height)>0&&Number(thickness)>0)} onClick={()=>setPreview(true)}>Prévisualiser le mur courbe</button>
 {preview&&<><p>{sourceArcPoints(arc).length-1} segments suivant le tracé rouge, hauteur {height}, épaisseur {thickness} {unit}.</p><button type="submit">Confirmer cette courbe comme axe de mur</button></>}
 </form>;
}

export function BuildingReviewPanel({projectId,source,plan,edits,onCommit,onPreview,onLocate,onStructure,onClose,onUndo,onRedo,canUndo,canRedo,error,pro}:{projectId?:string;source:ProjectPlan;plan:ProjectPlan;edits:SceneEdits;onCommit:(op:SceneEditOperation)=>boolean;onPreview:(op:SceneEditOperation|null)=>boolean;onLocate:(e:UnresolvedElement)=>void;onStructure:()=>void;onClose:()=>void;onUndo:()=>void;onRedo:()=>void;canUndo:boolean;canRedo:boolean;error:string|null;pro:boolean}) {
  source = calibrateDrawing(source, edits.drawingCalibration);
  const [unitChoice,setUnitChoice]=useState("mm");
  const [page,setPage]=useState(0);const [selected,setSelected]=useState<string|null>(null);const [reason,setReason]=useState('');
  const [bulkHeight,setBulkHeight]=useState('');const [bulkLevel,setBulkLevel]=useState(plan.levels[0]?.id ?? '');const [bulkPreview,setBulkPreview]=useState(false);
  const columns=plan.walls.filter(w=>w.provenance?.provider==='cad-solid').length;
  const entries=plan.building?.unresolved ?? [];const pages=Math.max(1,Math.ceil(entries.length/20));const currentPage=Math.min(page,pages-1);
  const entry=entries.find(e=>e.id===selected);const opening=allOpenings(plan).find(o=>o.id===selected);const wall=plan.walls.find(w=>w.id===selected);
  const sourceElement=source.detectedElements.find(e=>e.id===selected);
  const arc=readSourceArc(sourceElement?.metadata?.sourceGeometry);
  const levelId=entry?.levelId ?? bulkLevel;
  const drawing=source.sourceDrawings?.find(d=>d.levelId===levelId);
  const sourceWalls=source.walls.filter(w=>!w.levelId || w.levelId===levelId);const walls=plan.walls.filter(w=>!w.levelId || w.levelId===levelId);
  const points=[...sourceWalls,...walls].flatMap(w=>[w.start,w.end]).concat(drawing?.paths.flat()??[]);const minX=Math.min(0,...points.map(p=>p.x)),minY=Math.min(0,...points.map(p=>p.y));const width=Math.max(1,...points.map(p=>p.x-minX)),height=Math.max(1,...points.map(p=>p.y-minY));const pad=Math.max(width,height)*.04;
  const apply=(change:Change)=>onCommit({kind:'building-review',entityId:change.id,changes:[change]});
  const group=allOpenings(plan).filter(o=>o.type==='window' && o.levelId===bulkLevel && o.reconstructionStatus==='needs_confirmation' && o.reconstructionConcerns?.length===1 && o.reconstructionConcerns[0]==='dimensions' && o.heightStatus==='preview-default');
  return <section className="building-review-panel" aria-label="Vérifier ma maison">
    <div className="panel-actions"><button onClick={onClose}>Fermer</button><button onClick={onUndo} disabled={!canUndo}>Annuler</button><button onClick={onRedo} disabled={!canRedo}>Refaire</button></div>
    <h2>Vérifier ma maison</h2>
    <p className="panel-hint">{plan.walls.length-columns} murs{columns?` · ${columns} poteaux`:""} · {plan.building?.openings.cut ?? 0} ouvertures percées · {entries.length} points à examiner. Correspondance au document : {plan.building?.validation.sourceCorrespondence === "supported" ? "preuves géométriques présentes, complétude à vérifier" : "à vérifier"}.</p>
    <details><summary>Diagnostic du bâtiment</summary><BuildingReconstructionPanel building={plan.building} pro={pro} hideEntries/></details>
    <label>Niveau du plan<select value={levelId} onChange={e=>{onPreview(null);setSelected(null);setBulkLevel(e.target.value);setBulkPreview(false);onLocate({id:e.target.value,levelId:e.target.value,kind:"level",reason:"Niveau sélectionné",status:"needs_confirmation"});}}>{plan.levels.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
    <svg role="img" aria-label="Comparaison des murs importés et corrigés" viewBox={`${minX-pad} ${minY-pad} ${width+2*pad} ${height+2*pad}`} style={{width:'100%',maxHeight:300,background:'#f8fafc'}}>
      {drawing?.paths.map((path,i)=><polyline key={`cad-${i}`} points={path.map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="#94a3b8" strokeWidth={pad/15}/>)}
      {drawing?.labels?.map((label,i)=><text key={`label-${i}`} x={label.position.x} y={label.position.y} fontSize={Math.min(label.height,pad)} fill="#64748b">{label.text}</text>)}
      {!drawing&&sourceWalls.map(w=><line key={'source'+w.id} x1={w.start.x} y1={w.start.y} x2={w.end.x} y2={w.end.y} stroke="#94a3b8" strokeDasharray={`${pad/3} ${pad/4}`} strokeWidth={pad/8}/>)}
      {walls.map(w=><line key={w.id} x1={w.start.x} y1={w.start.y} x2={w.end.x} y2={w.end.y} stroke={selected===w.id?'#e11d48':'#334155'} strokeWidth={w.thickness ?? pad/6}/>)}
      {allOpenings(plan).filter(o=>!o.levelId||o.levelId===levelId).map(o=>{const w=walls.find(w=>w.id===o.hostWallId);const p=w?{x:w.start.x+(w.end.x-w.start.x)*(o.positionOnWall??.5),y:w.start.y+(w.end.y-w.start.y)*(o.positionOnWall??.5)}:o.position;return <circle key={o.id} cx={p.x} cy={p.y} r={pad/3} fill={selected===o.id?'#e11d48':'#0d9488'}/>;})}
      {arc&&<polyline points={sourceArcPoints(arc).map(p=>`${p.x},${p.y}`).join(' ')} fill="none" stroke="#e11d48" strokeWidth={pad/5}/>}
      {entry?.polygon && <polygon points={entry.polygon.map(p=>`${p.x},${p.y}`).join(' ')} fill="#fb718533" stroke="#e11d48" strokeWidth={pad/8}/>}
    </svg>
    <p className="panel-hint">{drawing?"Gris : traits du CAD source recalés dans le même repère. Couleurs : murs actuels et ouvertures.":"Gris pointillé : interprétation importée. Traits pleins : murs actuels. Vert : ouvertures. Le document original reste accessible dans Sources."}</p>
    <button onClick={onStructure}>Ajouter ou corriger un mur, une ouverture ou la toiture</button>
    {drawing&&<p className="panel-hint">Unité {drawing.unitStatus==='inferred'?'estimée, à vérifier sur une cote du dessin':'déclarée par le fichier'} : {drawing.unitLabel} ({drawing.metresPerSourceUnit} m par unité source).</p>}
    {drawing&&source.sourceDrawings?.every(d=>d.metresPerSourceUnit===drawing.metresPerSourceUnit)&&!source.site&&!source.stairs.length&&!source.documentedSurfaces?.length&&<details><summary>Vérifier / corriger l’unité CAD</summary>
      <p>Comparez une cote connue au dessin. Le changement s’applique à tous les traits et épaisseurs du CAD, en conservant les positions relatives des niveaux. Les hauteurs verticales estimées restent des hypothèses distinctes. À faire avant les corrections et l’aménagement.</p>
      <label>Unité réelle du dessin<select value={unitChoice} onChange={e=>setUnitChoice(e.target.value)}><option value="mm">Millimètres</option><option value="cm">Centimètres</option><option value="m">Mètres</option><option value="in">Pouces</option><option value="ft">Pieds</option></select></label>
      <p>Facteur par rapport à l’import : {({mm:.001,cm:.01,m:1,in:.0254,ft:.3048}[unitChoice as 'mm']/drawing.metresPerSourceUnit).toFixed(4)}. {source.walls.length} représentations de murs concernées.</p>
      <button onClick={()=>onCommit({kind:'drawing-calibrate',entityId:'drawing-scale',calibration:{factor:{mm:.001,cm:.01,m:1,in:.0254,ft:.3048}[unitChoice as 'mm']/drawing.metresPerSourceUnit,unitLabel:unitChoice,confirmedAt:new Date().toISOString()}})}>Appliquer cette unité à tous les niveaux</button>
      {edits.drawingCalibration&&<p>Unité confirmée par vous : {edits.drawingCalibration.unitLabel}. Décision annulable.</p>}
    </details>}
    {entry&&<div key={entry.id} className="source-issue"><h3>Résoudre ce point</h3><p>{entry.reason}</p><button onClick={()=>onLocate(entry)}>Voir sur le plan et en 3D</button>
      {arc&&<CurveDecision key={entry.id} arc={arc} id={entry.id} levelId={levelId} unit={plan.unit} onApply={apply}/>}
      {opening?<OpeningDecision opening={opening} walls={plan.walls} unit={plan.unit} onApply={apply}/>:wall?<WallDecision wall={wall} unit={plan.unit} onApply={apply}/>:<p>La source ne suffit pas pour créer cet élément automatiquement.</p>}
      <button onClick={()=>document.querySelector(".boundary-review-editor")?.scrollIntoView({block:"start"})}>Tracer / corriger une limite</button>
      <label>Raison de l’exclusion<input value={reason} onChange={e=>setReason(e.target.value)} placeholder="Ex. annotation ou vide conservé"/></label>
      <button disabled={reason.trim().length<3} onClick={()=>apply({id:entry.id,decision:{kind:opening?'opening':wall?'wall':entry.kind==='room'?'room':'element',action:'ignore',fields:[],reason,confirmedAt:new Date().toISOString()}})}>Ignorer avec cette raison</button>
    </div>}
    {projectId&&<ReviewSourceViews projectId={projectId}/>}
    <BoundaryReviewEditor key={`${levelId}:${selected??"level"}`} source={source} plan={plan} levelId={levelId} initialWallId={wall?.id} onSelectWall={id=>{setSelected(id);const w=plan.walls.find(w=>w.id===id);if(w)onLocate({id,kind:"wall",levelId:w.levelId,status:"needs_confirmation",reason:"Limite sélectionnée",position:w.start});}} edits={edits} onPreview={onPreview} onCommit={onCommit}/>
    <h3>Points à examiner ({entries.length})</h3>
    <ol start={currentPage*20+1}>{entries.slice(currentPage*20,currentPage*20+20).map(e=><li key={`${e.kind}:${e.id}`}><button onClick={()=>{onPreview(null);setSelected(e.id);setReason('');onLocate(e);requestAnimationFrame(()=>document.querySelector('.source-issue')?.scrollIntoView({block:'nearest',behavior:'smooth'}));}} aria-pressed={selected===e.id}>{plan.levels.find(l=>l.id===e.levelId)?.name ?? 'Niveau à préciser'} — {e.reason}</button>{pro&&<small>{e.kind} · {e.id} · {e.status}</small>}</li>)}</ol>
    <div className="panel-actions"><button disabled={currentPage===0} onClick={()=>setPage(currentPage-1)}>Précédents</button><span>{currentPage+1}/{pages}</span><button disabled={currentPage+1>=pages} onClick={()=>setPage(currentPage+1)}>Suivants</button></div>
    <details><summary>Hauteur commune des fenêtres à confirmer</summary><p>Uniquement les fenêtres de ce niveau dont la seule réserve concerne les dimensions ; portes, passages et hôtes ambigus sont exclus.</p>
      <label>Hauteur proposée ({plan.unit})<input type="number" step="any" min="0.001" value={bulkHeight} onChange={e=>{setBulkHeight(e.target.value);setBulkPreview(false);}}/></label>
      <button disabled={!group.length || !(Number(bulkHeight)>0)} onClick={()=>setBulkPreview(true)}>Prévisualiser les {group.length} fenêtres</button>
      {bulkPreview&&<><ul>{group.map(o=><li key={o.id}>{o.id} — hauteur {o.height} → {bulkHeight} {plan.unit}, largeur {o.width}, allège {o.elevationZ}</li>)}</ul><button onClick={()=>{if(onCommit({kind:'building-review',entityId:'window-heights',changes:group.map(o=>({id:o.id,decision:{kind:'opening',action:'confirm',fields:['dimensions'],confirmedAt:new Date().toISOString()},opening:{height:Number(bulkHeight)}}))}))setBulkPreview(false);}}>Confirmer ces {group.length} hauteurs</button></>}
    </details>
    {error&&<p role="alert">{error}</p>}
    <details><summary>Décisions enregistrées ({Object.keys(edits.buildingReview??{}).length})</summary><ul>{Object.entries(edits.buildingReview??{}).map(([id,d])=><li key={id}>{id} : {d.action==='ignore'?'exclu':'confirmé par vous'} — {d.reason??d.fields.join(', ')}</li>)}</ul></details>
  </section>;
}
