'use client';
import { useEffect, useState } from 'react';
import { lockSystemFor } from '@/lib/render/geometry-lock';
import { PROFESSIONAL_PRESETS, LANDSCAPES, GROUNDS, FACADES, parsePresets, presetPrompt, duplicatePreset, resetPreset, type ProfessionalPreset } from '@/lib/render/professional-presets';
export function ProfessionalRenderControls({projectId,basePrompt,stagingId,onPromptChange}: {projectId?:string;basePrompt:string;stagingId?:string|null;onPromptChange:(prompt:string)=>void}) {
 const [presets,setPresets]=useState(PROFESSIONAL_PRESETS);
 const [selected,setSelected]=useState('day');
 const [ready,setReady]=useState(false);
 const [storageError,setStorageError]=useState(false);
 const [override,setOverride]=useState<string|null>(null);
 useEffect(()=>{setOverride(null);},[basePrompt]);
 const current=presets.find(p=>p.id===selected)||presets[0];
 const prompt=override??`${basePrompt}\n\n${presetPrompt(current)}`;
 const key=`r3d-render-presets-v1:${projectId||'local'}`;
 useEffect(()=>{try{setPresets(parsePresets(localStorage.getItem(key)));}catch{setStorageError(true);}setReady(true);},[key]);
 useEffect(()=>{if(ready)try{localStorage.setItem(key,JSON.stringify(presets));}catch{setStorageError(true);}},[presets,ready,key]);
 useEffect(()=>{onPromptChange(prompt);},[prompt,onPromptChange]);
 const update=(patch:Partial<ProfessionalPreset>)=>{setPresets(ps=>ps.map(p=>p.id===current.id?{...p,...patch}:p));setOverride(null);};
 return <section className="structure-group professional-render-controls" aria-label="Presets professionnels">
 <p className="structure-group-title">Preset professionnel</p>
 <select aria-label="Preset professionnel" value={current.id} onChange={e=>{setSelected(e.target.value);setOverride(null);}}>{presets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
 <label>Nom du preset<input value={current.name} maxLength={100} onChange={e=>update({name:e.target.value})}/></label>
 <button type="button" onClick={()=>{const p=duplicatePreset(current,crypto.randomUUID());setPresets(ps=>[...ps,p]);setSelected(p.id);setOverride(null);}}>Dupliquer</button>
 <button type="button" onClick={()=>{update(resetPreset(current));}}>Réinitialiser le preset</button>
 {(['positive','negative','ambiance','materials','fidelity'] as const).map((field,i)=><label key={field}>{['Prompt positif','Contraintes négatives','Ambiance du rendu','Matériaux','Niveau de fidélité (architecture toujours stricte)'][i]}<textarea rows={2} maxLength={2000} value={current[field]} onChange={e=>update({[field]:e.target.value})}/></label>)}
 {([['landscape','Paysage',LANDSCAPES],['ground','Sol',GROUNDS],['facade','Façade',FACADES]] as const).map(([field,label,options])=><label key={field}>{label}<select aria-label={label} value={current[field]} onChange={e=>update({[field]:e.target.value})}>{options.map(x=><option key={x}>{x}</option>)}</select></label>)}
 <p className="edit-hint">Presets enregistrés dans ce navigateur pour ce projet. Les choix portent sur l’apparence des surfaces existantes. Modifier un réglage de preset recalcule le prompt.</p>
 {storageError&&<p role="status">Enregistrement local indisponible : modifications conservées uniquement pendant cette ouverture.</p>}
 <details><summary>Instruction système permanente — architecture verrouillée{stagingId?' · décor autorisé':''}</summary><pre style={{whiteSpace:'pre-wrap'}}>{lockSystemFor(stagingId??undefined)}</pre></details>
 <label>Prompt final utilisateur — éditable<textarea aria-label="Prompt final utilisateur" rows={12} maxLength={30000} value={prompt} onChange={e=>setOverride(e.target.value)}/></label>
 <button type="button" onClick={()=>setOverride(null)}>Recalculer le prompt depuis les options</button>
 <p className="edit-hint">Ce texte est envoyé avec l’instruction système permanente et la frame Studio capturée au clic. Après une édition manuelle, recalculez le prompt pour reprendre les changements d’options.</p>
 </section>;
}
