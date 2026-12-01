"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { centimeters, type PlacementFootprint, type PlacementMeasurement } from "@/lib/3d/placement-measurements";
import { convertUnit } from "@/lib/3d/coordinates";
import type { ExteriorObject, ExteriorTransformOverride } from "@/lib/3d/types";
import type { PlanUnit } from "@/types";

function MeasureInput({ label, value, onChange }: { label:string; value:number; onChange:(value:number)=>void }) {
  return <label className="edit-field"><span>{label}</span><input key={value} aria-label={label} type="number" step="1" defaultValue={value} onBlur={event=>{const number=event.currentTarget.valueAsNumber;if(Number.isFinite(number)&&number!==value)onChange(number);}} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();event.currentTarget.blur();}}}/></label>;
}
export function ExteriorPlacementPanel({ object,unit,onTransform,targets,targetId,onTarget,measurement,dragging,onMeasurePoints,onShowDistance,levels=[] }: { levels?:Array<{id:string;name:string;elevation:number}>; object:ExteriorObject;unit:PlanUnit;onTransform:(patch:ExteriorTransformOverride)=>void;targets:PlacementFootprint[];targetId:string;onTarget:(id:string)=>void;measurement:PlacementMeasurement|null;dragging:boolean;onMeasurePoints?:()=>void;onShowDistance?:()=>void }) {
  const ui=useTranslations();
  return <section className="entity-edit" aria-label={ui("Placement précis")} style={{padding:16,border:"1px solid var(--border)",borderRadius:16,background:"var(--surface, #fff)"}}>
    <h3>{ui("Placement précis")}</h3>
    <p role="status"><strong>{ui("Altitude")}: {centimeters(object.elevationZ)}{ui(" cm")}</strong> · {ui(dragging?"Déplacement en cours":"Repère : niveau 0 du projet")}</p>
    <MeasureInput label={ui("Hauteur de pose (cm)")} value={centimeters(object.elevationZ)} onChange={value=>onTransform({elevationZ:value/100})}/>
    <p className="edit-hint">{ui("0 = niveau de référence ; −1 = un centimètre plus bas. Cette valeur positionne le point de pose, sans changer la hauteur de l’objet.")}</p>
    <div className="edit-actions"><button type="button" onClick={()=>onTransform({elevationZ:0})}>{ui("Poser au niveau 0")}</button>{levels.filter(level=>Math.abs(level.elevation)>.005).map(level=><button key={level.id} type="button" data-level={level.id} onClick={()=>onTransform({elevationZ:level.elevation})}>{ui("Poser sur {0}",ui(level.name))}</button>)}</div>
    <details><summary>{ui("Position sur le plan · au centimètre")}</summary><div className="edit-grid">
      <MeasureInput label="X (cm)" value={convertUnit(object.position.x,unit,"cm")} onChange={x=>onTransform({position:{...object.position,x:convertUnit(x,"cm",unit)}})}/>
      <MeasureInput label="Y (cm)" value={convertUnit(object.position.y,unit,"cm")} onChange={y=>onTransform({position:{...object.position,y:convertUnit(y,"cm",unit)}})}/>
    </div></details>
    {onMeasurePoints && <button type="button" className="button button-primary" onClick={onMeasurePoints}>{ui("Mesurer entre 2 points dans la 3D")}</button>}
    <label className="edit-field" style={{marginTop:16}}><span>{ui("Mesurer jusqu’à")}</span><select aria-label={ui("Mesurer jusqu’à")} value={targetId} onChange={event=>onTarget(event.target.value)} disabled={!targets.length}>
      {!targets.length&&<option value="">{ui("Ajoutez un deuxième élément")}</option>}
      {targets.map((item,index)=><option key={item.id} value={item.id}>{index+1} · {item.label}</option>)}
    </select></label>
    {measurement&&onShowDistance&&<button type="button" onClick={onShowDistance}>{ui("Afficher cet écart sur la scène")}</button>}
    {measurement&&<><dl className="entity-panel-list">
      <div className="entity-panel-row"><dt>{ui("Entre les bords au sol")}</dt><dd><strong>{centimeters(measurement.gap)}{ui(" cm")}</strong></dd></div>
      <div className="entity-panel-row"><dt>{ui("Entre les centres au sol")}</dt><dd>{centimeters(measurement.centerDistance)}{ui(" cm")}</dd></div>
      <div className="entity-panel-row"><dt>{ui("Écart d’altitude (cible − objet)")}</dt><dd>{centimeters(measurement.elevationDifference)}{ui(" cm")}</dd></div>
    </dl>{measurement.overlapping&&<p className="edit-hint">{ui("Les emprises se touchent ou se recouvrent au sol.")}</p>}</>}
    <p className="edit-hint">{ui("Calcul sur les dimensions du projet, rotations comprises. Pour un arbre, les bords désignent son encombrement, pas la surface du tronc. La précision réelle dépend de l’échelle du plan.")}</p>
  </section>;
}
