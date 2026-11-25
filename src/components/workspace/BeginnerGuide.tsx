'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";


import { useId, useRef, useState } from 'react';
import styles from './BeginnerGuide.module.css';

export interface BeginnerStep { title: string; instructions: string[]; tip: string; target: string; missing: string }

/** Shows the real controls without clicking them, changing the project or calling AI. */
export function BeginnerGuide({ title, steps }: { title: string; steps: BeginnerStep[] }) {
  const ui = useTranslations();
  const [open, setOpen] = useState(false), [index, setIndex] = useState(0), [notice, setNotice] = useState('');
  const id = useId(), root = useRef<HTMLElement>(null), launcher = useRef<HTMLButtonElement>(null);
  const step = steps[index];
  const go = (next: number) => { setIndex(next); setNotice(''); };
  const close = () => { setOpen(false); launcher.current?.focus(); };
  const show = () => {
    const target = step.target.split(',').map(selector => root.current?.parentElement?.querySelector<HTMLElement>(selector.trim())).find(Boolean);
    if (!target) { setNotice(step.missing); return; }
    setNotice('Le bouton ou la zone à utiliser est encadré sur cet écran. Vous gardez la main.');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'instant' : 'smooth', block: 'center' });
    target.animate([{ outline: '4px solid #b57827', outlineOffset: '5px' }, { outline: '4px solid #b57827', outlineOffset: '5px' }], { duration: 3500 });
  };
  return <section ref={root} className={styles.guide} data-testid="beginner-guide" onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); close(); } }}>
    <button ref={launcher} className={styles.launcher} type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}><span className={styles.icon} aria-hidden="true">?</span><span><strong>{title}</strong><small>{ui("Première visite ? Je vous guide, étape par étape.")}</small></span><span aria-hidden="true">{open ? '−' : '+'}</span></button>
    {open && <div id={id} className={styles.body}>
      <nav className={styles.steps} aria-label={ui("Étapes du guide")}>{steps.map((s, i) => <button key={s.title} type="button" aria-label={`Étape ${i + 1} : ${s.title}`} aria-current={i === index ? 'step' : undefined} onClick={() => go(i)}>{i + 1}</button>)}</nav>
      <p className={styles.counter}>{ui("ÉTAPE ")}{index + 1}{ui(" SUR ")}{steps.length}</p>
      <h3>{step.title}</h3><ol>{step.instructions.map(s => <li key={s}>{s}</li>)}</ol><p className={styles.tip}>{step.tip}</p>
      <button type="button" className={styles.show} onClick={show}>{ui("Me montrer où cliquer ↗")}</button>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      <footer><button type="button" disabled={!index} onClick={() => go(index - 1)}>{ui("← Précédent")}</button><button type="button" onClick={() => index === steps.length - 1 ? close() : go(index + 1)}>{ui(index === steps.length - 1 ? 'J’ai compris, fermer' : 'Suivant →')}</button></footer>
    </div>}
  </section>;
}
