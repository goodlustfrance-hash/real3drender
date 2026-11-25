'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { ObjectPart } from '@/lib/object-workshop/design';
import { SHAPES } from '@/lib/object-workshop/design';
import type { RemovedPart } from '@/lib/object-workshop/part-editing';
import styles from './ObjectWorkshop.module.css';

function Measure({part,field,label,onChange}:{part:ObjectPart;field:'width'|'height'|'depth'|'x'|'y'|'z';label:string;onChange:(patch:Partial<ObjectPart>)=>void}) {
  const ui = useTranslations();
  const position=['x','y','z'].includes(field);
  return <label>{ui(label)}<input key={`${part.id}:${part[field]}`} aria-label={ui("{0} de la pièce (cm)", ui(label))} type="number" step="0.1" min={position?-2000:.1} max={2000} defaultValue={Number(part[field].toFixed(2))} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}} onBlur={e=>{const value=e.currentTarget.valueAsNumber;if(Number.isFinite(value)&&value>=(position?-2000:.1)&&value<=2000){if(value!==part[field])onChange({[field]:value});}else e.currentTarget.value=String(part[field]);}}/></label>;
}
export function PartEditingPanel({part,partLabel=(value)=>value.name,canRemove,canAdd,removed,onChange,onRemove,onRestore,onDuplicate,onPendant}:{part:ObjectPart;partLabel?:(part:ObjectPart)=>string;canRemove:boolean;canAdd:boolean;removed:RemovedPart[];onChange:(patch:Partial<ObjectPart>)=>void;onRemove:()=>void;onRestore:(entry:RemovedPart)=>void;onDuplicate:()=>void;onPendant:()=>void}) {
  const ui = useTranslations();
  return <section className={styles.partEditor} aria-label={ui("Modifier la pièce sélectionnée")}>
    <div className={styles.partHeading}><span>{ui("LA PIÈCE SÉLECTIONNÉE")}</span><strong>{partLabel(part)}</strong></div>
    <p>{ui("Ces mesures changent uniquement cette pièce. Validez avec Entrée ou cliquez hors du champ.")}</p>
    <div className={styles.grid}>{(['width','depth','height'] as const).map((field,i)=><Measure key={field} part={part} field={field} label={['Largeur','Profondeur','Hauteur'][i]} onChange={onChange}/>)}</div>
    <div className={styles.actions}><button type="button" disabled={!canRemove} className={styles.removePart} onClick={onRemove}>{ui("Supprimer cette pièce")}</button><button type="button" disabled={!canAdd} onClick={onDuplicate}>{ui("Dupliquer")}</button></div>
    {!canRemove&&<p>{ui("Dernière pièce : choisissez une autre forme ci-dessous pour la refaire.")}</p>}
    {!!removed.length&&<details className={styles.restoreParts} open><summary>{ui("Pièces retirées · recréer à la même place")}</summary>{removed.map(entry=><button type="button" key={entry.part.id} disabled={!canAdd} onClick={()=>onRestore(entry)}>{ui("Recréer ")}{partLabel(entry.part)}</button>)}<small>{ui("Conservées pendant cette session. « Annuler » restaure aussi une suppression.")}</small></details>}
    <details><summary>{ui("Déplacer ou changer la forme")}</summary>
      <div className={styles.grid}>{(['x','y','z'] as const).map((field,i)=><Measure key={field} part={part} field={field} label={['Gauche','Altitude','Arrière'][i]} onChange={onChange}/>)}</div>
      <p>{ui("Positions en cm dans l’objet. Dimensions et position des autres pièces conservées.")}</p>
      <label>{ui("Remplacer la forme")}<select aria-label={ui("Remplacer la forme de la pièce")} value={part.shape} onChange={e=>onChange({shape:e.target.value as ObjectPart['shape'],points:undefined,upholstery:undefined})}>{Object.entries(SHAPES).filter(([key])=>['box','rounded','cylinder','sphere','gem',part.shape].includes(key)).map(([key,label])=><option key={key} value={key}>{ui(label)}</option>)}</select></label>
    </details>
    <button type="button" className={styles.pendantButton} disabled={!canAdd} onClick={onPendant}>{ui("+ Ajouter une pampille en cristal")}</button><small>{ui("Une pierre facettée apparaît sous cette pièce. Ajustez ensuite sa position et sa taille.")}</small>
  </section>;
}
