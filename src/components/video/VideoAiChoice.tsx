'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useMemo, useState } from 'react';
import { usableVideoModels, type VideoAiSelection, type VideoModel } from '@/lib/video/video-models';
import type { VideoModelsPayload } from '@/lib/video/video-model-handler';
import { AiConnectionCheck } from '@/components/ai/AiConnectionCheck';
import { groupVideoModels } from '@/lib/video/video-model-groups';
import styles from './VideoWorkspace.module.css';

export interface VideoChoiceStatus {
  problem: string | null;
  model?: VideoModel;
  compatible: VideoModel[];
  alternatives: Array<{ label: string; selection: VideoAiSelection }>;
}
export function VideoAiChoice({ projectId, value, onChange, onStatus, refreshKey, hasEnd }: {
  projectId: string; value: VideoAiSelection; onChange: (value: VideoAiSelection) => void;
  onStatus: (status: VideoChoiceStatus) => void; refreshKey: string; hasEnd: boolean;
}) {
  const ui = useTranslations();
  const [attempt, setAttempt] = useState(0);
  const [search,setSearch]=useState('');
  const [state, setState] = useState<{ key: string; data?: VideoModelsPayload; error?: string } | null>(null);
  const key = `${projectId}:${value.provider}:${refreshKey}:${attempt}`;
  const current = state?.key === key ? state : null, data = current?.data;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/projects/${projectId}/videos/models?provider=${value.provider}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(45_000)]) })
      .then(async response => {
        const payload = await response.json();
        if (!response.ok) throw Error(payload.error || 'Catalogue indisponible. Réessayez.');
        return payload as VideoModelsPayload;
      })
      .then(payload => { if (!controller.signal.aborted) setState({ key, data: payload }); })
      .catch(error => { if (!controller.signal.aborted) setState({ key, error: error instanceof Error ? error.message : 'Catalogue indisponible.' }); });
    return () => controller.abort();
  }, [key, projectId, value.provider]);
  // A key saved in another tab must be recognised on returning, without reloading the images.
  useEffect(() => {
    const refresh = () => setAttempt(n => n + 1);
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);
  const models = useMemo(() => usableVideoModels(data?.models ?? []), [data]);
  const compatible = useMemo(() => usableVideoModels(models, hasEnd), [models, hasEnd]);
  const provider = data?.providers.find(p => p.id === value.provider);
  const available = provider?.[value.source];
  const model = models.find(m => m.id === value.model);
  const groups=useMemo(()=>groupVideoModels(models,search),[models,search]);
  const visible=groups.flatMap(group=>group.models);
  useEffect(() => {
    if (!data || value.model) return;
    const recommended = compatible.find(m => (data.evidence[m.id]?.successes ?? 0) > 0)
      || compatible.find(m => m.id === 'bytedance/seedance-1-5-pro') || compatible[0];
    if (recommended) onChange({ ...value, model: recommended.id });
  }, [data, compatible, value, onChange]);
  const problem = current?.error ?? (!data ? 'Vérification des modèles et des clés…'
    : !available ? (value.source === 'personal'
      ? `Votre compte n’a pas de clé personnelle ${provider?.name ?? value.provider} utilisable pour la vidéo. Ajoutez-la dans Paramètres → IA → Vidéo, ou choisissez une clé disponible ci-dessous.`
      : `La clé de l’application pour ${provider?.name ?? value.provider} n’est pas disponible pour la vidéo. L’administrateur peut la configurer dans Fournisseurs IA → Vidéo ; vous pouvez aussi choisir votre clé personnelle.`)
    : !model ? 'Choisissez un modèle vidéo compatible.' : null);
  const choiceStatus = useMemo<VideoChoiceStatus>(() => ({
    problem, model, compatible,
    alternatives: data && !available ? data.providers.flatMap(p => (['credits', 'personal'] as const)
      .filter(source => p[source])
      .map(source => ({ label: `${p.name} · ${source === 'personal' ? 'ma clé personnelle' : 'crédits Real3DRender'}`, selection: { provider: p.id, source, model: p.id === value.provider ? value.model : '' } }))) : [],
  }), [problem, model, compatible, data, available, value.provider, value.model]);
  useEffect(() => { onStatus(choiceStatus); }, [choiceStatus, onStatus]);
  const evidence = data?.evidence[value.model];
  return <section className={styles.aiChoice} aria-label={ui("Choisir l’IA vidéo")}>
    <h3>{ui("Votre IA vidéo")}</h3>
    <p>{ui("OpenRouter et fal.ai donnent accès à plusieurs IA. Choisissez la clé à utiliser, puis le modèle. Consulter la liste ne lance aucune génération.")}</p>
    <div className="catalog-filters">{(['credits', 'personal'] as const).map(source => <button key={source} type="button" aria-pressed={value.source === source} className={`catalog-filter${value.source === source ? ' is-active' : ''}`} onClick={() => onChange({ ...value, source })}>{ui(source === 'personal' ? 'Ma clé API' : 'Crédits Real3DRender')}</button>)}</div>
    <p>{ui(value.source === 'personal' ? 'Votre fournisseur facture votre compte personnel. Cette clé reste réservée à votre compte, même si vous êtes administrateur.' : 'La clé de l’application est gérée par l’administrateur. Le tarif en crédits est indiqué avant confirmation.')}</p>
    <div className="catalog-filters">{(data?.providers ?? [{ id: 'openrouter' as const, name: 'OpenRouter', credits: false, personal: false }, { id: 'fal' as const, name: 'fal.ai', credits: false, personal: false }]).map(p => <button key={p.id} type="button" aria-pressed={value.provider === p.id} className={`catalog-filter${value.provider === p.id ? ' is-active' : ''}`} onClick={() => onChange({ ...value, provider: p.id, model: '' })}>{p.name}{data ? p[value.source] ? ui(' · clé disponible') : ui(' · clé absente') : ''}</button>)}</div>
    <label>{ui("Rechercher une IA vidéo")}<input type="search" aria-label={ui("Rechercher une IA vidéo")} placeholder="Grok, Kling, Veo, Seedance…" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    <label>{ui("Modèle vidéo")}<select aria-label={ui("Modèle vidéo")} value={value.model} onChange={e => onChange({ ...value, model: e.target.value })}>
      <option value="">{ui("Choisir une IA")}</option>
      {value.model && !model && <option value={value.model} disabled>{value.model}{ui(" · indisponible")}</option>}
      {model&&!visible.some(m=>m.id===model.id)&&<option value={model.id}>{model.name}{ui(" · sélection actuelle")}</option>}
      {groups.map(group=><optgroup key={group.name} label={group.name}>{group.models.map(m => <option key={m.id} value={m.id} disabled={!compatible.some(c => c.id === m.id)}>{m.name} · {ui(m.lastFrame ? 'Départ + fin' : 'Départ seul')}{ui(!hasEnd && m.requiresLastFrame ? ' · image de fin obligatoire' : '')}{ui(data?.evidence[m.id]?.successes ? ' · déjà réussi ici' : '')}</option>)}</optgroup>)}
    </select></label>
    {data&&search&&<p role="status">{visible.length}{ui(" résultat(s). ")}{visible.length===0&&ui('Essayez un autre nom ou changez de fournisseur.')}</p>}
    {data && <p>{compatible.length}{ui(" modèle(s) compatible(s) avec ")}{ui(hasEnd ? 'vos deux images' : 'une image de départ')}{ui(". Les autres restent visibles mais ne peuvent pas être choisis pour ces images.")}</p>}
    {model && <div className={styles.modelStatus}><strong>{ui(evidence?.successes ? 'Une vidéo a déjà été enregistrée avec ce modèle dans ce projet.' : 'Compatible selon le fournisseur · pas encore réussi dans ce projet.')}</strong><p>{ui(model.lastFrame ? 'Accepte une image de départ et une image de fin.' : 'Accepte une image de départ uniquement.')}{ui(" Durées : ")}{model.durations.join(', ')} s.</p>{!!evidence?.failures && <p>{evidence.failures}{ui(" tentative(s) en échec dans ce projet")}{evidence.lastFailure ? ui(' · dernière le {0}', new Date(evidence.lastFailure).toLocaleDateString(ui.formatLocale)) : ''}{ui(". La cause peut dépendre de la clé, du solde ou du fournisseur.")}</p>}<small>{ui("Une clé enregistrée et un modèle compatible ne garantissent pas le solde ni l’accès chez le fournisseur. Aucun autre modèle ne sera appelé en cas d’échec.")}</small></div>}
    {problem && <p role="status">{ui(problem)}</p>}
    <AiConnectionCheck choice={{capability:"video-generation",...value,model:value.model||undefined}} />
    <div className={styles.modelLinks}><button type="button" onClick={() => setAttempt(n => n + 1)}>{ui("Actualiser la liste et les clés")}</button><a href="/parametres?tab=ia#api-key-video-generation" target="_blank" rel="noreferrer">{ui("Configurer ma clé vidéo ↗")}</a></div>
    <details><summary>{ui("Retrouver les IA des autres ateliers")}</summary><p>{ui("Ce catalogue vidéo est partagé par Plan Studio, Photo Studio, Produit → Pièce, l’atelier d’objets et les mockups. Une même clé OpenRouter ou fal.ai peut servir dans ces ateliers ; le modèle doit savoir générer une vidéo.")}</p><p>{ui("Recherchez Grok, Kling, Veo, Seedance ou une autre famille dans la liste. Les modèles image seuls, comme GPT Image ou Gemini Image, ne peuvent pas produire une vidéo. Claude produit du texte. Les variantes « Départ seul » ne peuvent pas utiliser votre image de fin.")}</p><p>{ui("La clé doit venir de la passerelle choisie ; une clé xAI directe ne remplace pas une clé OpenRouter ou fal.ai.")}</p></details>
    {data && data.models.length > models.length && <details><summary>{data.models.length - models.length}{ui(" modèles écartés de ce parcours")}</summary><ul>{data.models.filter(m => !models.some(v => v.id === m.id)).map(m => <li key={m.id}>{m.name} : {m.unavailableReason || (!m.firstFrame ? ui('ne prend pas d’image de départ') : ui('durées ou formats non confirmés'))}.</li>)}</ul></details>}
  </section>;
}
