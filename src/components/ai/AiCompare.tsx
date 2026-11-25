"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useMemo, useState } from "react";
import type { CompatibleModel } from "@/lib/ai-guard/provider-catalog";
import type { CreditCapability } from "@/lib/credits/credit-pricing";
import { rankModelsForTask, type AiTaskType } from "@/lib/ai-guard/model-capabilities";

// COMPARER 2 IA (ticket « SIMPLIFIER REAL3DRENDER + CHOIX DE L'IA », point 12).
//
// Réservé au MODE PRO. Ce que ce bloc fait réellement : préparer DEUX générations sur exactement la
// même source — même zone, même produit, même prompt, même décor — en ne changeant que le modèle.
//
// La règle non négociable du point 12 : « avant de lancer : "Cette comparaison générera 2 images et
// doublera le coût." Confirmation obligatoire. » La confirmation est donc un ÉTAT de ce composant,
// pas une case pré-cochée : tant qu'elle n'a pas été donnée, le bouton de lancement n'existe pas.
// Changer le modèle B la reprend à zéro — on ne confirme pas une comparaison qu'on n'a pas lue.
export function AiCompare({ capability, task, provider, modelA, disabled, onRun, referenceImageCount = 1 }: {
  referenceImageCount?: number;
  capability: CreditCapability;
  task: AiTaskType;
  provider: string;
  /** Le modèle A : celui déjà choisi dans le sélecteur d'IA. Vide = modèle par défaut du fournisseur. */
  modelA: string;
  disabled: boolean;
  onRun: (modelB: string) => void;
}) {
  const ui = useTranslations();

  const [open, setOpen] = useState(false);
  const [modelB, setModelB] = useState("");
  const [confirmedKey, setConfirmedKey] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<{ key: string; models: CompatibleModel[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const catalogKey = `${capability}:${provider}`;
  const confirmationKey = `${catalogKey}:${task}:${referenceImageCount}:${modelA}:${modelB}`;
  const confirmed = confirmedKey === confirmationKey;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const controller = new AbortController();
    fetch(`/api/account/api-keys?capability=${encodeURIComponent(capability)}&provider=${encodeURIComponent(provider)}`, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]) })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("keys"))))
      .then((payload: { imageModels?: CompatibleModel[]; imageModelProvider?: string; imageModelCapability?: string }) => {
        if (cancelled) return;
        if (payload.imageModelProvider !== provider || payload.imageModelCapability !== capability) throw new Error("model catalogue mismatch");
        setCatalog({ key: catalogKey, models: payload.imageModels ?? [] });
        setLoadError(null);
      })
      .catch(() => { if (!cancelled) setLoadError(catalogKey); });
    return () => { cancelled = true; controller.abort(); };
  }, [capability, provider, catalogKey, open]);

  // Mêmes règles de capacité que le sélecteur principal : comparer contre un modèle incapable de la
  // tâche ne produirait pas une comparaison, mais un échec payant.
  const candidates = useMemo(() => rankModelsForTask(provider, catalog?.key === catalogKey ? catalog.models : [], task, referenceImageCount).filter((entry) => entry.profile.model !== modelA), [provider, catalog, catalogKey, task, modelA, referenceImageCount]);
  const candidateValid = loadError !== catalogKey && candidates.some(entry => entry.profile.model === modelB);

  if (!open) {
    return <button type="button" className="button button-secondary button-quiet" data-testid="compare-open" disabled={disabled} onClick={() => setOpen(true)}>{ui("⇄ Comparer 2 IA")}</button>;
  }

  return <div className="structure-group ai-compare" data-section="compare">
    <p className="structure-group-title">{ui("Comparer 2 IA")}</p>
    <p className="edit-hint">{ui("Même photo, même zone, même produit, même demande. Seul le modèle change.")}</p>
    <p className="ai-compare-line"><strong>A</strong> — {ui(modelA || ui("modèle par défaut de {0}", provider))}</p>
    <label className="ai-compare-line"><strong>B</strong>
      <select className="render-model-select" aria-label={ui("Second modèle à comparer")} value={modelB} onChange={(event) => { setModelB(event.target.value); setConfirmedKey(null); }}>
        <option value="">{ui("Choisir un modèle…")}</option>
        {candidates.map((entry) => <option key={entry.profile.model} value={entry.profile.model}>{ui(entry.profile.model)}{ui(entry.profile.verifiedCapabilities.length > 0 ? " · essais réels disponibles" : " · capacités annoncées")}</option>)}
      </select>
    </label>
    {loadError === catalogKey && <p role="alert">{ui("La liste des IA est indisponible. Actualisez la page avant de préparer une comparaison.")}</p>}
    {candidates.length === 0 && <p className="edit-hint" data-testid="compare-no-candidate">{ui("Aucun second modèle capable de cette tâche n'est disponible chez ce fournisseur.")}</p>}

    {candidateValid && !confirmed && <div className="ai-compare-confirm" data-testid="compare-confirm">
      <p>{ui("Cette comparaison générera ")}<strong>{ui("2 images")}</strong> {ui(" et ")}<strong>{ui("doublera le coût")}</strong> {ui(" de cette opération.")}</p>
      <button type="button" className="button button-secondary" onClick={() => setConfirmedKey(confirmationKey)}>{ui("J'ai compris, préparer la comparaison")}</button>
    </div>}

    {candidateValid && confirmed && <button type="button" className="button button-primary" data-testid="compare-run" disabled={disabled} onClick={() => onRun(modelB)}>{ui("Générer les 2 versions")}</button>}
    <button type="button" className="button button-secondary button-quiet" onClick={() => { setOpen(false); setConfirmedKey(null); }}>{ui("Annuler la comparaison")}</button>
  </div>;
}

/** Affichage côte à côte des DEUX versions réellement produites. Chaque colonne dit avec quoi elle a
 *  été faite et combien de temps l'appel a pris, mesuré au navigateur. Le coût en dollars facturé par
 *  le fournisseur n'est jamais renvoyé au client (il reste dans le journal serveur) : le coût que
 *  l'utilisateur voit est celui en crédits, annoncé avant le clic. */
export function AiCompareResult({ a, b }: { a: { image: string; provider?: string; model?: string; durationMs: number }; b: { image: string; provider?: string; model?: string; durationMs: number } }) {
  const ui = useTranslations();

  return <div className="ai-compare-result" data-testid="compare-result">
    {([["A", a], ["B", b]] as const).map(([label, entry]) => (
      <figure key={label} className="ai-compare-pane">
        <figcaption><strong>{ui(label)}</strong> — {ui(entry.provider ?? "fournisseur inconnu")} · {ui(entry.model ?? "modèle par défaut")} · {ui((entry.durationMs / 1000).toFixed(1))} s</figcaption>
        {/* eslint-disable-next-line @next/next/no-img-element -- data URL générée, jamais une ressource statique du site */}
        <img src={entry.image} alt={ui("Version {0}", label)} />
      </figure>
    ))}
  </div>;
}
