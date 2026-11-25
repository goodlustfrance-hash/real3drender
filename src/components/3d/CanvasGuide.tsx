"use client";

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useLocale } from '@/components/i18n/LanguageProvider';
import styles from './CanvasGuide.module.css';

export type GuideTarget = 'sources' | 'review' | 'structure' | 'select' | 'room' | 'decor' | 'camera' | 'render' | 'video' | 'tour';
type Step = { target: GuideTarget; tool: string; icon: IconName; title: string; action: string; instructions: string[]; tip: string };

/** Navigation-only coaching: opening a step never edits geometry or starts an AI request. */
export function CanvasGuide({ projectId, onNavigate, activeTool, selectionLabel, selectionType, roomOpen }: {
  projectId?: string; onNavigate: (target: GuideTarget) => void; activeTool: string | null; selectionLabel?: string; selectionType?: string; roomOpen: boolean;
}) {
  const en = useLocale() === 'en', t = (fr: string, english: string) => en ? english : fr;
  const [open, setOpen] = useState(false), [index, setIndex] = useState(0);
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null), launcher = useRef<HTMLButtonElement>(null), bodyId = useId();
  const [visited, setVisited] = useState<number[]>([]);
  const [following, setFollowing] = useState(false);
  const [anchor, setAnchor] = useState<{x:number;y:number} | null>(null);
  const key = `real3d:guide:v1:${projectId ?? 'preview'}`;
  const ready = readyKey === key;
  const steps: Step[] = [
    { target: 'sources', tool: 'sources', icon: 'plan', title: t('Retrouver votre dossier', 'Find your source documents'), action: t('Ouvrir mes plans', 'Open my plans'),
      instructions: [t('Ouvrez les plans, façades et coupes dans Sources.', 'Open floor plans, elevations and sections in Sources.'), t('Comparez les niveaux, dimensions et ouvertures avec la maquette.', 'Compare floors, dimensions and openings with the model.')],
      tip: t('Un élément manquant ? Vérifiez d’abord sa présence dans les documents sélectionnés pour l’analyse.', 'Missing an element? First check that it appears in the documents selected for analysis.') },
    { target: 'structure', tool: 'structure', icon: 'structure', title: t('Ajouter portes et fenêtres', 'Add doors and windows'), action: t('Ouvrir Structure', 'Open Structure'),
      instructions: [t('Cliquez sur le mur dans la 3D, puis sur « + Porte » ou « + Fenêtre ».', 'Click the wall in 3D, then “+ Door” or “+ Window”.'), t('Réglez largeur, hauteur et distance au sol, puis appliquez les dimensions.', 'Set width, height and distance from the floor, then apply the dimensions.')],
      tip: t('Pour une porte-fenêtre : distance au sol = 0. Hauteur + distance au sol doivent tenir dans le mur.', 'For a full-height glazed opening: distance from the floor = 0. Height plus floor distance must fit inside the wall.') },
    { target: 'select', tool: 'select', icon: 'cursor', title: t('Modifier ce que vous voyez', 'Edit what you see'), action: t('Activer la sélection', 'Activate selection'),
      instructions: [t('Cliquez sur un mur, une ouverture ou un objet. Ses propriétés apparaissent à droite.', 'Click a wall, opening or object. Its properties appear on the right.'), t('Ajustez ses valeurs ou utilisez « Supprimer cet élément ». « Annuler » permet de revenir en arrière.', 'Adjust its values or choose “Delete this element”. Use Undo to go back.')],
      tip: t('Supprimer un mur retire aussi ses portes et fenêtres. Une pièce se nomme en sélectionnant son espace, pas son mur.', 'Deleting a wall also removes its doors and windows. Name a room by selecting its space, not its wall.') },
    { target: 'room', tool: 'select', icon: 'workspace', title: t('Donner un rôle aux pièces', 'Define your rooms'), action: t('Choisir une pièce', 'Choose a room'),
      instructions: [t('Sous la vignette de la pièce, cliquez sur « Nommer / définir ».', 'Below the room thumbnail, click “Name / define”.'), t('Dans ses propriétés, choisissez Cuisine, Chambre, Salle de bain… Donnez-lui un nom et appliquez.', 'In its properties, choose Kitchen, Bedroom, Bathroom… Give it a name and apply.')],
      tip: t('Le nom et la fonction sont enregistrés dans votre projet et utilisés pour l’aménagement.', 'The name and function are saved with your project and used for furnishing.') },
    { target: 'decor', tool: 'decor', icon: 'material', title: t('Composer votre ambiance', 'Design your atmosphere'), action: t('Ouvrir Décorer', 'Open Decorate'),
      instructions: [t('Ajoutez du mobilier, des matériaux ou des éléments extérieurs.', 'Add furniture, materials or outdoor elements.'), t('Cliquez un meuble, un mur ou le sol, puis choisissez sa matière et sa couleur dans les propriétés. Réglez la lumière et vérifiez le résultat dans la 3D.', 'Click furniture, a wall or the floor, then choose its material and colour in the properties. Adjust lighting and check the result in 3D.')],
      tip: t('Besoin d’un meuble sur mesure ? Bibliothèque → Créer un objet 3D. Vos matières et couleurs sont conservées dans la maquette et transmises au rendu.', 'Need a custom object? Library → Create a 3D object. Materials and colours stay in your model and are passed to rendering.') },
    { target: 'camera', tool: 'camera', icon: 'camera', title: t('Choisir votre point de vue', 'Choose your viewpoint'), action: t('Ouvrir les caméras', 'Open cameras'),
      instructions: [t('Glissez pour tourner, utilisez la molette pour zoomer et le clic droit pour déplacer la vue.', 'Drag to orbit, scroll to zoom and right-drag to pan.'), t('Choisissez une vue ou enregistrez votre cadrage pour le retrouver ensuite.', 'Choose a view or save your framing to return to it later.')],
      tip: t('Sur écran tactile : un doigt pour tourner, deux doigts pour déplacer et zoomer.', 'On touchscreens: one finger to orbit, two to pan and zoom.') },
    { target: 'render', tool: 'render', icon: 'render', title: t('Créer et comparer une image', 'Create and compare an image'), action: t('Préparer mon rendu', 'Prepare my render'),
      instructions: [t('Le rendu utilise votre vue actuelle. Choisissez le calcul depuis la maquette ou la génération IA proposée dans Rendu.', 'Rendering uses your current view. Choose model rendering or the AI generation offered in Render.'), t('Comparez les murs, ouvertures et volumes avant de valider une image IA.', 'Compare walls, openings and volumes before approving an AI image.')],
      tip: t('La maquette reste éditable. Une image IA est une proposition visuelle : elle peut introduire des écarts.', 'The model stays editable. An AI image is a visual proposal and can introduce differences.') },
    { target: 'video', tool: 'render', icon: 'video', title: t('Passer à la vidéo ou à la visite', 'Create a video or a tour'), action: t('Retrouver mes rendus', 'Find my renders'),
      instructions: [t('Dans Rendu → Mes rendus, comparez puis validez une image. Son bouton « Vidéo » ouvre les mouvements et la durée.', 'In Render → My renders, compare and approve an image. Its Video button opens motion and duration settings.'), t('Pour naviguer librement entre des points de vue du projet, ouvrez Visite 360°.', 'To navigate freely between viewpoints in the project, open 360° Tour.')],
      tip: t('La vidéo IA anime une image ; contrôlez les déformations avant de la télécharger. Le guide ne lance aucune génération.', 'AI video animates an image; check for distortions before downloading. This guide never starts a generation.') },
  ];
  const step = steps[index];
  useEffect(() => {
    // Browser preferences are restored after hydration, before the guide becomes interactive.
    const frame = requestAnimationFrame(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      if (Number.isInteger(saved) && saved >= 0 && saved < 8) setIndex(saved);
      const explored: unknown = JSON.parse(localStorage.getItem(`${key}:explored`) ?? '[]');
      if (Array.isArray(explored)) setVisited(explored.filter(n => Number.isInteger(n) && n >= 0 && n < 8));
    } catch { /* Storage is optional. */ }
    setReadyKey(key);
    if (new URLSearchParams(window.location.search).get('guide') === '1') setOpen(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [key]);
  useEffect(() => { if (ready) try { localStorage.setItem(key, String(index)); localStorage.setItem(`${key}:explored`, JSON.stringify(visited)); } catch { /* Optional preference. */ } }, [key, index, ready, visited]);
  useEffect(() => {
    const launch = () => { setOpen(true); setFollowing(false); };
    const toggle = () => { setOpen(value => !value); setFollowing(false); setAnchor(null); };
    window.addEventListener('real3d:guide-open', launch);
    window.addEventListener('real3d:guide-toggle', toggle);
    return () => { window.removeEventListener('real3d:guide-open', launch); window.removeEventListener('real3d:guide-toggle', toggle); };
  }, []);
  useEffect(() => { window.dispatchEvent(new CustomEvent('real3d:guide-state', { detail: open })); return () => { window.dispatchEvent(new CustomEvent('real3d:guide-state', { detail: false })); }; }, [open]);
  useEffect(() => {
    if (!open) return;
    let highlighted: Element | null = null, frame = 0;
    const visible = (selector: string) => [...document.querySelectorAll(`.studio ${selector}`)].find(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
    const refresh = () => {
      let target: Element | undefined;
      if (following) {
        if (step.target === 'structure') target = selectionType === 'door' || selectionType === 'window' ? visible('[data-guide="opening-dimensions"]') : activeTool === 'structure' ? visible(selectionType === 'wall' ? '[data-guide="openings"]' : '[data-guide="viewport"]') : undefined;
        else if (step.target === 'select') target = visible(selectionLabel ? '[data-guide="selection"]' : '[data-guide="viewport"]') ?? visible('[data-guide="opening-dimensions"]');
        else if (step.target === 'room') target = visible('.room-chooser-edit') ?? visible('[data-guide="selection"]') ?? visible('[data-guide="rooms"]');
        else if (step.target === 'camera') target = visible('[data-guide="views"]');
        else if (step.target === 'video') target = visible('[data-guide="render-library"]');
        else if (step.target === 'render') target = visible('[data-guide="render"]');
        else if (activeTool === step.tool) target = visible('[data-guide="inspector"]');
      }
      target ??= visible(`[data-tool="${step.tool}"]`);
      if (target !== highlighted) { highlighted?.classList.remove(styles.highlight); target?.classList.add(styles.highlight);
        if (following && target?.closest('.studio-inspector') && target.getBoundingClientRect().top > window.innerHeight - 180) target.scrollIntoView({block: 'center', behavior: 'instant'});
        highlighted = target ?? null; }
      if (!target) { setAnchor(null); return; }
      const r = target.getBoundingClientRect();
      const y = Math.max(66, Math.min(window.innerHeight - 94, r.top + 7));
      if (r.bottom < 60 || r.top > window.innerHeight - 64) { setAnchor(null); return; }
      setAnchor({x: Math.max(5, Math.min(window.innerWidth - 78, r.left + 7)), y});
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(refresh); };
    schedule();
    const observer = new MutationObserver(schedule);
    const inspector = document.querySelector('.studio-inspector');
    if (inspector) observer.observe(inspector, {childList: true, subtree: true});
    window.addEventListener('resize', schedule); window.addEventListener('scroll', schedule, true);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true); highlighted?.classList.remove(styles.highlight); };
  }, [open, following, step.target, step.tool, activeTool, selectionType, selectionLabel]);
  useEffect(() => {
    if (open) {
      heading.current?.parentElement?.scrollTo({ top: 0, behavior: 'instant' });
      heading.current?.focus({ preventScroll: true });
    }
  }, [open, index]);
  const close = () => { setAnchor(null); setOpen(false); setFollowing(false); launcher.current?.focus({ preventScroll: true }); };
  const go = (next: number) => { setAnchor(null); setIndex(next); setFollowing(false); };
  const next = () => { setVisited(current => [...new Set([...current, index])]); if (index === steps.length - 1) close(); else go(index + 1); };
  const show = () => { onNavigate(step.target); setFollowing(true); };
  const toolOpen = step.target !== 'room' && (step.tool === 'select' ? activeTool === null : activeTool === step.tool);
  return <section className={`canvas-guide ${styles.root}`} data-open={open} aria-label={t('Guide interactif du projet', 'Interactive project guide')} onKeyDown={event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } }}>
    <button ref={launcher} type="button" className={styles.launcher} aria-expanded={open} aria-controls={bodyId} disabled={!ready} onClick={() => setOpen(value => !value)}>
      <span className={styles.badge}><Icon name="help" size={18} /></span><span>{t('Mon guide pas à pas', 'My step-by-step guide')}<small>{visited.length ? `${visited.length}/8 ${t('étapes explorées', 'steps explored')}` : t('Apprenez en faisant', 'Learn by doing')}</small></span><Icon name={open ? 'collapse' : 'arrow-right'} size={16} />
    </button>
    {open && <div id={bodyId} className={styles.body}>
      <button type="button" className={styles.close} onClick={close} aria-label={t("Fermer le tutoriel", "Close tutorial")}><span aria-hidden="true">×</span>{t("Fermer", "Close")}</button>
      <div className={styles.progress} role="group" aria-label={t('Étapes du guide', 'Guide steps')}>{steps.map((item, position) => <button key={item.target} type="button" title={item.title} aria-label={`${position + 1}. ${item.title}`} data-explored={visited.includes(position)} aria-current={position === index ? 'step' : undefined} onClick={() => go(position)}><span>{visited.includes(position) ? '✓' : position + 1}</span></button>)}</div>
      <div className={styles.heading}><Icon name={step.icon} size={19} /><span>{t('ÉTAPE', 'STEP')} {index + 1} / {steps.length}</span></div>
      <h3 ref={heading} tabIndex={-1}>{step.title}</h3>
      <GuideSketch target={step.target} label={t('Exemple illustré du geste, indépendant de votre projet', 'Illustrated gesture, separate from your project')} />
      <ol>{step.instructions.map(instruction => <li key={instruction}>{instruction}</li>)}</ol>
      <p className={styles.tip}><Icon name="help" size={14} />{step.tip}</p>
      <button type="button" className={styles.primary} onClick={show}><span>{following ? step.action : t('Me montrer où cliquer', 'Show me where to click')}</span><Icon name="arrow-right" size={16} /></button>
      <div className={styles.status} aria-live="polite">{step.target === 'structure' && following ? selectionType === 'wall' ? t('Mur sélectionné. Choisissez Porte ou Fenêtre dans la zone surlignée.', 'Wall selected. Choose Door or Window in the highlighted area.') : selectionType === 'door' || selectionType === 'window' ? t('Ouverture sélectionnée. Ajustez ses dimensions puis appliquez.', 'Opening selected. Adjust its dimensions, then apply.') : t('Cliquez sur un mur dans la maquette pour continuer.', 'Click a wall in the model to continue.') : step.target === 'select' && selectionLabel ? `${t('Sélection', 'Selection')} : ${selectionLabel}` : step.target === 'room' && roomOpen ? t('La pièce est ouverte dans l’atelier.', 'The room is open in the workshop.') : following && toolOpen ? t('L’outil est ouvert. Suivez le repère numéroté.', 'The tool is open. Follow the numbered marker.') : t('Vous pouvez essayer, revenir en arrière ou passer cette étape.', 'Try it, undo or skip this step at any time.')}</div>
      {index === 0 && <button className={styles.secondary} type="button" onClick={() => {onNavigate('review');setFollowing(false);}}>{t('Vérifier le plan avec assistance', 'Review the plan with guidance')} ↗</button>}
      {index === steps.length - 1 && <button className={styles.secondary} type="button" onClick={() => {onNavigate('tour');setFollowing(false);}}>{t('Préparer une visite 360°', 'Prepare a 360° tour')} ↗</button>}
      <footer><button type="button" disabled={index === 0} onClick={() => go(index - 1)}><Icon name="arrow-left" size={14} />{t('Retour', 'Back')}</button><button type="button" onClick={next}>{index === steps.length - 1 ? t('Terminer le parcours', 'Finish the tour') : t('Compris, la suite', 'Got it, next')}<Icon name="arrow-right" size={14} /></button></footer>
      {visited.length > 0 && <button className={styles.restart} type="button" onClick={() => { setVisited([]);go(0); }}>{t('Recommencer le tutoriel', 'Restart tutorial')}</button>}
    </div>}
    {open && anchor && createPortal(<div className={styles.marker} style={{left:anchor.x,top:anchor.y}} aria-hidden="true"><span>{index+1}</span>{t('Ici', 'Here')}<Icon name="cursor" size={13}/></div>, document.body)}
  </section>;
}

function GuideSketch({ target, label }: { target: GuideTarget; label: string }) {
  const architectural = ['structure', 'select', 'decor'].includes(target);
  return <svg className={styles.sketch} viewBox="0 0 280 95" role="img" aria-label={label}>
    <rect width="280" height="95" rx="12" fill="#f0f3ec"/>
    {architectural ? <>
      <path d="M56 73V23h147v50z" fill="#d1dacb" stroke="#7a8d74" strokeWidth="2"/>
      <path d="M56 23l20-10h147l-20 10M203 23l20-10v51l-20 9" fill="#b6c5ae" stroke="#7a8d74"/>
      <rect className={styles.demoOpening} x="111" y="35" width="39" height="28" rx="1" fill={target==='decor'?'#c09b6b':'#b9d9dd'} stroke="#426250" strokeWidth="2"/>
      <path d="M131 35v28M111 49h39" stroke="#426250"/>
      <path d="M104 34h-6v30h6m52 7v6h-45v-6" fill="none" stroke="#a97645" strokeWidth="1.5"/>
    </> : target === 'room' || target === 'sources' ? <>
      <path d="M67 16h146v65H67zM135 16v65M67 48h68M135 57h78" fill="#fafbf8" stroke="#7d8f76" strokeWidth="2"/>
      <path d="M139 20h70v33h-70z" fill="#d4e3c8"/>
      <rect x="76" y="23" width="24" height="16" rx="2" fill="#c9d5c1"/>
      <path d="M135 38v10m30 9h13" stroke="#f0f3ec" strokeWidth="4"/>
    </> : <>
      <rect x="60" y="12" width="160" height="68" rx="6" fill="#d1dde0" stroke="#8d9f8a"/>
      <circle cx="191" cy="29" r="7" fill="#ecd4a8"/>
      <path d="M79 60V37h91v30H79zm91-23 25 8v29l-25-7" fill="#a0b094" stroke="#64805e"/>
      <path d="M86 44h22v16H86zm45 0h18v23h-18z" fill="#e8f0e2"/>
      <path className={styles.demoOrbit} d="M37 67c-18-47 224-47 207 0m-7-6 7 7 8-8" fill="none" stroke="#ae8459" strokeWidth="2" strokeDasharray="4 4"/>
    </>}
    <path className={styles.demoCursor} d="m165 56 1 22 6-6 7 9 4-3-7-9 8-2z" fill="#324b37" stroke="white" strokeWidth="2"/>
  </svg>;
}
