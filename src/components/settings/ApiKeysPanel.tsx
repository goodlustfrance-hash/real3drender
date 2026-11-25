"use client";
import { AiConnectionCheck } from "@/components/ai/AiConnectionCheck";
import type { ProviderCapability } from "@/lib/ai-guard/provider-capabilities";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useCallback, useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { ApiKeyGuide } from "./ApiKeyGuide";
import type { ProviderChoice, CompatibleModel } from "@/lib/ai-guard/provider-catalog";

// « Mes clés API » — Paramètres → IA (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 1).
// Ouvert à TOUS les comptes authentifiés : particulier, professionnel, admin, super_admin. Rien ici
// n'est réservé à un rôle.
//
// Trois garanties portées par cette interface :
//   1. la clé n'est JAMAIS réaffichée après enregistrement — le serveur ne renvoie qu'un masque
//      "••••1234" (voir getPersonalProviderStatuses) ; ce composant n'a donc aucun moyen de la
//      remontrer, même s'il le voulait ;
//   2. l'utilisateur ne manipule que SES clés — aucune route appelée ici n'accepte d'identifiant
//      d'utilisateur, il vient toujours de la session serveur ;
//   3. « Tester » est un appel réel mais en lecture seule chez le fournisseur, jamais une
//      génération payante, et la clé testée n'est pas enregistrée par ce bouton.

interface KeyStatus {
  capability: string;
  label: string;
  personal: { configured: boolean; provider?: string; maskedKey?: string; updatedAt?: string; model?: string; baseUrl?: string; label?: string };
  platformAvailable: boolean;
  providers: Array<ProviderChoice & { availability?: {credits:boolean;personal:boolean} }>;
}

type Phase = "idle" | "saving" | "testing" | "deleting";

const dateFormatter = (locale: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "long", year: "numeric" });

// Le choix de modèle n'a de sens que là où le code sait réellement l'appliquer : les capacités
// image partent d'une image de référence et acceptent n'importe quel modèle image compatible du
// catalogue réel (voir provider-catalog.ts). Pour les autres, le modèle reste celui configuré
// côté serveur — proposer un menu qui ne changerait rien serait une fausse fonctionnalité.
// Ticket « MULTI-PROVIDER PHOTO / IMAGINE / VIDÉO » : Imagine et Vidéo choisissent aussi leur
// modèle — leur liste vient du fournisseur, pour CETTE capacité (catalogue vidéo pour la vidéo,
// modèles texte pour Imagine), jamais celle d'une autre.
const CAPABILITIES_WITH_MODEL_CHOICE = new Set(["image-render", "photo-redesign", "plan-analysis", "design-suggestion", "video-generation"]);

/** Description d'un fournisseur compatible API OpenAI, telle que le serveur la renvoie (ticket
 *  « PROVIDERS IA OUVERTS »). Le formulaire ne devine JAMAIS quels champs afficher : il lit cette
 *  liste, qui vient du catalogue serveur. */
interface OpenAICompatibleInfo { id: string; name: string; defaultBaseUrl: string; requiresBaseUrl: boolean; requiresLabel: boolean; hint: string }

export function ApiKeysPanel() {
  const ui = useTranslations();

  const [keys, setKeys] = useState<KeyStatus[] | null>(null);
  const [models, setModels] = useState<CompatibleModel[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openCapability, setOpenCapability] = useState<string | null>(null);
  const [provider, setProvider] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [label, setLabel] = useState("");
  const [compatible, setCompatible] = useState<OpenAICompatibleInfo[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/api-keys")
      .then(async (response) => {
        if (!response.ok) throw new Error("load");
        return response.json() as Promise<{ keys: KeyStatus[]; imageModels: CompatibleModel[]; openAiCompatible?: OpenAICompatibleInfo[] }>;
      })
      .then((payload) => { if (!cancelled) { setKeys(payload.keys); setModels(payload.imageModels ?? []); setCompatible(payload.openAiCompatible ?? []); setLoadError(null); } })
      .catch(() => { if (!cancelled) setLoadError("Impossible de charger vos clés API pour le moment."); });
    return () => { cancelled = true; };
  }, [refreshKey]);

  // Les modèles sont redemandés au serveur à CHAQUE changement de fournisseur ou de capacité : la
  // liste affichée est toujours celle de l'API du fournisseur sélectionné, jamais celle d'un autre.
  useEffect(() => {
    if (!openCapability || !provider) return;
    let cancelled = false;
    fetch(`/api/account/api-keys?capability=${encodeURIComponent(openCapability)}&provider=${encodeURIComponent(provider)}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((payload: { imageModels?: CompatibleModel[] } | null) => { if (!cancelled && payload) setModels(payload.imageModels ?? []); })
      .catch(() => { if (!cancelled) setModels([]); });
    return () => { cancelled = true; };
  }, [openCapability, provider, refreshKey]);

  const openForm = useCallback((entry: KeyStatus) => {
    setOpenCapability(entry.capability);
    setProvider(entry.personal.provider ?? entry.providers[0]?.id ?? "");
    // Jamais préremplie : la clé enregistrée n'est pas relisible, et un champ pré-rempli avec des
    // points laisserait croire le contraire. « Remplacer » = saisir la nouvelle clé en entier.
    setApiKey("");
    setModel(entry.personal.model ?? "");
    setBaseUrl(entry.personal.baseUrl ?? "");
    setLabel(entry.personal.label ?? "");
    setFeedback(null);
    setConfirmDelete(null);
  }, []);

  const closeForm = useCallback(() => { setOpenCapability(null); setApiKey(""); setFeedback(null); }, []);

  const save = useCallback(async (capability: string) => {
    if (apiKey.trim().length === 0) { setFeedback({ kind: "error", message: "Saisissez votre clé API." }); return; }
    setPhase("saving");
    setFeedback(null);
    try {
      const response = await fetch(`/api/account/api-keys/${capability}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, apiKey: apiKey.trim(), ...(model ? { model } : {}), ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}), ...(label.trim() ? { label: label.trim() } : {}) }),
      });
      const payload = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) { setFeedback({ kind: "error", message: payload.error ?? "Enregistrement impossible." }); return; }
      setApiKey("");
      setOpenCapability(null);
      setRefreshKey((key) => key + 1);
    } catch {
      setFeedback({ kind: "error", message: "Enregistrement impossible : réseau indisponible." });
    } finally {
      setPhase("idle");
    }
  }, [apiKey, baseUrl, label, model, provider]);

  const testKey = useCallback(async () => {
    if (apiKey.trim().length === 0) { setFeedback({ kind: "error", message: "Saisissez la clé à tester." }); return; }
    setPhase("testing");
    setFeedback(null);
    try {
      const response = await fetch("/api/account/api-keys/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, apiKey: apiKey.trim(), ...(baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}) }) });
      const payload = await response.json().catch(() => ({})) as { ok?: boolean; message?: string; error?: string };
      setFeedback({ kind: payload.ok ? "ok" : "error", message: payload.message ?? payload.error ?? "Test impossible." });
    } catch {
      setFeedback({ kind: "error", message: "Test impossible : réseau indisponible." });
    } finally {
      setPhase("idle");
    }
  }, [apiKey, baseUrl, provider]);

  const remove = useCallback(async (capability: string) => {
    setPhase("deleting");
    try {
      await fetch(`/api/account/api-keys/${capability}`, { method: "DELETE" });
      setConfirmDelete(null);
      setOpenCapability(null);
      setRefreshKey((key) => key + 1);
    } catch {
      setFeedback({ kind: "error", message: "Suppression impossible : réseau indisponible." });
    } finally {
      setPhase("idle");
    }
  }, []);

  if (loadError) return <p className="upload-error" role="alert">{ui(loadError)}</p>;
  if (!keys) return <p className="edit-hint">{ui("Chargement de vos clés API…")}</p>;

  return <div className="api-keys">
    <ApiKeyGuide />
    <p className="api-keys-intro">
      {ui("Vos clés restent chiffrées sur nos serveurs et ne sont jamais réaffichées en clair. Les crédits Real3DRender sont utilisables lorsque la clé de l’application et le service sont disponibles. Pour la vidéo, choisissez explicitement votre clé ou les crédits.")}</p>
    <ul className="api-key-list">
      {keys.map((entry) => {
        const platformChecked=entry.providers.some(choice=>choice.availability!==undefined);
        const platformAvailable=platformChecked?entry.providers.some(choice=>choice.availability?.credits):entry.platformAvailable;
        const isOpen = openCapability === entry.capability;
        const showsModel = CAPABILITIES_WITH_MODEL_CHOICE.has(entry.capability);
        const compatibleInfo = compatible.find((item) => item.id === provider) ?? null;
        return <li key={entry.capability} id={`api-key-${entry.capability}`} className={`api-key-row${entry.personal.configured ? " is-configured" : ""}`} data-capability={entry.capability}>
          <div className="api-key-head">
            <div className="api-key-identity">
              <strong>{ui(entry.label)}</strong>
              {entry.personal.configured
                ? <span className="api-key-state" data-state="configured">
                    <Icon name="check" /> {ui(entry.personal.provider)} · <code>{ui(entry.personal.maskedKey)}</code>
                    {entry.personal.model && <> · {ui(entry.personal.model)}</>}
                    {entry.personal.updatedAt && <> {ui(" · depuis le ")}{ui(dateFormatter(ui.formatLocale).format(new Date(entry.personal.updatedAt)))}</>}
                  </span>
                : <span className="api-key-state" data-state="empty">{ui("Aucune clé personnelle enregistrée ici — ")}{ui(platformAvailable ? "clé plateforme disponible" : platformChecked ? "aucune clé plateforme disponible pour cet usage" : "disponibilité des crédits à vérifier dans l’atelier")}</span>}
            </div>
            <div className="api-key-actions">
              <button type="button" className="button button-secondary" data-action={entry.personal.configured ? "replace" : "add"} onClick={() => (isOpen ? closeForm() : openForm(entry))}>
                {ui(isOpen ? "Fermer" : entry.personal.configured ? "Remplacer" : "Ajouter une clé")}
              </button>
              {entry.personal.configured && <button type="button" className="button button-danger" data-action="delete" onClick={() => setConfirmDelete(entry.capability)}>{ui("Supprimer")}</button>}
            </div>
          </div>

          {entry.personal.configured&&<AiConnectionCheck choice={{capability:entry.capability as ProviderCapability,source:"personal",provider:entry.personal.provider,model:entry.personal.model}} label={ui("Tester ma clé enregistrée")} />}
          {confirmDelete === entry.capability && <div className="api-key-confirm" role="alertdialog">
            <p>{ui("Supprimer votre clé ")}{ui(entry.personal.provider)} {ui(" pour « ")}{ui(entry.label)} {ui(" » ? Pour la vidéo, vous devrez choisir une autre clé disponible ou les crédits Real3DRender. Les crédits nécessitent une clé plateforme configurée.")}</p>
            <div className="api-key-actions">
              <button type="button" className="button button-secondary" onClick={() => setConfirmDelete(null)}>{ui("Annuler")}</button>
              <button type="button" className="button button-danger" data-action="confirm-delete" disabled={phase === "deleting"} onClick={() => void remove(entry.capability)}>{ui(phase === "deleting" ? "Suppression…" : "Supprimer définitivement")}</button>
            </div>
          </div>}

          {isOpen && <div className="api-key-form">
            <div className="field">
              <label htmlFor={`provider-${entry.capability}`}>{ui("FOURNISSEUR")}</label>
              <select id={`provider-${entry.capability}`} value={provider} onChange={(event) => {setProvider(event.target.value);setModel("");setModels([]);setApiKey("");setFeedback(null);}}>
                {entry.providers.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
              </select>
              {entry.providers.find((choice) => choice.id === provider) && <p className="edit-hint">{ui(entry.providers.find((choice) => choice.id === provider)?.hint)} <a href={entry.providers.find((choice) => choice.id === provider)?.keyUrl} target="_blank" rel="noreferrer noopener">{ui("Obtenir une clé ↗")}</a></p>}
            </div>
            <div className="field">
              <label htmlFor={`key-${entry.capability}`}>{ui("CLÉ API")}</label>
              <input id={`key-${entry.capability}`} type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={ui("sk-…")} />
            </div>
            {/* Base URL et nom : affichés UNIQUEMENT pour les fournisseurs qui en ont réellement
               besoin, d'après le catalogue serveur — jamais une liste recopiée ici. */}
            {compatibleInfo?.requiresLabel && <div className="field">
              <label htmlFor={`label-${entry.capability}`}>{ui("NOM DU FOURNISSEUR")}</label>
              <input id={`label-${entry.capability}`} value={label} data-field="label" onChange={(event) => setLabel(event.target.value)} placeholder={ui("Mon endpoint interne")} maxLength={60} />
            </div>}
            {compatibleInfo && <div className="field">
              <label htmlFor={`base-url-${entry.capability}`}>{ui("BASE URL ")}{ui(compatibleInfo.requiresBaseUrl ? "" : "(FACULTATIF)")}</label>
              <input id={`base-url-${entry.capability}`} value={baseUrl} data-field="baseUrl" onChange={(event) => setBaseUrl(event.target.value)} placeholder={ui(compatibleInfo.defaultBaseUrl || "https://api.exemple.com/v1")} spellCheck={false} />
              <p className="edit-hint">{ui("HTTPS obligatoire. Les adresses internes sont refusées. ")}{ui(compatibleInfo.defaultBaseUrl ? ui("Laissez vide pour utiliser {0}.", compatibleInfo.defaultBaseUrl) : "")}</p>
            </div>}
            {showsModel && <div className="field">
              <label htmlFor={`model-${entry.capability}`}>{ui("MODÈLE")}</label>
              <select id={`model-${entry.capability}`} value={model} onChange={(event) => setModel(event.target.value)}>
                <option value="">{ui("Modèle par défaut de Real3DRender")}</option>
                {models.map((item) => <option key={item.id} value={item.id}>{item.id}</option>)}
              </select>
              <p className="edit-hint">{ui(entry.capability === "plan-analysis"
                ? "Les modèles proposés sont ceux que l'API de votre fournisseur renvoie réellement. Quand il déclare la modalité vision, seuls les modèles vision sont listés ; sinon la compatibilité est signalée comme non confirmée."
                : "Seuls les modèles capables de partir d'une image de référence ET d'en produire une sont proposés — un modèle texte-vers-image détruirait l'architecture de votre scène.")}</p>
            </div>}
            {feedback && <p className={feedback.kind === "ok" ? "auth-success" : "upload-error"} role="status">{ui(feedback.message)}</p>}
            <div className="api-key-actions">
              <button type="button" className="button button-secondary" data-action="test" disabled={phase !== "idle"} onClick={() => void testKey()}>{ui(phase === "testing" ? "Test en cours…" : "Tester la clé")}</button>
              <button type="button" className="button button-primary" data-action="save" disabled={phase !== "idle"} onClick={() => void save(entry.capability)}>{ui(phase === "saving" ? "Enregistrement…" : "Enregistrer")}</button>
            </div>
          </div>}
        </li>;
      })}
    </ul>
  </div>;
}
