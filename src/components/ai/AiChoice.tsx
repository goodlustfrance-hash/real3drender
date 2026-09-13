"use client";
import { useEffect, useMemo, useState } from "react";
import { CreditCost } from "@/components/credits/CreditCost";
import type { CompatibleModel } from "@/lib/ai-guard/provider-catalog";
import type { CreditCapability } from "@/lib/credits/credit-pricing";
import { MODEL_CAPABILITY_LABELS, TASK_PROFILES, capabilitiesFor, missingCapabilities, rankModelsForTask, recommendModelForTask, type AiTaskType } from "@/lib/ai-guard/model-capabilities";
import type { RenderSource } from "@/lib/render/render-key-selection";
import type { StudioMode } from "@/lib/workspace/studio-mode";
import { aiChoiceProblem, type AiProviderAvailability } from "@/lib/ai-guard/ai-choice-availability";

// CHOIX DE L'IA — un seul composant pour TOUT le produit (ticket « SIMPLIFIER REAL3DRENDER + CHOIX
// DE L'IA », points 7 à 10, 13 et 14).
//
// Pourquoi un composant partagé plutôt qu'un bloc par écran : le Render Studio posait déjà les
// questions « Source / Provider / Modèle », Photo Studio n'en posait aucune, et DÉCORER allait en
// poser une troisième version. Trois blocs séparés auraient dérivé l'un de l'autre — et c'est
// exactement comme ça qu'on finit par afficher un modèle que le backend n'appellera jamais.
//
// Ce qui est envoyé au navigateur, et rien d'autre (point 14) : providerId, modelId, libellé,
// capacités, tarif. Aucune clé, jamais. Les clés restent côté serveur, et c'est le serveur qui
// revérifie le choix (voir resolveImageRenderCredentials / resolvePhotoRedesignCredentials).
//
// MODE SIMPLE : une seule ligne, « Recommandée automatiquement », et la raison du choix. L'utilisateur
// n'a jamais à savoir ce qu'est un fournisseur.
// MODE PRO : la source, le fournisseur, le modèle — filtrés sur les capacités RÉELLEMENT requises
// par la tâche. Un modèle incapable n'est pas grisé en bas de liste : il n'est pas dans la liste.
export interface AiChoiceValue { source: RenderSource; provider: string; model: string }

interface KeyState { requestKey: string; providers: Array<{ id: string; name: string; availability?: AiProviderAvailability }>; models: CompatibleModel[]; configuredModel: string | null }

export function AiChoice({ referenceImageCount = 1, capability, task, mode, value, onChange, resultSource, personalOverride, onAvailabilityChange }: {
  /** La capacité facturable concernée. Bornée aux capacités qui ont réellement un coût et un
   *  sélecteur de clé — c'est le même type que celui du bloc de coût, donc aucun écran ne peut
   *  demander un prix pour une capacité qui n'en a pas. */
  referenceImageCount?: number;
  capability: CreditCapability;
  /** La tâche RÉELLE que l'utilisateur s'apprête à lancer. C'est elle qui filtre les modèles. */
  task: AiTaskType;
  mode: StudioMode;
  value: AiChoiceValue;
  onChange: (value: AiChoiceValue) => void;
  /** Origine réelle de la clé utilisée par la dernière génération, telle que rapportée par le serveur. */
  resultSource?: "personal" | "platform" | null;
  personalOverride?: boolean;
  onAvailabilityChange?: (reason: string | null) => void;
}) {
  const [costProblem, setCostProblem] = useState<string | null>("Vérification du coût…");
  const [loadedState, setKeyState] = useState<KeyState | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState<{ requestKey: string; message: string } | null>(null);
  const requestKey = `${capability}:${value.provider}:${attempt}`;
  const keyState = loadedState?.requestKey === requestKey ? loadedState : null;
  const error = loadError?.requestKey === requestKey ? loadError.message : undefined;
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetch(`/api/account/api-keys?capability=${encodeURIComponent(capability)}&provider=${encodeURIComponent(value.provider)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("keys"))))
      .then((payload: { keys?: Array<{ capability: string; providers: KeyState["providers"] }>; imageModels?: CompatibleModel[]; imageModelProvider?: string; imageModelCapability?: string; imageModelConfigured?: string | null }) => {
        if (cancelled) return;
        if (payload.imageModelProvider !== value.provider || payload.imageModelCapability !== capability) throw new Error("model catalogue mismatch");
        const entry = payload.keys?.find((item) => item.capability === capability);
        setKeyState({ requestKey, providers: entry?.providers ?? [], models: payload.imageModels ?? [], configuredModel: payload.imageModelConfigured ?? null });
      })
      .catch(() => { if (!cancelled) setLoadError({ requestKey, message: "La liste des IA n'a pas pu être chargée dans le délai prévu. Vérifiez votre connexion puis réessayez." }); });
    return () => { cancelled = true; controller.abort(); };
  }, [capability, value.provider, requestKey]);
  const availability = keyState?.providers.find(provider => provider.id === value.provider)?.availability;
  const anyPersonalProvider = keyState?.providers.some(provider => provider.availability?.personal) ?? false;
  useEffect(() => {
    if (mode !== "simple" || !keyState || availability?.[value.source]) return;
    const configured = keyState.providers.find(provider => provider.availability?.[value.source]);
    if (configured && configured.id !== value.provider) onChange({ ...value, provider: configured.id, model: "" });
  }, [mode, keyState, availability, value, onChange]);

  // `models` passe par useMemo : sans lui, l'expression `?? []` crée un nouveau tableau à chaque
  // rendu et re-calcule les trois listes dérivées ci-dessous à chaque frappe de l'utilisateur.
  const models = useMemo(() => keyState?.models ?? [], [keyState]);
  // Les modèles RÉELLEMENT capables d'exécuter CETTE tâche, du plus adapté au moins adapté.
  const configuredModel = keyState?.configuredModel ?? null;
  const compatible = useMemo(() => rankModelsForTask(value.provider, models, task, referenceImageCount, configuredModel), [value.provider, models, task, referenceImageCount, configuredModel]);
  const recommended = useMemo(() => recommendModelForTask(value.provider, models, task, referenceImageCount, configuredModel), [value.provider, models, task, referenceImageCount, configuredModel]);
  const rejected = useMemo(() => models.filter((model) => !compatible.some((entry) => entry.profile.model === model.id)), [models, compatible]);
  useEffect(() => {
    if ((mode === "simple" || !value.model) && recommended && value.model !== recommended.profile.model) {
      onChange({ ...value, model: recommended.profile.model });
    }
  }, [mode, recommended, value, onChange]);
  const profile = value.model ? capabilitiesFor(value.provider, value.model) : recommended?.profile ?? null;
  const taskProfile = TASK_PROFILES[task];

  // Un modèle explicitement choisi qui ne sait PAS faire la tâche demandée : on le dit, on ne le
  // remplace pas en douce. Le serveur, lui, appellera bien celui-là (point 11).
  const chosenReferenceLimit = !!value.model && !!profile && profile.maxReferenceImages < referenceImageCount;
  const chosenGaps = value.model ? missingCapabilities(value.provider, value.model, task) : [];
  const problem = aiChoiceProblem({ loaded: keyState !== null, error, availability, source: value.source, provider: value.provider, model: value.model, models, task, referenceImageCount });
  useEffect(() => { onAvailabilityChange?.(problem ?? costProblem); }, [onAvailabilityChange, problem, costProblem]);

  return <div className="structure-group ai-choice" data-section="ai" data-task={task}>
    <p className="structure-group-title">IA</p>
    {problem && <p className="edit-hint" role="status" data-testid="ai-unavailable">{problem}</p>}
    {(error || keyState) && <button type="button" className="button button-secondary button-quiet" onClick={() => setAttempt(current => current + 1)}>Actualiser les IA disponibles</button>}

    {/* --- MODE SIMPLE : une ligne, une raison, rien à comprendre. --- */}
    {mode === "simple" && <div className="ai-choice-auto" data-testid="ai-recommended">
      <strong>Recommandée automatiquement</strong>
      {recommended
        ? <small>{recommended.profile.model} — recommandée pour cette tâche : {taskProfile.priority.toLowerCase()}.</small>
        : models.length > 0
          ? <small data-testid="ai-none-compatible">Aucun modèle disponible ne sait exécuter « {taskProfile.label} ». Il faut : {taskProfile.required.map((entry) => MODEL_CAPABILITY_LABELS[entry].toLowerCase()).join(", ")}.</small>
          : <small>Aucun modèle ne sera appelé tant que sa disponibilité n&apos;est pas confirmée.</small>}
    </div>}

    {/* --- MODE PRO : source, fournisseur, modèle, capacités. --- */}
    {mode === "pro" && <>
      <div className="render-source-grid">
        <button type="button" data-source="credits" className={`render-source${value.source === "credits" ? " is-active" : ""}`} aria-pressed={value.source === "credits"} onClick={() => onChange({ ...value, source: "credits" })}>
          <strong>Crédits Real3DRender</strong><small>Inclus dans votre compte, décompté de votre quota mensuel.</small>
        </button>
        <button type="button" data-source="personal" className={`render-source${value.source === "personal" ? " is-active" : ""}`} aria-pressed={value.source === "personal"} disabled={!anyPersonalProvider} onClick={() => onChange({ ...value, source: "personal" })}>
          <strong>Ma clé API</strong>
          <small>{!anyPersonalProvider ? "Aucune clé personnelle confirmée pour cette fonctionnalité." : !availability?.personal ? "Une clé est disponible chez un autre fournisseur : sélectionnez-la puis choisissez ce fournisseur." : "Facturé sur votre propre compte fournisseur, sans décompte de quota."}</small>
        </button>
      </div>
      {keyState && !availability?.personal && <p className="edit-hint">Pour utiliser votre propre clé : <a href="/parametres?tab=ia" target="_blank" rel="noreferrer">Paramètres → IA → Mes clés API ↗</a></p>}

      {keyState && keyState.providers.length > 0 && <div data-section="provider" style={{ marginTop: 10 }}>
        <p className="structure-group-title">Fournisseur</p>
        <div className="catalog-filters">
          {keyState.providers.map((choice) => (
            <button key={choice.id} type="button" data-provider={choice.id} className={`catalog-filter${value.provider === choice.id ? " is-active" : ""}`} aria-pressed={value.provider === choice.id} disabled={!choice.availability?.[value.source]} title={!choice.availability?.[value.source] ? "Non configuré pour cette source et cette fonction" : undefined} onClick={() => { if (choice.id !== value.provider) onChange({ ...value, provider: choice.id, model: "" }); }}>{choice.name}{!choice.availability?.[value.source] ? " — non configuré" : ""}</button>
          ))}
        </div>
      </div>}

      {keyState && <div data-section="model" style={{ marginTop: 10 }}>
        <p className="structure-group-title">Modèle</p>
        {compatible.length > 0
          ? <select className="render-model-select" value={value.model} onChange={(event) => onChange({ ...value, model: event.target.value })} aria-label="Modèle IA">
            {value.model && !compatible.some(entry => entry.profile.model === value.model) && <option disabled value={value.model}>{value.model} — {chosenReferenceLimit ? `maximum ${profile?.maxReferenceImages} images, ${referenceImageCount} nécessaires` : "incompatible ou indisponible"}</option>}
            <option value="">{recommended ? `Recommandée pour cette tâche — ${recommended.profile.model}` : "Modèle par défaut de Real3DRender"}</option>
            {compatible.map((entry) => <option key={entry.profile.model} value={entry.profile.model}>{entry.profile.model}{entry.profile.verifiedCapabilities.length > 0 ? " · essais réels disponibles" : " · capacités annoncées"}</option>)}
          </select>
          : <p className="edit-hint" data-testid="no-models">{models.length > 0
            ? `Aucun des ${models.length} modèles publiés par ce fournisseur ne sait exécuter « ${taskProfile.label} ».`
            : "Ce fournisseur ne publie sa liste de modèles qu'avec une clé. Enregistrez la vôtre dans Paramètres → IA. Aucun modèle n'est inventé en attendant."}</p>}
        {rejected.length > 0 && <p className="edit-hint" data-testid="rejected-models">{rejected.length} modèle{rejected.length > 1 ? "s" : ""} du catalogue {rejected.length > 1 ? "sont écartés" : "est écarté"} : {taskProfile.label.toLowerCase()} exige {taskProfile.required.map((entry) => MODEL_CAPABILITY_LABELS[entry].toLowerCase()).join(", ")}.</p>}
      </div>}

      {/* Capacités du modèle qui va RÉELLEMENT être appelé, et d'où vient l'information. */}
      {profile && <div className="ai-capability-list" data-testid="ai-capabilities">
        {profile.capabilities.map((entry) => <span key={entry} className="ai-capability" data-capability={entry} data-evidence={profile.verifiedCapabilities.includes(entry) ? "verified" : "declared"}>{MODEL_CAPABILITY_LABELS[entry]} · {profile.verifiedCapabilities.includes(entry) ? "vérifié ici" : "annoncé, à vérifier"}</span>)}
        <p className="edit-hint">{profile.note}</p>
      </div>}

      {chosenGaps.length > 0 && <p className="edit-rejected" role="status" data-testid="ai-gap">Ce modèle ne sait pas : {chosenGaps.map((entry) => MODEL_CAPABILITY_LABELS[entry].toLowerCase()).join(", ")}. La génération est désactivée pour ce choix ; aucun autre modèle ne sera substitué.</p>}
    </>}

    {/* Coût AVANT le clic (point 13), dans les deux modes : c'est le serveur qui décide du montant. */}
    <CreditCost capability={capability} selection={value} onAvailabilityChange={setCostProblem} personalOverride={personalOverride ?? value.source === "personal"} />
    {resultSource && <p className="edit-hint" data-testid="ai-result-source">Dernière génération : clé {resultSource === "personal" ? "personnelle" : "Real3DRender"}.</p>}
  </div>;
}
