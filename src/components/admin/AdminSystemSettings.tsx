"use client";
import styles from "./AdminSystemSettings.module.css";
import Link from "next/link";
import { AiConnectionCheck } from "@/components/ai/AiConnectionCheck";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useCallback, useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import type { CapabilityConfigView, CreditPriceView, QuotaConfigView } from "@/lib/admin/platform-settings-handler";
import type { EnvOnlySetting } from "@/lib/admin/platform-settings";
import type { CompatibleModel } from "@/lib/ai-guard/provider-catalog";

export interface SystemSettingsPayload {
  capabilities: CapabilityConfigView[];
  quotas: QuotaConfigView[];
  quotaBounds: { min: number; max: number };
  creditPrices: CreditPriceView[];
  creditPriceBounds: { min: number; max: number };
  envOnly: EnvOnlySetting[];
}

const SOURCE_LABELS: Record<CapabilityConfigView["source"], string> = {
  admin: "Clé enregistrée ici",
  env: "Clé du serveur de l’application",
  none: "Aucune",
};

const dateFormatter = (locale: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

async function putSettings(body: unknown): Promise<string | null> {
  const response = await fetch("/api/admin/platform-settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (response.ok) return null;
  const payload = await response.json().catch(() => null) as { error?: string } | null;
  return payload?.error ?? "Enregistrement impossible.";
}

/** Une capacité = une ligne dépliable : Capacité → Source plateforme → Provider → Modèle → Statut →
 *  Modifier. Le formulaire de modification n'apparaît qu'au clic sur « Modifier » — la liste reste
 *  lisible d'un coup d'œil, y compris à 390 px. */
function CapabilityRow({ view, onChanged }: { view: CapabilityConfigView; onChanged: () => Promise<void> }) {
  const ui = useTranslations();

  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState(view.provider ?? view.providers[0]?.id ?? "");
  const [apiKey, setApiKey] = useState("");
  // Base URL et nom d'un fournisseur compatible API OpenAI (ticket « PROVIDERS IA OUVERTS ») :
  // affichés seulement quand le fournisseur choisi en a besoin, d'après le catalogue serveur.
  const [baseUrl, setBaseUrl] = useState(view.baseUrl ?? "");
  const [label, setLabel] = useState(view.providerLabel ?? "");
  const compatibleInfo = view.openAiCompatible.find((entry) => entry.id === provider) ?? null;
  const [model, setModel] = useState(view.modelOverride ?? "");
  const [models, setModels] = useState<CompatibleModel[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Les modèles proposés viennent du fournisseur lui-même (catalogue public ou son API), rechargés
  // à chaque changement de fournisseur : jamais la liste d'un autre fournisseur sous une étiquette
  // qui n'est pas la sienne. Une liste vide n'est pas masquée — c'est une information réelle.
  useEffect(() => {
    if (!open || !provider) return;
    let cancelled = false;
    void fetch(`/api/admin/platform-settings?models=${encodeURIComponent(provider)}&modelsCapability=${encodeURIComponent(view.capability)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { models?: CompatibleModel[] } | null) => { if (!cancelled) setModels(payload?.models ?? []); })
      .catch(() => { if (!cancelled) setModels([]); });
    return () => { cancelled = true; };
  }, [open, provider, view.capability]);

  async function run(action: () => Promise<string | null>, success: string) {
    setBusy(true); setError(""); setNotice(""); setTestResult(null);
    try {
      const failure = await action();
      if (failure) { setError(failure); return; }
      setNotice(success);
      await onChanged();
    } catch { setError("Connexion interrompue. Vos réglages n’ont pas pu être confirmés. Réessayez."); }
    finally { setBusy(false); }
  }

  const saveModel = () => run(async () => {
    const trimmed = model.trim();
    return trimmed.length === 0
      ? putSettings({ clearModel: view.capability })
      : putSettings({ capabilities: { [view.capability]: { model: trimmed } }, detail: `modèle ${trimmed} (${view.label})` });
  }, "Modèle enregistré.");

  const toggleEnabled = () => run(
    () => putSettings({ capabilities: { [view.capability]: { enabled: !view.enabled } }, detail: `${view.enabled ? "désactivation" : "activation"} de ${view.label}` }),
    view.enabled ? "Capacité désactivée." : "Capacité activée.",
  );

  const saveKey = () => run(async () => {
    if (!apiKey.trim()) return "Renseignez la clé API du fournisseur choisi.";
    const response = await fetch(`/api/admin/providers/${view.capability}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scope: "platform", provider, apiKey, ...(model.trim() ? { model: model.trim() } : {}), ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}), ...(label.trim() ? { label: label.trim() } : {}) }) });
    if (response.ok) { setApiKey(""); return null; }
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    return payload?.error ?? "Impossible d'enregistrer cette clé.";
  }, "Fournisseur et clé enregistrés.");

  const removeKey = () => run(async () => {
    const response = await fetch(`/api/admin/providers/${view.capability}?scope=platform`, { method: "DELETE" });
    return response.ok ? null : "Impossible de supprimer cette clé.";
  }, "Clé supprimée.");

  async function testConnection() {
    if (!apiKey.trim()) { setError("Saisissez une clé à tester : une clé déjà enregistrée n'est jamais relue en clair, même par le serveur qui la déchiffre au moment de l'appel."); return; }
    setBusy(true); setError(""); setNotice(""); setTestResult(null);
    try {
      const response = await fetch("/api/admin/providers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, apiKey }) });
      setTestResult(await response.json().catch(() => ({ ok: false, message: "Test impossible." })));
    } catch { setTestResult({ ok: false, message: "Test impossible." }); }
    finally { setBusy(false); }
  }

  return <Card className="capability-card" data-capability={view.capability}>
    <div className="capability-summary">
      <div className="capability-identity">
        <h3>{ui(view.label)}</h3>
        <p>{ui("Source plateforme : ")}{ui(SOURCE_LABELS[view.source])}{ui(view.maskedKey ? ` · ${view.maskedKey}` : "")}{ui(view.updatedAt ? ` · ${dateFormatter(ui.formatLocale).format(new Date(view.updatedAt))}` : "")}</p>
      </div>
      <dl className="capability-facts">
        <div><dt>{ui("Fournisseur")}</dt><dd data-field="provider">{ui(view.provider ?? (view.source === "env" ? "défini par .env" : "—"))}</dd></div>
        <div><dt>{ui("Modèle")}</dt><dd data-field="model">{ui(view.effectiveModel ?? "—")}{ui(view.modelOverride ? " (surchargé)" : "")}</dd></div>
        <div><dt>{ui("Statut")}</dt><dd><span className={`badge ${!view.enabled ? "badge-neutral" : view.configured ? "badge-green" : "badge-neutral"}`} data-field="status">{ui(!view.enabled ? "Désactivé" : view.configured ? "Actif" : "Non configuré")}</span></dd></div>
      </dl>
      <Button type="button" variant="secondary" onClick={() => setOpen(!open)} data-action="edit" aria-expanded={open}>{ui(open ? "Fermer" : "Modifier")}</Button>
    </div>

    {open && <div className="capability-editor">
      <label className="capability-field">
        <span>{ui("Fournisseur")}</span>
        <select value={provider} onChange={(event) => { setProvider(event.target.value); setModel(""); setApiKey(""); setModels([]); }} disabled={busy || view.providers.length === 0} data-field="provider-select">
          {view.providers.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
        </select>
      </label>

      <label className="capability-field">
        <span>{ui("Modèle par défaut")}</span>
        {models.length > 0
          ? <select value={model} onChange={(event) => setModel(event.target.value)} disabled={busy} data-field="model-select">
              <option value="">{ui("Défaut du code")}{ui(view.effectiveModel ? ` — ${view.effectiveModel}` : "")}</option>
              {models.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          : <input type="text" autoComplete="off" spellCheck={false} value={model} onChange={(event) => setModel(event.target.value)} disabled={busy} data-field="model-input" placeholder={ui(view.effectiveModel ?? "identifiant du modèle chez le fournisseur")} />}
      </label>
      <p className="capability-hint">{ui("Ce champ attend un identifiant de modèle, pas votre adresse e-mail ni votre clé API. La clé se saisit dans le champ sécurisé ci-dessous.")}</p>
      <p className="capability-hint">{ui(models.length > 0
        ? "Liste fournie par le fournisseur lui-même — aucun modèle n'est inventé ici. Laisser « Défaut du code » retire la surcharge."
        : "Ce fournisseur ne publie pas de catalogue de modèles interrogeable (ou aucune clé n'est encore enregistrée) : saisissez l'identifiant exact du modèle chez lui. Un champ vide retire la surcharge.")}</p>
      <div className="capability-actions">
        <Button type="button" onClick={saveModel} disabled={busy} data-action="save-model">{ui("Enregistrer le modèle")}</Button>
        <Button type="button" variant="quiet" onClick={toggleEnabled} disabled={busy} data-action="toggle-enabled">{ui(view.enabled ? "Désactiver la capacité" : "Activer la capacité")}</Button>
      </div>

      {compatibleInfo && <>
        {compatibleInfo.requiresLabel && <label className="capability-field">
          <span>{ui("Nom du fournisseur")}</span>
          <input type="text" value={label} onChange={(event) => setLabel(event.target.value)} disabled={busy} data-field="provider-label" placeholder={ui("Mon endpoint interne")} maxLength={60} />
        </label>}
        <label className="capability-field">
          <span>{ui("Base URL")}{ui(compatibleInfo.requiresBaseUrl ? "" : " (facultatif)")}</span>
          <input type="text" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} disabled={busy} data-field="base-url" placeholder={ui(compatibleInfo.defaultBaseUrl || "https://api.exemple.com/v1")} spellCheck={false} />
        </label>
        <p className="capability-hint">{ui("HTTPS obligatoire, adresses internes refusées. ")}{ui(compatibleInfo.defaultBaseUrl ? ui("Vide = {0}.", compatibleInfo.defaultBaseUrl) : "Cette passerelle exige sa propre base URL.")}</p>
      </>}

      {view.capability!=="email"&&<AiConnectionCheck choice={{capability:view.capability,source:"credits",provider:view.provider||undefined,model:view.effectiveModel||undefined}} label={ui("Tester la clé active de l’application")} />}
      <div className="capability-secret">
        <span className="capability-secret-label">{ui("Clé API — ")}{ui(view.maskedKey ? ui("enregistrée ({0})", view.maskedKey) : view.source === "env" && view.configured ? "fournie par le serveur" : "non enregistrée")}</span>
        <p className="capability-hint">{ui("Une clé enregistrée n'est jamais réaffichée. Changer de provider suppose d'enregistrer la clé de ce provider : un provider sans sa clé ne serait qu'un réglage décoratif.")}</p>
        <div className="capability-actions">
          <input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={ui("Nouvelle clé API…")} autoComplete="off" disabled={busy} data-field="api-key" />
          <Button type="button" variant="secondary" onClick={testConnection} disabled={busy} data-action="test-key">{ui("Tester")}</Button>
          <Button type="button" onClick={saveKey} disabled={busy} data-action="save-key">{ui("Remplacer")}</Button>
          {view.source === "admin" && <Button type="button" variant="quiet" onClick={removeKey} disabled={busy} data-action="delete-key">{ui("Supprimer")}</Button>}
        </div>
      </div>

      {testResult && <p className={testResult.ok ? "provider-test-ok" : "upload-error"} data-field="test-result">{ui(testResult.message)}</p>}
      {notice && <p className="provider-test-ok" data-field="notice">{ui(notice)}</p>}
      {error && <p className="upload-error" data-field="error">{ui(error)}</p>}
    </div>}
  </Card>;
}

function QuotaRow({ view, bounds, onChanged }: { view: QuotaConfigView; bounds: { min: number; max: number }; onChanged: () => Promise<void> }) {
  const ui = useTranslations();

  const [value, setValue] = useState(String(view.limit));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save() {
    const limit = Number(value);
    if (!Number.isFinite(limit) || limit < bounds.min || limit > bounds.max) { setError(`Entre ${bounds.min} et ${bounds.max}.`); return; }
    setBusy(true); setError(""); setNotice("");
    const failure = await putSettings({ quotas: { [view.capability]: Math.round(limit) }, detail: `quota ${view.label} = ${Math.round(limit)}/mois` });
    setBusy(false);
    if (failure) { setError(failure); return; }
    setNotice("Quota enregistré.");
    await onChanged();
  }

  return <Card className="setting-row" data-quota={view.capability}>
    <div>
      <h3>{ui(view.label)}</h3>
      <p>{ui("Appels autorisés par utilisateur et par mois. Défaut : ")}{view.defaultLimit}.{ui(view.overridden ? " Valeur personnalisée active." : "")} {error && <span className="upload-error">{ui(error)}</span>}{notice && <span className="provider-test-ok">{ui(notice)}</span>}</p>
    </div>
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <input type="number" min={bounds.min} max={bounds.max} value={value} onChange={(event) => setValue(event.target.value)} disabled={busy} data-field="quota-input" style={{ width: 96 }} />
      <Button type="button" onClick={save} disabled={busy} data-action="save-quota">{ui("Enregistrer")}</Button>
    </div>
  </Card>;
}

/** Prix en CRÉDITS d'une capacité (ticket « CRÉDITS + ESTIMATION DU COÛT IA »). Tant qu'aucun prix
 *  n'est enregistré, l'utilisateur voit « Coût non disponible » et RIEN n'est débité : c'est
 *  exactement ce que demande le ticket (« ne jamais inventer des prix »). Un prix par modèle peut
 *  être ajouté quand plusieurs modèles servent la même capacité à des coûts différents ; c'est
 *  alors le modèle qui a répondu qui décide du débit. */
function CreditPriceRow({ view, bounds, onChanged }: { view: CreditPriceView; bounds: { min: number; max: number }; onChanged: () => Promise<void> }) {
  const ui = useTranslations();

  const [value, setValue] = useState(view.credits === null ? "" : String(view.credits));
  const [model, setModel] = useState("");
  const [modelValue, setModelValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function save(models?: Array<{ model: string; credits: number }>) {
    const credits = value.trim() === "" ? null : Number(value);
    if (credits !== null && (!Number.isFinite(credits) || credits < bounds.min || credits > bounds.max)) { setError(`Entre ${bounds.min} et ${bounds.max}.`); return; }
    setBusy(true); setError(""); setNotice("");
    const nextModels = models ?? view.models;
    const failure = await putSettings({
      creditPrices: { [view.capability]: { ...(credits !== null ? { credits: Math.round(credits) } : {}), ...(nextModels.length > 0 ? { models: Object.fromEntries(nextModels.map((entry) => [entry.model, entry.credits])) } : {}) } },
      detail: `prix crédits ${view.label}`,
    });
    setBusy(false);
    if (failure) { setError(failure); return; }
    setNotice("Prix enregistré.");
    await onChanged();
  }

  async function addModel() {
    const credits = Number(modelValue);
    if (!model.trim() || !Number.isFinite(credits) || credits < bounds.min || credits > bounds.max) { setError("Indiquez un modèle et un prix valide."); return; }
    await save([...view.models.filter((entry) => entry.model !== model.trim()), { model: model.trim(), credits: Math.round(credits) }]);
    setModel(""); setModelValue("");
  }

  return <Card className="setting-row" data-credit-price={view.capability} style={{ flexDirection: "column", alignItems: "stretch" }}>
    <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
      <div>
        <h3>{ui(view.label)}</h3>
        <p data-field="credit-estimate">{ui(view.estimateLabel)}{ui(view.configured ? "" : " — aucun crédit ne sera débité")} {error && <span className="upload-error">{ui(error)}</span>}{notice && <span className="provider-test-ok">{ui(notice)}</span>}</p>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input type="number" min={bounds.min} max={bounds.max} placeholder="—" value={value} onChange={(event) => setValue(event.target.value)} disabled={busy} data-field="credit-input" style={{ width: 96 }} />
        <Button type="button" onClick={() => save()} disabled={busy} data-action="save-credit-price">{ui("Enregistrer")}</Button>
      </div>
    </div>
    {view.models.length > 0 && <p className="page-description" style={{ margin: "8px 0 0" }}>{ui("Par modèle : ")}{ui(view.models.map((entry) => `${entry.model} = ${entry.credits}`).join(" · "))}</p>}
    <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
      <input type="text" placeholder={ui("modèle (facultatif)")} value={model} onChange={(event) => setModel(event.target.value)} disabled={busy} data-field="credit-model" style={{ flex: "1 1 220px" }} />
      <input type="number" min={bounds.min} max={bounds.max} placeholder={ui("crédits")} value={modelValue} onChange={(event) => setModelValue(event.target.value)} disabled={busy} data-field="credit-model-price" style={{ width: 96 }} />
      <Button type="button" variant="secondary" onClick={addModel} disabled={busy} data-action="add-credit-model">{ui("Prix par modèle")}</Button>
    </div>
  </Card>;
}

/** Console de configuration plateforme (ticket « SUPER ADMIN CONFIGURATION ÉDITABLE »). Tout ce qui
 *  est affiché ici est RÉELLEMENT appliqué par le serveur : l'activation ferme la capacité au niveau
 *  du resolveur (aucun appel payant), le modèle est celui que prendra le prochain appel, et les
 *  quotas sont ceux que consomme consumeQuota. Aucune valeur secrète n'est jamais rendue. */
export function AdminSystemSettings({ initial }: { initial: SystemSettingsPayload }) {
  const [section, setSection] = useState("connections");
  const ui = useTranslations();

  const [data, setData] = useState(initial);

  const refresh = useCallback(async () => {
    const response = await fetch("/api/admin/platform-settings");
    if (!response.ok) return;
    setData(await response.json() as SystemSettingsPayload);
  }, []);

  return <section className={styles.console}>
    <header className={styles.header}><div><h2>{ui("L’IA, sous votre contrôle.")}</h2><p>{ui("Vérifiez les connexions, choisissez les modèles et maîtrisez l’usage. Aucun test ne lance de génération.")}</p></div><Link href="/admin/utilisateurs">{ui("Gérer les accès des clients →")}</Link></header>
    <nav className={styles.tabs} aria-label={ui("Réglages de l’application")}>{([['connections','Connexions IA'],['quotas','Quotas par défaut'],['prices','Tarifs en crédits'],['server','Serveur']] as const).map(([id,label],i)=><button type="button" key={id} aria-pressed={section===id} onClick={()=>setSection(id)}><span>{i+1}</span>{ui(label)}</button>)}</nav>
    {section==='connections' && <><p className={styles.hint}>{ui("Ces clés appartiennent à l’application. Ouvrez un atelier pour tester sa clé active ou modifier son fournisseur. Votre clé personnelle se gère dans Paramètres → IA.")}</p><div className="settings-list">{data.capabilities.map(view=><CapabilityRow key={view.capability} view={view} onChanged={refresh}/>)}</div></>}
    {section==='quotas' && <><p className={styles.hint}>{ui("Nombre maximal de demandes par client et par mois, avec une clé de l’application ou une clé personnelle. Les exceptions se règlent dans Utilisateurs → IA & quotas. Un quota n’est pas un solde de crédits.")}</p><div className="settings-list">{data.quotas.map(view=><QuotaRow key={view.capability} view={view} bounds={data.quotaBounds} onChanged={refresh}/>)}</div></>}
    {section==='prices' && <><p className={styles.hint}>{ui("Crédits Real3DRender facturés au client lorsqu’il utilise une clé de l’application. Une clé personnelle reste facturée directement par son fournisseur.")}</p><div className="settings-list">{data.creditPrices.map(view=><CreditPriceRow key={view.capability} view={view} bounds={data.creditPriceBounds} onChanged={refresh}/>)}</div></>}
    {section==='server' && <><p className={styles.hint}>{ui("Paramètres de déploiement en lecture seule. Aucun secret n’est affiché ici.")}</p><div className="settings-list">{data.envOnly.map(entry=><Card className="setting-row" key={entry.key} data-env-only={entry.key}><div><h3>{ui(entry.label)}</h3><p><code>{ui(entry.key)}</code> — {ui(entry.reason)}</p></div><span className="badge badge-neutral">{ui("Configuration serveur")}</span></Card>)}</div></>}
  </section>;
}
