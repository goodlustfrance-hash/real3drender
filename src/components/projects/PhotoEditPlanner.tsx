'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import type { PhotoReferenceItem } from './use-photo-redesign';
import { EDIT_ACTIONS, MAX_PHOTO_EDITS, type PhotoEditDraft } from '@/lib/photo-redesign/photo-edits';
import type { PhotoZoneAction } from '@/lib/photo-redesign/photo-zone';
import styles from './PhotoEditPlanner.module.css';
export function PhotoEditPlanner({ edits, references, activeId, pro, disabled, onChange, onSelect, onAdd, onRemoveReference, onLibrary }: {
  edits: PhotoEditDraft[]; references: PhotoReferenceItem[]; activeId: string | null; pro: boolean; disabled: boolean;
  onChange: (edits: PhotoEditDraft[]) => void; onSelect: (id: string, draw?: boolean) => void; onAdd: (action: PhotoZoneAction) => void;
  onRemoveReference: (key: string) => void; onLibrary: (tab: 'common' | 'user') => void;
}) {
  const ui = useTranslations();
  const patch = (id: string, value: Partial<PhotoEditDraft>) => onChange(edits.map(e => e.id === id ? { ...e, ...value } : e));
  return <section className={styles.planner} data-testid="photo-edit-planner">
    <header><span className={styles.eyebrow}>{ui("UNE PHOTO · TOUTES VOS RETOUCHES")}</span><h2>{ui("Préparez votre transformation.")}</h2><p>{ui("Entourez plusieurs objets, choisissez une action pour chacun, puis générez le résultat en une fois.")}</p></header>
    <div className={styles.actions}>{(['change','remove','material'] as const).map(action => <button type="button" key={action} disabled={disabled || edits.length >= MAX_PHOTO_EDITS} onClick={() => onAdd(action)}>{action === 'change' ? ui('↔ Remplacer un objet') : action === 'remove' ? ui('− Supprimer un objet') : ui('◈ Modifier une matière')}</button>)}</div>
    <div className={styles.library}><strong>{ui("Ajoutez plusieurs produits")}</strong><p>{ui("Cochez vos meubles dans une ou deux bibliothèques. Chacun aura son emplacement sur la photo.")}</p><div className={styles.actions}><button type="button" disabled={disabled} onClick={() => onLibrary('user')}>{ui("Ma bibliothèque privée")}</button><button type="button" disabled={disabled} onClick={() => onLibrary('common')}>{ui("Bibliothèque générale")}</button></div></div>
    {!edits.length && <p className={styles.empty}>{ui("Exemple : remplacer le canapé, retirer la lampe et ajouter une table — dans la même image.")}</p>}
    <ol className={styles.list}>{edits.map((edit, i) => {
      const reference = references.find(r => r.key === edit.referenceKey);
      return <li key={edit.id} className={`${styles.edit} ${activeId === edit.id ? styles.active : ''}`} data-edit-id={edit.id}>
        <div className={styles.top}><button type="button" className={styles.select} disabled={disabled} onClick={() => onSelect(edit.id)}><span className={styles.number}>{i + 1}</span><strong>{reference?.name || EDIT_ACTIONS[edit.action]}</strong></button><button type="button" className={styles.remove} disabled={disabled} aria-label={`Retirer la retouche ${i + 1}`} onClick={() => { onChange(edits.filter(e => e.id !== edit.id)); if (edit.referenceKey) onRemoveReference(edit.referenceKey); }}>×</button></div>
        <label>{ui("Action · objet ")}{i + 1}<select value={edit.action} disabled={disabled} onChange={event => {
          const action = event.target.value as PhotoZoneAction;
          if (edit.referenceKey && (action === 'remove' || action === 'material')) { onChange(edits.map(e => e.id === edit.id ? { ...e, action, referenceKey: undefined } : e)); onRemoveReference(edit.referenceKey); }
          else patch(edit.id, { action });
        }}>{Object.entries(EDIT_ACTIONS).map(([value,label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        {(edit.action === 'change' || edit.action === 'add') && <label>{ui("Produit · objet ")}{i + 1}<select value={edit.referenceKey || ''} disabled={disabled} onChange={event => {
          const key = event.target.value || undefined;
          // Moving a product to this selection removes its previous automatic card.
          onChange(edits.filter(e => e.id === edit.id || !key || e.referenceKey !== key).map(e => e.id === edit.id ? { ...e, referenceKey: key } : e));
          if (edit.referenceKey && edit.referenceKey !== key) onRemoveReference(edit.referenceKey);
        }}><option value="">{ui("Décrire avec mes mots")}</option>{references.map(r => <option value={r.key} key={r.key}>{r.name} · {r.origin === 'common' ? ui('Générale') : r.origin === 'user' ? ui('Privée') : ui('Import')}</option>)}</select></label>}
        <label>{ui("Précision · objet ")}{i + 1}{ui(edit.action === 'remove' || reference ? ' (facultatif)' : '')}<input maxLength={300} disabled={disabled} value={edit.instruction} placeholder={edit.action === 'remove' ? 'Ex. retirer la lampe et son ombre' : edit.action === 'material' ? 'Ex. tissu beige, pieds conservés' : 'Ex. canapé en lin beige, face à la table'} onChange={event => patch(edit.id, { instruction: event.target.value })} /></label>
        <button type="button" className={styles.draw} disabled={disabled} onClick={() => onSelect(edit.id, true)}>{ui(edit.zone ? '✓ Zone définie · redessiner' : '▢ Entourer sur la photo')}</button>
        {edit.zone && pro && <details className={styles.coordinates}><summary>{ui("Position et taille précises (%)")}</summary><div>{(['x','y','width','height'] as const).map(key => <label key={key}>{({x:'Gauche',y:'Haut',width:'Largeur',height:'Hauteur'})[key]}<input aria-label={`${key} · objet ${i+1}`} type="number" min={key === 'width' || key === 'height' ? 2 : 0} max="100" step="0.1" value={Math.round(edit.zone![key]*1000)/10} disabled={disabled} onChange={event => patch(edit.id, {zone:{...edit.zone!,[key]:Number(event.target.value)/100}})} /></label>)}</div></details>}
      </li>;
    })}</ol>
    {!!edits.length && <p className={styles.summary}>{edits.length}{ui(" retouche")}{ui(edits.length > 1 ? 's' : '')}{ui(" préparée")}{ui(edits.length > 1 ? 's' : '')}{ui(" · une seule image à générer.")}<br/><small>{ui("Le coût de l’ensemble est affiché avant le lancement. Aucun appel IA pendant la sélection.")}</small></p>}
  </section>;
}
