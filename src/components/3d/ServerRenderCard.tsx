'use client';
import { useEffect, useRef, useState } from 'react';
import type { exportServerScene } from '@/lib/3d/server-render-export';
import { serverRenderForm } from '@/lib/3d/server-render-transfer';
import type { PhysicalJob } from '@/lib/physical-render/handler';
import { PresentationResult } from './PresentationResult';
import { useTranslations } from '@/components/i18n/LanguageProvider';
import styles from './FaithfulRenderCard.module.css';

export function ServerRenderCard({ projectId, blocked, onPrepare }: { projectId: string; blocked: boolean; onPrepare: (signal: AbortSignal) => Promise<Awaited<ReturnType<typeof exportServerScene>>> }) {
  const ui = useTranslations();
  const [available, setAvailable] = useState<boolean | null>(null), [jobs, setJobs] = useState<PhysicalJob[]>([]), [job, setJob] = useState<PhysicalJob | null>(null);
  const [edge, setEdge] = useState<1600 | 2048>(2048), [preparing, setPreparing] = useState(false), [error, setError] = useState(''), [open, setOpen] = useState(false);
  const request = useRef<AbortController | null>(null);
  const url = `/api/projects/${projectId}/physical-render`;
  const active = job?.status === 'queued' || job?.status === 'running';
  const currentId = job?.id;
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal }).then(async response => {
      if (!response.ok) throw Error('Impossible de vérifier le moteur serveur.');
      const result = await response.json(); setAvailable(result.available); setJobs(result.jobs ?? []); setJob(result.jobs?.[0] ?? null);
    }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => { controller.abort(); request.current?.abort(); };
  }, [url]);
  useEffect(() => {
    if (!active || !currentId) return;
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`${url}?job=${currentId}`, { signal: controller.signal });
        if (!response.ok) throw Error('Suivi indisponible. Le calcul continue ; rouvrez ce panneau dans quelques instants.');
        const result = await response.json();
        if (controller.signal.aborted) return;
        setJob(result.job); setJobs(list => [result.job, ...list.filter(j => j.id !== result.job.id)]);
        if (result.job.status === 'done') setOpen(true);
        if (['running', 'queued'].includes(result.job.status)) timer = setTimeout(poll, 2000);
      } catch (e) { if (!controller.signal.aborted) { setError(e instanceof Error ? e.message : 'Suivi interrompu.'); timer = setTimeout(poll, 5000); } }
    };
    timer = setTimeout(poll, 1000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, currentId, url]); // The same job continues polling across progress updates.
  async function start() {
    if (request.current || active || blocked) return;
    const controller = new AbortController(); request.current = controller; setPreparing(true); setError('');
    try {
      const scene = await onPrepare(controller.signal);
      controller.signal.throwIfAborted();
      if (edge ** 2 * Math.min(scene.settings.aspect, 1 / scene.settings.aspect) > 3_000_000) throw Error('Ce cadrage dépasse le budget mémoire en 2 048 px. Choisissez 1 600 px avant de lancer le calcul.');
      const form = await serverRenderForm(scene, edge, controller.signal);
      const response = await fetch(url, { method: 'POST', body: form, signal: controller.signal });
      const result = await response.json().catch(() => ({ error: response.status === 413 ? 'La scène dépasse la taille autorisée pour le transfert.' : 'Le serveur n’a pas pu recevoir la scène. Réessayez.' })); if (!response.ok) throw Error(result.error ?? 'Le rendu n’a pas démarré.');
      setJob(result.job); setJobs(list => [result.job, ...list]);
    } catch (e) { setError(controller.signal.aborted ? 'Préparation interrompue. Rouvrez le panneau pour vérifier si le serveur a reçu la scène.' : e instanceof Error ? e.message : 'Le rendu n’a pas démarré.'); }
    finally { request.current = null; setPreparing(false); }
  }
  async function cancel() {
    if (preparing) { request.current?.abort(); return; }
    if (!job) return;
    try { const response = await fetch(`${url}?job=${job.id}`, { method: 'DELETE' }); if (!response.ok) throw Error(); setError('Annulation demandée…'); }
    catch { setError('L’annulation n’a pas pu être transmise. Réessayez.'); }
  }
  return <section className={styles.card} aria-label={ui('Rendu physique sur le serveur')}>
    <span className={styles.badge}>{ui('CYCLES · SANS IA GÉNÉRATIVE')}</span>
    <h3>{ui('Une vraie lumière, votre vraie 3D.')}</h3>
    <p>{ui('Le serveur calcule les ombres, les reflets et les rebonds de lumière depuis votre maquette. Les volumes, matières et le cadrage sont transmis au moteur, sans génération d’architecture par une IA.')}</p>
    <p className={styles.note}>{ui('Votre carte graphique ne calcule pas le rendu. La préparation transfère la scène, puis vous pouvez continuer à travailler. Comptez plusieurs minutes ; un seul calcul à la fois sur ce serveur.')}</p>
    <label className={styles.field}>{ui('Définition du rendu')}<select value={edge} disabled={preparing || active} onChange={e => setEdge(Number(e.target.value) as 1600 | 2048)}><option value={1600}>1 600 px</option><option value={2048}>2 048 px</option></select></label>
    <span className={styles.note}>{ui('PNG · sans clé API · aucun crédit IA débité. Le réalisme dépend aussi des matériaux et détails présents dans la maquette.')}</span>
    {available === null && !error && <p role="status">{ui('Vérification du moteur serveur…')}</p>}
    {available === false && <p role="alert">{ui('Le moteur serveur n’est pas disponible sur cette installation.')}</p>}
    <button type="button" className={styles.primary} disabled={!available || blocked || preparing || active} onClick={() => void start()}>{ui(preparing ? 'Préparation et transfert de la 3D…' : active ? 'Calcul en cours sur le serveur…' : 'Calculer sur le serveur — sans IA')}</button>
    {job && <div role="status"><strong>{ui(job.phase)}</strong>{active && <progress max={100} value={job.progress || undefined} style={{ width: '100%', marginTop: 12 }} />}</div>}
    {(preparing || active) && <button type="button" className={styles.secondary} onClick={() => void cancel()}>{ui(preparing ? 'Annuler la préparation' : 'Arrêter le calcul serveur')}</button>}
    {error && <p className={styles.error} role="alert">{ui(error)}</p>}
    {jobs.some(j => j.status === 'done') && <label className={styles.field}>{ui('Mes rendus calculés')}<select value={job?.status === 'done' ? job.id : ''} onChange={e => { const selected = jobs.find(j => j.id === e.target.value); if (selected) { setJob(selected); setOpen(true); } }} disabled={active || preparing}><option value="">{ui('Choisir une image')}</option>{jobs.filter(j => j.status === 'done').map(j => <option key={j.id} value={j.id}>{new Date(j.createdAt).toLocaleString(ui.locale)} · {j.width} × {j.height}</option>)}</select></label>}
    {job?.status === 'done' && <><button type="button" className={styles.secondary} onClick={() => setOpen(true)}>{ui('Voir et télécharger mon rendu')}</button><PresentationResult open={open} onClose={() => setOpen(false)} image={{ dataUrl: `${url}?job=${job.id}&image=1&download=1`, width: job.width!, height: job.height!, metadata: { mode: 'cycles-server', calculationMs: job.calculationMs ?? 0, warning: 'Calculé sur le serveur à partir de la scène transmise. Les modifications faites ensuite dans le Studio ne figurent pas dans cette image.' } }} /></>}
  </section>;
}
