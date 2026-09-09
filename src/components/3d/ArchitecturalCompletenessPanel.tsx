'use client';
import { useEffect, useState } from 'react';
import { ARCHITECTURAL_CATEGORIES, type ArchitecturalCompleteness } from '@/lib/architecture/completeness';

const labels = { user_resolved:"Résolu par l’utilisateur", requires_user_resolution:"Confirmation utilisateur requise", missing: "Manquant dans la scène", reconstructed: 'Reconstruit', partially_reconstructed: 'Reconstruction incomplète', unresolved: 'Non résolu', intentionally_not_modeled: 'Non modélisé volontairement' };
export function ArchitecturalCompletenessPanel({ report, projectId }: { report?: ArchitecturalCompleteness | null; projectId?: string }) {
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [observed,setObserved]=useState<Record<string,{geometry:boolean;visible:boolean;depthStatus?:string;userResolved?:boolean}>>({});
  useEffect(()=>{const receive=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.id)setObserved(current=>({...current,[detail.id]:detail}));};window.addEventListener('r3d-waterfeature-visibility',receive);window.dispatchEvent(new Event('r3d-waterfeature-visibility-request'));return()=>window.removeEventListener('r3d-waterfeature-visibility',receive);},[]);
  if (!report) return <p className="panel-hint">Complétude du dossier non contrôlée — la confiance des murs ne certifie pas les façades.</p>;
  report={...report,entries:report.entries.map(entry=>{
    const proof=observed[entry.id];if(!proof)return entry;
    return {...entry,state:!proof.geometry?'missing':!proof.visible?'partially_reconstructed':proof.userResolved?'user_resolved':proof.depthStatus!=='documented'?'partially_reconstructed':'reconstructed',reason:!proof.geometry?'Bassin absent du renderer.':!proof.visible?'Bassin construit ; visibilité non prouvée dans cette vue.':proof.depthStatus!=='documented'?(proof.userResolved?'Support et altitude confirmés par l’utilisateur ; bassin visible, profondeur non documentée.':'Bassin visible ; profondeur non documentée.'):'Bassin et profondeur documentés, visibles dans cette vue.'};
  })};
  report.ready=report.ready&&report.entries.every(entry=>entry.classification==='presentation'||(entry.state==='reconstructed'||entry.state==='user_resolved'));
  const outstanding = report.entries.filter(entry => entry.state !== 'reconstructed'&&entry.state !== 'user_resolved');
  return <section data-section="architectural-completeness">
    <p className="side-label">{report.ready ? 'Complétude architecturale contrôlée' : 'Reconstruction architecturale incomplète'}</p>
    <p className="panel-hint">{report.entries.filter(entry => entry.state === "missing").length} élément(s) manquant(s). {outstanding.length} constat(s) ouvert(s). {report.coverage.filter(review => review.status === 'requires_review').length} catégories nécessitent encore une revue des dessins non légendés.</p>
    <details><summary>Éléments documentés ({report.entries.length})</summary>
      <label className="panel-hint"><input type="checkbox" checked={problemsOnly} onChange={event=>setProblemsOnly(event.target.checked)}/> Afficher seulement les points à vérifier</label>
      {(problemsOnly ? outstanding : report.entries).map(entry => <div className="source-issue" key={entry.id} data-completion-state={entry.state}>
        <strong>{ARCHITECTURAL_CATEGORIES[entry.category]} — {labels[entry.state]}</strong>
        <p>{entry.label} : {entry.reason}</p>
        <small>{entry.source.documentType==='user-confirmation'?'Source : saisie utilisateur, non issue du PDF':`Source documentaire · page ${entry.source.page}`} · {entry.source.documentType==='user-confirmation'?'Géométrie confirmée par l’utilisateur':entry.classification === 'presentation' ? 'Présentation non documentaire' : entry.classification === 'documented_finish' ? 'Finition documentée' : 'Géométrie documentaire'}</small>
        {projectId && entry.source.documentType !== 'user-confirmation' && entry.source.documentId !== 'unknown' && entry.source.page > 0 && <a className="button button-secondary" href={`/api/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(entry.source.documentId)}?page=${entry.source.page}`} target="_blank" rel="noopener noreferrer">Voir le document · page {entry.source.page}</a>}
        {entry.userConfirmation&&<small>Support / altitude : confirmation utilisateur du {entry.userConfirmation.confirmedAt}. Ces valeurs ne sont pas des cotes extraites du PDF.</small>}
      </div>)}
    </details>
    <details><summary>Couverture du dossier</summary><ul>
      {report.coverage.map(review => <li key={review.category}>{ARCHITECTURAL_CATEGORIES[review.category]} — {review.status === 'reviewed' ? 'dessins examinés' : 'dessins à examiner'}</li>)}
    </ul></details>
  </section>;
}
