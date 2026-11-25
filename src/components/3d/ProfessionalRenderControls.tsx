'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useState } from 'react';
import { lockSystemFor } from '@/lib/render/geometry-lock';
import { PROFESSIONAL_PRESETS, LANDSCAPES, GROUNDS, FACADES, parsePresets, presetPrompt, duplicatePreset, resetPreset, type ProfessionalPreset } from '@/lib/render/professional-presets';
// Ticket « SIMPLIFIER REAL3DRENDER », points 16 et 20. Deux changements ici :
//
// 1. Ce bloc n'apparaît plus qu'en MODE PRO (voir RenderPanel). Un utilisateur normal n'a pas à
//    comprendre un prompt système, des contraintes négatives ou un niveau de fidélité.
// 2. Une édition manuelle du prompt final n'est PLUS effacée en silence. Elle l'était par un effet
//    `setOverride(null)` déclenché à chaque changement de `basePrompt` — c'est-à-dire dès que la
//    scène, la mise en situation ou la caméra bougeaient. L'utilisateur écrivait son texte, touchait
//    un réglage, et son travail disparaissait sans un mot. Le texte est désormais conservé, et
//    l'écran DIT que les options ont changé et qu'un recalcul les reprendrait.
export function ProfessionalRenderControls({projectId,basePrompt,stagingId,onPromptChange}: {projectId?:string;basePrompt:string;stagingId?:string|null;onPromptChange:(prompt:string)=>void}) {
  const ui = useTranslations();

 const [presets,setPresets]=useState(PROFESSIONAL_PRESETS);
 const [selected,setSelected]=useState('day');
 const [ready,setReady]=useState(false);
 const [storageError,setStorageError]=useState(false);
 const [override,setOverride]=useState<string|null>(null);
 // Le `basePrompt` au moment de l'édition manuelle. Le comparer au `basePrompt` courant suffit à
 // savoir si les options ont bougé depuis — sans effet, donc sans effacement.
 const [overrideBase,setOverrideBase]=useState<string|null>(null);
 const current=presets.find(p=>p.id===selected)||presets[0];
 const prompt=override??`${basePrompt}\n\n${presetPrompt(current)}`;
 const staleOverride=override!==null&&overrideBase!==null&&overrideBase!==basePrompt;
 const key=`r3d-render-presets-v1:${projectId||'local'}`;
 useEffect(()=>{try{setPresets(parsePresets(localStorage.getItem(key)));}catch{setStorageError(true);}setReady(true);},[key]);
 useEffect(()=>{if(ready)try{localStorage.setItem(key,JSON.stringify(presets));}catch{setStorageError(true);}},[presets,ready,key]);
 useEffect(()=>{onPromptChange(prompt);},[prompt,onPromptChange]);
 const clearOverride=()=>{setOverride(null);setOverrideBase(null);};
 const update=(patch:Partial<ProfessionalPreset>)=>{setPresets(ps=>ps.map(p=>p.id===current.id?{...p,...patch}:p));clearOverride();};
 return <section className="structure-group professional-render-controls" aria-label={ui("Presets professionnels")}>
 <p className="structure-group-title">{ui("Preset professionnel")}</p>
 <select aria-label={ui("Preset professionnel")} value={current.id} onChange={e=>{setSelected(e.target.value);clearOverride();}}>{presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
 <label>{ui("Nom du preset")}<input value={current.name} maxLength={100} onChange={e=>update({name:e.target.value})}/></label>
 <button type="button" onClick={()=>{const p=duplicatePreset(current,crypto.randomUUID());setPresets(ps=>[...ps,p]);setSelected(p.id);clearOverride();}}>{ui("Dupliquer")}</button>
 <button type="button" onClick={()=>{update(resetPreset(current));}}>{ui("Réinitialiser le preset")}</button>
 {(['positive','negative','ambiance','materials','fidelity'] as const).map((field,i)=><label key={field}>{ui(['Prompt positif','Contraintes négatives','Ambiance du rendu','Matériaux','Niveau de fidélité (architecture toujours stricte)'][i])}<textarea rows={2} maxLength={2000} value={current[field]} onChange={e=>update({[field]:e.target.value})}/></label>)}
 {([['landscape','Paysage',LANDSCAPES],['ground','Sol',GROUNDS],['facade','Façade',FACADES]] as const).map(([field,label,options])=><label key={field}>{ui(label)}<select aria-label={ui(label)} value={current[field]} onChange={e=>update({[field]:e.target.value})}>{options.map(x=><option key={x} value={x}>{ui(x)}</option>)}</select></label>)}
 <p className="edit-hint">{ui("Presets enregistrés dans ce navigateur pour ce projet. Les choix portent sur l’apparence des surfaces existantes. Modifier un réglage de preset recalcule le prompt.")}</p>
 {storageError&&<p role="status">{ui("Enregistrement local indisponible : modifications conservées uniquement pendant cette ouverture.")}</p>}
 <details><summary>{ui("Instruction système permanente — architecture verrouillée")}{ui(stagingId?' · décor autorisé':'')}</summary><pre style={{whiteSpace:'pre-wrap'}}>{ui(lockSystemFor(stagingId??undefined))}</pre></details>
 <label>{ui("Prompt final utilisateur — éditable")}<textarea aria-label={ui("Prompt final utilisateur")} rows={12} maxLength={30000} value={prompt} onChange={e=>{setOverride(e.target.value);setOverrideBase(basePrompt);}}/></label>
 {staleOverride&&<p className="edit-rejected" role="status" data-testid="stale-prompt">{ui("Les options ou la scène ont changé depuis votre édition manuelle. Votre texte est conservé. La saison actuelle et le verrouillage de la caméra sont toujours ajoutés à l’envoi. « Recalculer » reprend les autres changements en remplaçant votre texte.")}</p>}
 <button type="button" onClick={clearOverride}>{ui("Recalculer le prompt depuis les options")}</button>
 <p className="edit-hint">{ui("Ce texte est envoyé avec l’instruction système permanente et la frame Studio capturée au clic. La saison actuelle est toujours appliquée. Après une édition manuelle, recalculez le prompt pour reprendre les autres changements d’options.")}</p>
 </section>;
}
