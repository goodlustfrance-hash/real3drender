'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useState } from 'react';
import { ARCHITECTURAL_CATEGORIES, type ArchitecturalCompleteness } from '@/lib/architecture/completeness';

const labels = { user_resolved:"Résolu par l’utilisateur", requires_user_resolution:"Confirmation utilisateur requise", missing: "Manquant dans la scène", reconstructed: 'Reconstruit', partially_reconstructed: 'Reconstruction incomplète', unresolved: 'Non résolu', intentionally_not_modeled: 'Non modélisé volontairement' };
/** CE QUE LA MACHINE A RECONNU, DIT EN FRANÇAIS (mission « rendre le produit utilisable »).
 *
 *  Le panneau complet ci-dessous est un instrument de contrôle : il parle de « constats ouverts »,
 *  de « catégories nécessitant une revue des dessins non légendés », et il annonce « 0 élément
 *  manquant » sous un titre qui dit « incomplète ». Pour qui sait le lire, c'est exact ; pour qui
 *  ouvre son plan, c'est illisible et contradictoire. Le MODE SIMPLE reçoit donc la même vérité,
 *  sans le vocabulaire : ce qui est reconnu, ce qui reste à confirmer, et où aller voir.
 *
 *  Aucune donnée n'est adoucie : la phrase est construite sur les MÊMES entrées que le panneau
 *  complet. Quand il ne reste rien à confirmer, elle le dit aussi — c'est la seule façon qu'un
 *  « à confirmer » garde un sens. */
export function SimpleCompletenessSummary({ report, rooms }: { report?: ArchitecturalCompleteness | null; rooms: number }) {
  const ui = useTranslations();

  const spaces = ui("Espaces fermés reconnus automatiquement : {0}", rooms);
  if (!report) {
    return <p className="panel-hint" data-field="simple-completeness">
      {ui(spaces)}{ui(". La complétude du dossier n’a pas été contrôlée : ce qui est dessiné ici vient du plan, rien n’a été ajouté.")}</p>;
  }
  const outstanding = report.entries.filter((entry) => entry.state !== "reconstructed" && entry.state !== "user_resolved");
  const toConfirm = outstanding.filter((entry) => entry.state === "requires_user_resolution").length;
  const missing = outstanding.filter((entry) => entry.state === "missing").length;
  // Une phrase par constat RÉEL, et rien quand il n'y en a pas. Un compteur à zéro n'est pas une
  // information : c'est ce qui rendait « 0 élément(s) manquant(s) » absurde sous « incomplète ».
  const sentences: string[] = [`${spaces}.`];
  if (missing > 0) sentences.push(ui("Éléments du dossier non reconstruits : {0}.", missing));
  if (toConfirm > 0) sentences.push(ui("Éléments en attente de votre confirmation : {0}.", toConfirm));
  if (outstanding.length > missing + toConfirm) sentences.push("Certaines cloisons ou pièces restent à confirmer.");
  if (outstanding.length === 0) sentences.push(report.ready ? "Les éléments contrôlés de ce relevé sont reconstruits." : "La couverture du dossier reste à vérifier dans les vues source.");
  // Où aller voir : le bouton « Pro » de l'en-tête, déjà à l'écran. On le NOMME plutôt que de
  // poser un second chemin vers le même panneau.
  if (outstanding.length > 0) sentences.push("Ouvrez Vérifier pour localiser les points à traiter et consulter leur source.");
  return <p className="panel-hint" data-field="simple-completeness">{ui(sentences.map(sentence => ui(sentence)).join(" "))}</p>;
}

export function ArchitecturalCompletenessPanel({ report, projectId }: { report?: ArchitecturalCompleteness | null; projectId?: string }) {
  const ui = useTranslations();

  const [problemsOnly, setProblemsOnly] = useState(false);
  const [observed,setObserved]=useState<Record<string,{geometry:boolean;visible:boolean;depthStatus?:string;userResolved?:boolean}>>({});
  useEffect(()=>{const receive=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.id)setObserved(current=>({...current,[detail.id]:detail}));};window.addEventListener('r3d-waterfeature-visibility',receive);window.dispatchEvent(new Event('r3d-waterfeature-visibility-request'));return()=>window.removeEventListener('r3d-waterfeature-visibility',receive);},[]);
  if (!report) return <p className="panel-hint">{ui("Complétude du dossier non contrôlée — la confiance des murs ne certifie pas les façades.")}</p>;
  report={...report,entries:report.entries.map(entry=>{
    const proof=observed[entry.id];if(!proof)return entry;
    return {...entry,state:!proof.geometry?'missing':!proof.visible?'partially_reconstructed':proof.userResolved?'user_resolved':proof.depthStatus!=='documented'?'partially_reconstructed':'reconstructed',reason:!proof.geometry?'Bassin absent du renderer.':!proof.visible?'Bassin construit ; visibilité non prouvée dans cette vue.':proof.depthStatus!=='documented'?(proof.userResolved?'Support et altitude confirmés par l’utilisateur ; bassin visible, profondeur non documentée.':'Bassin visible ; profondeur non documentée.'):'Bassin et profondeur documentés, visibles dans cette vue.'};
  })};
  report.ready=report.ready&&report.entries.every(entry=>entry.classification==='presentation'||(entry.state==='reconstructed'||entry.state==='user_resolved'));
  const outstanding = report.entries.filter(entry => entry.state !== 'reconstructed'&&entry.state !== 'user_resolved');
  return <section data-section="architectural-completeness">
    <p className="side-label">{ui(report.ready ? 'Complétude architecturale contrôlée' : 'Reconstruction architecturale incomplète')}</p>
    {/* Un compteur à ZÉRO n'est pas un constat : annoncer « 0 élément(s) manquant(s) » juste sous
        « reconstruction incomplète » faisait se contredire le panneau. Chaque chiffre ne s'affiche
        désormais que s'il dit quelque chose. */}
    <p className="panel-hint">{ui([
      report.entries.filter(entry => entry.state === "missing").length > 0 ? ui("{0} élément(s) manquant(s).", report.entries.filter(entry => entry.state === "missing").length) : null,
      outstanding.length > 0 ? ui("{0} constat(s) ouvert(s).", outstanding.length) : null,
      report.coverage.filter(review => review.status === 'requires_review').length > 0 ? ui("{0} catégorie(s) de dessins restent à examiner.", report.coverage.filter(review => review.status === 'requires_review').length) : null,
    ].filter(Boolean).join(" ") || "Aucun constat ouvert sur les éléments relevés.")}</p>
    <details><summary>{ui("Éléments documentés (")}{report.entries.length})</summary>
      <label className="panel-hint"><input type="checkbox" checked={problemsOnly} onChange={event=>setProblemsOnly(event.target.checked)}/> {ui(" Afficher seulement les points à vérifier")}</label>
      {(problemsOnly ? outstanding : report.entries).map(entry => <div className="source-issue" key={entry.id} data-completion-state={entry.state}>
        <strong>{ui(ARCHITECTURAL_CATEGORIES[entry.category])} — {ui(labels[entry.state])}</strong>
        <p>{ui(entry.label)} : {ui(entry.reason)}</p>
        <small>{ui(entry.source.documentType==='user-confirmation'?'Source : saisie utilisateur, non issue du PDF':ui("Source documentaire · page {0}", entry.source.page))} · {ui(entry.source.documentType==='user-confirmation'?'Géométrie confirmée par l’utilisateur':entry.classification === 'presentation' ? 'Présentation non documentaire' : entry.classification === 'documented_finish' ? 'Finition documentée' : 'Géométrie documentaire')}</small>
        {projectId && entry.source.documentType !== 'user-confirmation' && entry.source.documentId !== 'unknown' && entry.source.page > 0 && <a className="button button-secondary" href={`/api/projects/${encodeURIComponent(projectId)}/documents/${encodeURIComponent(entry.source.documentId)}?page=${entry.source.page}`} target="_blank" rel="noopener noreferrer">{ui("Voir le document · page ")}{entry.source.page}</a>}
        {entry.userConfirmation&&<small>{ui("Support / altitude : confirmation utilisateur du ")}{ui(entry.userConfirmation.confirmedAt)}{ui(". Ces valeurs ne sont pas des cotes extraites du PDF.")}</small>}
      </div>)}
    </details>
    <details><summary>{ui("Couverture du dossier")}</summary><ul>
      {report.coverage.map(review => <li key={review.category}>{ui(ARCHITECTURAL_CATEGORIES[review.category])} — {ui(review.status === 'reviewed' ? 'dessins examinés' : 'dessins à examiner')}</li>)}
    </ul></details>
  </section>;
}
