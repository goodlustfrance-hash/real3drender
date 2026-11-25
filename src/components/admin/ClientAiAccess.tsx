'use client';
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from 'react';
import { AiConnectionCheck } from '@/components/ai/AiConnectionCheck';
import { QUOTA_CAPABILITIES, QUOTA_CAPABILITY_LABELS, type QuotaCapability } from '@/lib/quota/quota-types';
import type { ClientAiPolicyRecord } from '@/lib/ai-guard/client-ai-policy';
import type { ProviderCapability } from '@/lib/ai-guard/provider-capabilities';
import styles from './ClientAiAccess.module.css';
interface View {
  policy: ClientAiPolicyRecord;
  defaults: Record<QuotaCapability, number>;
  usage: { period: string; capabilities: Record<QuotaCapability, { used: number; limit: number; remaining: number }> };
  keys: Array<{ capability: ProviderCapability; configured: boolean; provider?: string; model?: string }>;
}
const keyLabels: Partial<Record<ProviderCapability, string>> = { 'image-render': 'Rendus', 'photo-redesign': 'Photo Studio', 'plan-analysis': 'Plans', 'video-generation': 'Vidéo', 'design-suggestion': 'Imagine' };
export function ClientAiAccess({ userId }: { userId: string }) {
  const ui = useTranslations();
  const [open, setOpen] = useState(false), [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(''), [error, setError] = useState('');
  const endpoint = `/api/admin/users/${encodeURIComponent(userId)}/ai`;
  async function load(save = false) {
    setBusy(true); setError(''); setMessage('');
    try {
      const response = await fetch(endpoint, save && view ? { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ platformAllowed: view.policy.platformAllowed, personalAllowed: view.policy.personalAllowed, limits: view.policy.limits }) } : { cache: 'no-store' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || 'Impossible de charger les accès.');
      setView(payload);
      if (save) setMessage('Accès et quotas enregistrés. Les prochains appels utiliseront ces réglages.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Connexion interrompue.'); }
    finally { setBusy(false); }
  }
  function policy(field: 'platformAllowed' | 'personalAllowed', value: boolean) { setView(v => v && { ...v, policy: { ...v.policy, [field]: value } }); setMessage(''); }
  function limit(capability: QuotaCapability, value: string) {
    setView(v => { if (!v) return v; const limits = { ...v.policy.limits }; if (value === '') delete limits[capability]; else limits[capability] = Number(value); return { ...v, policy: { ...v.policy, limits } }; }); setMessage('');
  }
  return <section className={styles.panel}>
    <button type="button" className={styles.toggle} aria-expanded={open} onClick={() => { setOpen(!open); if (!open && !view) void load(); }}>{ui("IA & quotas de ce client ")}<span aria-hidden>{open ? '−' : '+'}</span></button>
    {open && <div className={styles.body}>
      <p>{ui("Autorisez les sources de clés et fixez le nombre maximal de demandes IA par mois. Les clés restent secrètes. Les modifications sont réservées au super administrateur.")}</p>
      {busy && <p role="status">{ui("Chargement…")}</p>}
      {error && <p role="alert" className="upload-error">{error}</p>}
      {view && <>
        <div className={styles.permissions}>
          <label><input type="checkbox" checked={view.policy.platformAllowed} disabled={busy} onChange={e => policy('platformAllowed', e.target.checked)} /><span><strong>{ui("Clés de l’application")}</strong><small>{ui("Le client peut générer avec vos fournisseurs et ses crédits Real3DRender.")}</small></span></label>
          <label><input type="checkbox" checked={view.policy.personalAllowed} disabled={busy} onChange={e => policy('personalAllowed', e.target.checked)} /><span><strong>{ui("Clés personnelles du client")}</strong><small>{ui("Le fournisseur facture le client. Aucun crédit Real3DRender n’est débité.")}</small></span></label>
        </div>
        <h4>{ui("Quotas mensuels · ")}{view.usage.period}</h4>
        <p>{ui("Ils couvrent les deux sources de clés. Champ vide : limite de l’application. 0 : génération bloquée pour cet atelier. Les compteurs repartent à zéro le 1er du mois, en UTC ; enregistrer ne les remet pas à zéro.")}</p>
        <div className={styles.quotas}>{QUOTA_CAPABILITIES.map(capability => <label key={capability}><span>{QUOTA_CAPABILITY_LABELS[capability]}</span><input type="number" min={0} max={100000} step={1} disabled={busy} aria-label={`Quota ${QUOTA_CAPABILITY_LABELS[capability]}`} value={view.policy.limits[capability] ?? ''} placeholder={`Hériter : ${view.defaults[capability]}`} onChange={e => limit(capability, e.target.value)} /><small>{view.usage.capabilities[capability].used}{ui(" demande(s) comptabilisée(s) ce mois-ci")}</small></label>)}</div>
        <p className={styles.note}>{ui("Le quota compte les tentatives admises, y compris si le fournisseur échoue ensuite. Ce n’est ni un solde de crédits ni une garantie de résultat.")}</p>
        <button type="button" className="button button-primary" disabled={busy} onClick={() => void load(true)}>{ui("Enregistrer les accès et quotas")}</button>
        {message && <p role="status">{message}</p>}
        {view.policy.updatedAt && <small>{ui("Dernière modification : ")}{new Date(view.policy.updatedAt).toLocaleString('fr-FR')}</small>}
        <details className={styles.keys}><summary>{ui("Contrôler les clés personnelles enregistrées")}</summary><p>{ui("Le test vérifie la connexion au fournisseur, sans générer d’image ou de vidéo et sans afficher la clé.")}</p>{view.keys.map(key => <div key={key.capability}><strong>{keyLabels[key.capability]}</strong><span>{key.configured ? key.provider : ui('Aucune clé personnelle enregistrée')}</span>{key.configured && <AiConnectionCheck choice={{ capability: key.capability, source: 'personal', provider: key.provider, model: key.model }} endpoint={`${endpoint}/check`} label={ui("Tester la clé de ce client")} />}</div>)}</details>
      </>}
    </div>}
  </section>;
}
