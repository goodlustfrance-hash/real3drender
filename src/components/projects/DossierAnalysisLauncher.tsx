"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useLocale } from '@/components/i18n/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { OperationProgress } from '@/components/ui/OperationProgress';
import type { DossierConfiguration } from '@/lib/projects/dossier-analysis-handler';
import type { DossierSelection, DossierResult } from '@/lib/projects/dossier-analysis';
import styles from './DossierAnalysisLauncher.module.css';

type Progress = { id: string; status: 'queued' | 'processing' | 'completed' | 'failed'; step: 'preparing' | 'reading' | 'saving'; errorCode?: string; progress?: { phase: 'connected' | 'receiving' | 'complete'; updatedAt: string; receivedCharacters: number }; result?: { projectId: string; counts: DossierResult['counts'] } };
type Quote = DossierSelection & { config: DossierConfiguration | null; revision: string; remaining: number; job: Progress | null };
const errors: Record<string, [string, string]> = {
  NOT_CONFIGURED: ['Connectez un fournisseur de vision dans Paramètres → Clés API, ou demandez son activation à l’administrateur.', 'Connect a vision provider in Settings → API keys, or ask your administrator to activate it.'],
  NO_FLOOR_PLAN: ['Le dossier doit contenir un plan de niveau (PDF, DWG, DXF ou image).', 'The dossier needs a floor plan (PDF, DWG, DXF or image).'],
  LEVEL_REQUIRED: ['Attribuez un niveau au plan dans les documents : RDC, étage…', 'Assign a floor to each plan in the documents.'],
  DUPLICATE_LEVEL: ['Plusieurs plans représentent le même niveau. Gardez un plan principal par niveau dans le dossier.', 'Several plans represent the same floor. Keep one main plan per floor.'],
  TOO_MANY_LEVELS: ['Ce mode accepte jusqu’à huit pages. Le dossier comporte trop de niveaux.', 'This mode supports up to eight pages. This dossier has too many floors.'],
  DOSSIER_CHANGED: ['Le dossier ou le tarif a changé. Actualisez la préparation avant de confirmer.', 'The dossier or price changed. Refresh the preparation before confirming.'],
  PLAN_SCHEMA_INVALID: ['L’IA a répondu, mais sa maquette n’a pas la forme attendue (champs manquants ou incohérents). Rien n’a été enregistré. Pour un fichier DWG, DXF ou IFC, « Créer mon bâtiment 3D » lit directement la géométrie exacte du fichier.', 'The AI answered, but its model does not have the expected shape. Nothing was saved. For a DWG, DXF or IFC file, “Create my 3D building” reads the exact geometry directly.'],
  DOSSIER_NO_GEOMETRY: ['L’IA n’a pas pu établir les murs du bâtiment (échelle ou tracé indéterminés) et n’a rien proposé. Aucune proposition n’a été enregistrée. Pour un fichier DWG, DXF ou IFC, « Créer mon bâtiment 3D » lit directement la géométrie exacte du fichier, sans IA.', 'The AI could not establish the building walls (undetermined scale or outline) and proposed nothing. No proposal was saved. For a DWG, DXF or IFC file, “Create my 3D building” reads the file’s exact geometry directly, without AI.'],
  DOSSIER_NO_OPENINGS: ['L’IA a proposé des murs mais aucune porte ni fenêtre : la proposition a été refusée et rien n’a été enregistré. Pour un fichier DWG, DXF ou IFC, « Créer mon bâtiment 3D » lit directement la géométrie exacte du fichier, sans IA.', 'The AI did not provide a building with usable openings. No proposal was saved.'],
  DOSSIER_OPENINGS_NOT_RENDERABLE: ['Les dimensions ou les murs hôtes des ouvertures sont incohérents. La proposition a été refusée.', 'Opening dimensions or host walls are inconsistent. The proposal was rejected.'],
  DOSSIER_INTERRUPTED: ['Le serveur a redémarré pendant l’analyse. Aucun nouvel appel n’a été lancé automatiquement.', 'The server restarted during analysis. No new call was made automatically.'],
  ANALYSIS_PROVIDER_TIMEOUT: ['La lecture a dépassé le délai de 15 minutes. Aucun modèle complet n’a été reçu. Votre dossier est conservé ; aucun nouvel appel payant n’est lancé automatiquement.', 'Reading exceeded the 15-minute limit. No complete model was received. Your dossier is preserved; no paid call is retried automatically.'],
  ANALYSIS_PROVIDER_NETWORK_ERROR: ['La connexion au fournisseur IA a échoué. Votre dossier est conservé. Réessayez après avoir vérifié la disponibilité du service.', 'The connection to the AI provider failed. Your dossier is preserved. Check service availability before retrying.'],
  ANALYSIS_PROVIDER_TRUNCATED: ['La réponse IA a atteint sa limite avant de terminer la maquette. Aucun bâtiment incomplet n’a été enregistré.', 'The AI response reached its limit before finishing the model. No incomplete building was saved.'],
  ANALYSIS_PROVIDER_STREAM_INCOMPLETE: ['Le fournisseur a interrompu la réponse avant la fin. Aucun bâtiment incomplet n’a été enregistré.', 'The provider disconnected before completing the response. No incomplete building was saved.'],
  ANALYSIS_PROVIDER_STREAM_ERROR: ['Le fournisseur a signalé une erreur pendant la lecture. Votre dossier est conservé ; aucune relance automatique.', 'The provider reported an error while reading. Your dossier is preserved; there is no automatic retry.'],
  ANALYSIS_PROVIDER_FAILED_401: ['Le fournisseur a refusé la clé API. Vérifiez sa configuration dans Paramètres.', 'The provider rejected the API key. Check its configuration in Settings.'],
  ANALYSIS_PROVIDER_FAILED_402: ['Le compte du fournisseur IA n’a plus de crédits. Vérifiez le solde du fournisseur avant de réessayer.', 'The AI provider account has insufficient credit. Check its balance before retrying.'],
  ANALYSIS_PROVIDER_FAILED_429: ['Le fournisseur est temporairement saturé ou son quota est atteint. Attendez avant de lancer une nouvelle analyse.', 'The provider is busy or its quota has been reached. Wait before starting another analysis.'],
  ANALYSIS_PROVIDER_INVALID_JSON: ['La réponse IA ne contient pas une maquette exploitable. Votre dossier est conservé.', 'The AI response does not contain a usable model. Your dossier is preserved.'],
  ANALYSIS_PROVIDER_REFUSED: ['Le fournisseur a refusé cette lecture. Aucun modèle n’a été créé.', 'The provider declined this analysis. No model was created.'],
  CREDITS_INSUFFICIENT: ['Votre solde de crédits est insuffisant pour cette analyse.', 'Your credit balance is too low for this analysis.'],
  QUOTA_REACHED: ['Votre quota mensuel d’analyses est atteint.', 'Your monthly analysis allowance has been reached.'],
  BUSY: ['Une analyse est déjà en cours. Patientez avant de réessayer.', 'An analysis is already running. Please wait before trying again.'],
  DOSSIER_FILE_MISSING: ['Un document source du dossier est introuvable ou illisible. Vérifiez les documents.', 'A source document is missing or unreadable. Check the documents.'],
};

export function DossierAnalysisLauncher({ projectId, disabled = false }: { projectId: string; disabled?: boolean }) {
  const english = useLocale() === 'en';
  const t = (fr: string, en: string) => english ? en : fr;
  const [quote, setQuote] = useState<Quote | null>(null);
  const [job, setJob] = useState<Progress | null>(null);
  const [opened, setOpened] = useState(false);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef('');
  const endpoint = `/api/projects/${encodeURIComponent(projectId)}/dossier-analysis`;
  const running = job?.status === 'queued' || job?.status === 'processing';
  const explain = (code: string) => errors[code]?.[english ? 1 : 0] ?? t('L’analyse n’a pas abouti. Votre dossier est conservé. La référence ci-dessous permet de retrouver cet échec ; aucune nouvelle analyse n’est lancée automatiquement.', 'Analysis could not finish. Your dossier is preserved. The reference below identifies this failure; no new analysis starts automatically.');

  useEffect(() => {
    const abort = new AbortController();
    // Read-only recovery: mounting or refreshing this panel never starts a paid call.
    void fetch(endpoint, { cache: 'no-store', signal: abort.signal }).then(async response => {
      if (!response.ok) return;
      const data: Quote = await response.json();
      if (abort.signal.aborted) return;
      setJob(current => current ?? data.job);
      if (data.job) { setQuote(data); setOpened(true); }
    }).catch(() => undefined).finally(() => { if (!abort.signal.aborted) setReady(true); });
    return () => abort.abort();
  }, [endpoint]);

  useEffect(() => {
    if (!running || !job) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const response = await fetch(`${endpoint}?job=${encodeURIComponent(job.id)}`, { cache: 'no-store', signal: abort.signal });
        if (!response.ok) throw new Error('POLL');
        const data = await response.json();
        if (!abort.signal.aborted) { setJob(data.job); setError(''); }
      } catch { if (!abort.signal.aborted) setError('POLL'); }
      if (!abort.signal.aborted) timer = setTimeout(poll, 2500);
    };
    timer = setTimeout(poll, 1000);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [endpoint, job?.id, running]); // eslint-disable-line react-hooks/exhaustive-deps

  async function prepare() {
    setOpened(true); setLoading(true); setError(''); setConsent(false);
    requestId.current = crypto.randomUUID();
    try {
      const response = await fetch(endpoint, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setQuote(data); setJob(data.job?.status === 'queued' || data.job?.status === 'processing' ? data.job : null);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'FAILED'); }
    finally { setLoading(false); }
  }
  async function start() {
    if (!quote || !consent || loading || running) return;
    setLoading(true); setError('');
    try {
      const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirmed: true, revision: quote.revision, requestId: requestId.current }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setJob(data.job); setConsent(false);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'FAILED'); }
    finally { setLoading(false); }
  }
  const blocked = quote?.reason ?? (quote && !quote.config ? 'NOT_CONFIGURED' : quote && quote.remaining < 1 ? 'QUOTA_REACHED' : null);
  const config = quote?.config;
  const cost = !config ? '' : config.personalKey
    ? t('Votre clé API • facturation par votre fournisseur, montant variable. Aucun crédit Real3DRender.', 'Your API key • variable provider billing. No Real3DRender credits.')
    : config.price.kind === 'exact' ? `${config.price.credits} ${t('crédits Real3DRender', 'Real3DRender credits')}`
    : config.price.kind === 'range' ? `${config.price.min}–${config.price.max} ${t('crédits Real3DRender', 'Real3DRender credits')}`
    : t('Tarif en crédits non configuré : aucun débit Real3DRender. Le fournisseur facture le compte de la plateforme.', 'Credit price not configured: no Real3DRender deduction. The provider bills the platform account.');

  return <section className={styles.card} data-testid="dossier-analysis">
    <span className={styles.eyebrow}>{t('Une autre lecture de votre projet', 'A fresh reading of your project')}</span>
    <h3>{t('Vos plans réunis en une maquette.', 'Your plans, one editable model.')}</h3>
    <p>{t('Croisez les plans, façades, coupes et menuiseries avec une IA de vision. Retrouvez les portes, fenêtres et différences de hauteur dans une nouvelle proposition 3D.', 'Cross-reference plans, elevations, sections and joinery schedules with vision AI. Recover doors, windows and height differences in a new 3D proposal.')}</p>
    {!opened && <Button type="button" disabled={!ready || disabled} onClick={() => void prepare()}>{t('Préparer l’analyse IA du dossier', 'Prepare dossier AI analysis')} <span aria-hidden>↗</span></Button>}
    {opened && <>
      {/* ON VOIT QU'IL TRAVAILLE : même bloc de progression que la vérification et la reconstruction
          — chronomètre, étape réellement en cours, et ce que le fournisseur est en train de faire. */}
      {loading && <OperationProgress label="Préparation de l'analyse IA" steps={[]} note="Sélection des pages du dossier et calcul du tarif. Aucun appel payant à cette étape." />}
      {running && <OperationProgress
        label={job.step === 'preparing' ? "Préparation des pages" : job.step === 'reading' ? "Lecture croisée par l'IA" : "Vérification de la 3D"}
        steps={["Préparation des pages", "Lecture croisée par l'IA", "Vérification de la 3D"]}
        activeStep={job.step === 'preparing' ? 0 : job.step === 'reading' ? 1 : 2}
        note={`${job.progress ? (job.progress.phase === 'connected' ? t('Le fournisseur est connecté et prépare sa réponse.', 'The provider is connected and preparing its response.') : job.progress.phase === 'receiving' ? t('La maquette est en cours de réception.', 'The model is being received.') : t('Réponse reçue. Contrôle des murs et des ouvertures.', 'Response received. Checking walls and openings.')) + ' ' : ''}${t('La lecture peut durer jusqu’à 15 minutes. Vous pouvez quitter cette page et retrouver le suivi en revenant.', 'Reading can take up to 15 minutes. You can leave this page and return to follow progress.')}`}
      />}
      {!running && job?.status === 'completed' && job.result && <div role="status" className={styles.result}>
        <strong>{t('Votre proposition est prête', 'Your proposal is ready')}</strong>
        <p>{job.result.counts.walls} {t('murs', 'walls')} · {job.result.counts.doors} {t('portes', 'doors')} · {job.result.counts.windows} {t('fenêtres', 'windows')}</p>
        <p>{job.result.counts.cuts} {t('ouvertures découpées en 3D', 'openings cut into the 3D walls')}{job.result.counts.unresolved > 0 && ` · ${job.result.counts.unresolved} ${t('à compléter', 'to complete')}`}</p>
        <p>{t('Comparez les dimensions et les ouvertures au PDF avant utilisation. Les contrôles de géométrie ne certifient pas la fidélité au plan.', 'Compare dimensions and openings with the PDF before use. Geometry checks do not certify fidelity to the plan.')}</p>
        <Link className="button button-primary" href={`/projets/${job.result.projectId}`}>{t('Ouvrir la proposition éditable', 'Open editable proposal')} ↗</Link>
      </div>}
      {job?.status === 'failed' && <div role="alert" className={styles.notice}><p>{explain(job.errorCode ?? '')}</p><small>{t('Référence', 'Reference')} : {job.id} · {job.errorCode}</small></div>}
      {!running && !job && quote && <>
        <details className={styles.pages}><summary>{quote.pages.length} {t('pages sélectionnées', 'selected pages')}{quote.omitted > 0 ? ` · ${quote.omitted} ${t('non envoyées', 'not sent')}` : ''}</summary><ol>{quote.pages.map(page => <li key={page.documentId}><b>{page.kind === 'cad' ? t('Plan CAO', 'CAD drawing') : page.kind === 'image' ? 'Image' : `p. ${page.page}`}</b> {page.label}</li>)}</ol></details>
        {blocked ? <p className={styles.notice}>{explain(blocked)}</p> : <>
          <div className={styles.price}><strong>{config?.model}</strong><p>{cost}</p><small>{t('1 analyse sur votre quota mensuel dès l’appel IA, même en cas d’échec. Les crédits réservés sont restitués si aucun modèle n’est livré.', '1 monthly analysis is used when the AI call starts, even if it fails. Reserved credits are returned if no model is delivered.')}</small></div>
          <p>{t('Une nouvelle proposition sera créée. L’aménagement extérieur n’est pas repris dans ce mode. La géométrie reste à vérifier avec le PDF.', 'A new proposal will be created. Site landscaping is not included in this mode. Geometry must still be checked against the PDF.')}</p>
          <label className={styles.consent}><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} disabled={loading || disabled} /><span>{t('J’autorise l’envoi de ces pages au fournisseur IA et j’accepte les conditions de coût affichées.', 'I authorize sending these pages to the AI provider and accept the displayed billing terms.')}</span></label>
          <Button type="button" onClick={() => void start()} disabled={!consent || disabled || loading}>{t('Créer ma proposition 3D', 'Create my 3D proposal')} ↗</Button>
        </>}
      </>}
      {error && <p role="alert" className={styles.notice}>{error === 'POLL' ? t('Suivi momentanément indisponible. L’analyse continue côté serveur.', 'Tracking is temporarily unavailable. Analysis continues on the server.') : explain(error)}</p>}
      {!running && <div className={styles.actions}>
        <button type="button" onClick={() => void prepare()} disabled={loading || disabled}>{job ? t('Préparer une nouvelle analyse', 'Prepare another analysis') : t('Actualiser la préparation', 'Refresh preparation')}</button>
        {blocked === 'NOT_CONFIGURED' && <Link href="/parametres">{t('Paramètres IA', 'AI settings')} ↗</Link>}
      </div>}
    </>}
  </section>;
}
